//! Feature flags. The registry is shared with the frontend; see `docs/FEATURE_FLAGS.md`.

use crate::profile::{read_json_or_default, write_json};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;
use std::sync::OnceLock;

const REGISTRY_JSON: &str = include_str!("../../packages/player-app/src/flags/flags.json");
const FLAGS_FILENAME: &str = "feature-flags.json";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ReleaseChannel {
    Dev,
    Beta,
    Stable,
}

pub fn release_channel() -> ReleaseChannel {
    match env!("ATELIER_RELEASE_CHANNEL") {
        "dev" => ReleaseChannel::Dev,
        "beta" => ReleaseChannel::Beta,
        _ => ReleaseChannel::Stable,
    }
}

#[derive(Debug, Deserialize)]
struct ChannelDefaults {
    dev: String,
    beta: String,
    stable: String,
}

#[derive(Debug, Deserialize)]
struct FlagDefinition {
    variants: Vec<String>,
    defaults: ChannelDefaults,
    #[serde(default)]
    labs: bool,
}

fn registry() -> &'static BTreeMap<String, FlagDefinition> {
    static REGISTRY: OnceLock<BTreeMap<String, FlagDefinition>> = OnceLock::new();
    REGISTRY.get_or_init(|| {
        serde_json::from_str(REGISTRY_JSON).expect("flags.json matches FlagDefinition")
    })
}

/// Saved next to the real data, never in the sandbox, so flags survive a reset.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct FlagState {
    #[serde(default)]
    pub overrides: BTreeMap<String, String>,
    #[serde(default)]
    pub labs: BTreeSet<String>,
}

pub fn load_flag_state(real_root: &Path, debug_build: bool) -> FlagState {
    let mut state: FlagState = read_json_or_default(&real_root.join(FLAGS_FILENAME));
    if !debug_build {
        state.overrides.clear();
    }
    state
}

fn update_flag_state(
    real_root: &Path,
    update: impl FnOnce(&mut FlagState),
) -> Result<FlagState, String> {
    let path = real_root.join(FLAGS_FILENAME);
    let mut state: FlagState = read_json_or_default(&path);
    update(&mut state);
    write_json(&path, &state)?;
    Ok(state)
}

/// Debug override, then Labs opt-in, then the channel default.
pub fn resolve_flag(key: &str, channel: ReleaseChannel, state: &FlagState) -> Option<String> {
    let flag = registry().get(key)?;
    if let Some(value) = state.overrides.get(key) {
        if flag.variants.contains(value) {
            return Some(value.clone());
        }
    }
    if flag.labs && state.labs.contains(key) {
        return Some("on".to_string());
    }
    Some(
        match channel {
            ReleaseChannel::Dev => &flag.defaults.dev,
            ReleaseChannel::Beta => &flag.defaults.beta,
            ReleaseChannel::Stable => &flag.defaults.stable,
        }
        .clone(),
    )
}

/// `variant: None` removes the override.
pub fn set_override(
    real_root: &Path,
    key: &str,
    variant: Option<&str>,
) -> Result<FlagState, String> {
    let flag = registry()
        .get(key)
        .ok_or_else(|| format!("Unknown feature flag: {key}"))?;
    if let Some(value) = variant {
        if !flag.variants.iter().any(|v| v == value) {
            return Err(format!("\"{value}\" is not a variant of {key}."));
        }
    }
    update_flag_state(real_root, |state| {
        match variant {
            Some(value) => state.overrides.insert(key.to_string(), value.to_string()),
            None => state.overrides.remove(key),
        };
    })
}

pub fn clear_overrides(real_root: &Path) -> Result<FlagState, String> {
    update_flag_state(real_root, |state| state.overrides.clear())
}

pub fn set_labs_opt_in(real_root: &Path, key: &str, enabled: bool) -> Result<FlagState, String> {
    if !registry().get(key).is_some_and(|flag| flag.labs) {
        return Err(format!("{key} is not available in Labs."));
    }
    update_flag_state(real_root, |state| {
        if enabled {
            state.labs.insert(key.to_string());
        } else {
            state.labs.remove(key);
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::profile::test_support::TempDir;

    #[test]
    fn channel_default_applies_until_a_valid_override_is_set() {
        let temp = TempDir::new();
        let resolve = |channel, debug| {
            resolve_flag("onboarding", channel, &load_flag_state(&temp.0, debug)).unwrap()
        };
        assert_eq!(resolve(ReleaseChannel::Dev, true), "on");
        assert_eq!(resolve(ReleaseChannel::Stable, true), "off");

        set_override(&temp.0, "onboarding", Some("on")).unwrap();
        assert_eq!(resolve(ReleaseChannel::Stable, true), "on");
        // A release build must not pick up an override left behind by a debug build.
        assert_eq!(resolve(ReleaseChannel::Stable, false), "off");

        set_override(&temp.0, "onboarding", None).unwrap();
        assert_eq!(resolve(ReleaseChannel::Stable, true), "off");
    }

    #[test]
    fn rejects_unknown_flags_variants_and_labs_opt_ins() {
        let temp = TempDir::new();
        assert!(set_override(&temp.0, "nope", Some("on")).is_err());
        assert!(set_override(&temp.0, "onboarding", Some("purple")).is_err());
        assert!(set_labs_opt_in(&temp.0, "onboarding", true).is_err());

        // A variant that was renamed since it was saved falls back to the default.
        let state = FlagState {
            overrides: BTreeMap::from([("onboarding".to_string(), "gone".to_string())]),
            ..FlagState::default()
        };
        assert_eq!(
            resolve_flag("onboarding", ReleaseChannel::Beta, &state).as_deref(),
            Some("on")
        );
    }
}
