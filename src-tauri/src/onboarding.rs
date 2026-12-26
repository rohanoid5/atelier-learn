//! First-run setup progress, saved per profile so the sandbox starts clean.

use crate::profile::write_json;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

const ONBOARDING_FILENAME: &str = "onboarding.json";

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct OnboardingState {
    pub version: u32,
    /// Label of the provider that last passed a connection test.
    pub verified_provider: Option<String>,
    pub completed_steps: Vec<String>,
    pub dismissed_at: Option<String>,
    pub tour_done_at: Option<String>,
}

/// `None` means the setup page has never been shown in this profile.
pub fn load_onboarding(profile_root: &Path) -> Option<OnboardingState> {
    let raw = fs::read_to_string(profile_root.join(ONBOARDING_FILENAME)).ok()?;
    // An unreadable file still means it was shown, so never treat it as a first run.
    Some(serde_json::from_str(&raw).unwrap_or_default())
}

pub fn save_onboarding(profile_root: &Path, state: &OnboardingState) -> Result<(), String> {
    write_json(&profile_root.join(ONBOARDING_FILENAME), state)
}

pub fn clear_onboarding(profile_root: &Path) -> Result<(), String> {
    match fs::remove_file(profile_root.join(ONBOARDING_FILENAME)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
            Err(format!("Failed to reset onboarding: {e}"))
        }
        _ => Ok(()),
    }
}
