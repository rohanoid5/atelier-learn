# Feature flags

Any big feature ships behind a flag, so it can be tested, released gradually, and turned off without a revert.

## Add a flag

1. Add an entry to [`packages/player-app/src/flags/flags.json`](../packages/player-app/src/flags/flags.json). The frontend and Rust both read this file.

   ```json
   "my-feature": {
     "description": "What changes for the user.",
     "kind": "release",
     "variants": ["off", "on"],
     "defaults": { "dev": "on", "beta": "off", "stable": "off" },
     "labs": false,
     "addedIn": "0.2.0",
     "removeBy": "0.5.0"
   }
   ```

2. Read it. In React, `useFlag("my-feature") === "on"`. Elsewhere, `getFlag("my-feature")`. In Tauri commands, `flag_value(&app, "my-feature")`.
3. Keep the old path working until the flag is removed.

`kind` is `release`, `experiment`, or `debug`. Debug flags never need a `removeBy`. For the others, `pnpm check` fails once the app version reaches `removeBy`.

## Which value wins

1. A debug override from `/debug`. Debug builds only; release builds ignore saved overrides.
2. A Labs opt-in from Settings, for flags with `"labs": true` that are off by default.
3. The default for the build's channel.

In browser dev, `?ff_my-feature=on` sets a value for one page load.

## Channels

| Channel | How it is built |
| --- | --- |
| `dev` | `pnpm dev`, `pnpm tauri:dev`, `pnpm tauri build --debug` |
| `beta` | Release workflow with a tag such as `v0.2.0-beta.1`. Published as a prerelease. |
| `stable` | Release workflow with any other tag, or a local `pnpm tauri build` |

`ATELIER_CHANNEL=beta` selects the channel for a local release build. Keep the version in `tauri.conf.json` plain (`0.2.0`), because Windows MSI bundles reject prerelease versions.

A feature usually moves from dev to beta, then optionally Labs, then stable. After that, delete the flag and the old path. The app does not update itself or fetch settings, so changing a default always means shipping a new build.

For the `0.2.0` desktop beta, `daily-sessions`, `evidence-mastery`, `offline-python`, `first-five-minutes`, `guided-workshops` and `adaptive-mentor` are on by default. They remain off in stable and standalone static exports. Onboarding and its tour stay on in beta, and `mcp-sources` stays at `tested`.

## What flags must not do

- Do not put database migrations behind a flag. Keep migrations additive.
- Do not use a flag as a security boundary.

## The debug page

`/debug` is linked in the header of debug builds and is not included in release bundles.

- **Feature flags:** switch variants and reset them.
- **Start fresh install:** opens an empty copy of the app in `dev-sandbox/`, inside the app data folder. It has its own courses, database, MCP servers, and keychain entries. Real data is never moved or deleted.
- **Restore my data:** switches back.
- **Reopen last sandbox:** returns to the sandbox without clearing it.

Tools you are signed in to on the computer are visible in the sandbox too. Set `debug-provider-state` to simulate not having them.
