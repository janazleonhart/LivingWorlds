# Living Worlds

Living Worlds is a scenario-independent persistent-world roleplaying extension for SillyTavern. Its long-term purpose is reliable campaign continuity, fictional time progression, independent world events and controlled NPC knowledge while preserving the player's exclusive control over their character.

## Current milestone: v0.0.1-alpha.1

This release is a frontend settings foundation. It adds a Living Worlds entry to the extension manager and a Living Worlds settings drawer, displays the version and API initialization status, and saves an account-level enable preference. The preference defaults to **disabled**. Enabling it currently changes only that preference and its status display.

There is no campaign state, AI generation, prompt injection, message modification, lorebook modification, NPC simulation, snapshot system or knowledge filter in this release. No API key is requested or stored by Living Worlds.

## Development target

- SillyTavern **1.19.1**, `release` branch.
- Verified source commit: `82b64a45c34facbc98ff4b9f33c067d3ccab6a17`.
- Native browser ES modules; no build step, runtime dependencies or server plugin.
- Node.js 20 or newer is needed only for the development tests.

The manifest requires SillyTavern 1.19.1 or newer. This is a compatibility floor, not a claim that every later release has been tested. The status panel checks required API availability; it does not independently validate the host commit.

## Local installation and verification

The independent development repository is located at:

`D:\SillyTavern-Development\public\scripts\extensions\third-party\LivingWorlds`

Its `manifest.json` is directly in that directory. Do not introduce another nested LivingWorlds folder or move/recreate either repository. The parent SillyTavern repository ignores this extension checkout.

1. Start the development SillyTavern installation through the owner's normal launcher, if it is not already running. No configuration changes are needed.
2. Reload SillyTavern, then open **Extensions → Manage extensions**. Confirm **Living Worlds**, version `0.0.1-alpha.1`, appears. If manager-disabled, enable it there and reload when requested.
3. Open the **Living Worlds** drawer in Extensions. Confirm the version, API status and initially unchecked **Enable Living Worlds** preference.
4. Check the preference. Confirm the status reads **Enabled — foundation only**. Wait at least two seconds for the host's debounced settings save, then reload. Confirm the checkbox remains checked.
5. Uncheck it, wait for saving, then reload again. Confirm it remains unchecked.
6. Disable Living Worlds through **Manage extensions**. Confirm its settings panel is removed. Re-enable and reload; confirm there is only one panel and that the saved preference is retained.
7. Use a synthetic/empty test account for these checks. No chat needs to be opened or generated. The foundation should not initiate any AI requests or change roleplaying assets.

The manager's enabled state controls whether SillyTavern loads the extension. The panel's checkbox is a separate Living Worlds preference. Keeping the panel visible when that preference is off allows the user to turn it on again.

The configured GitHub remote is `https://github.com/janazleonhart/LivingWorlds.git`. Remote authentication, publication and branch availability have not been verified; no commit or push has been performed. Once the owner publishes the files, a fresh installation can use SillyTavern's normal extension installer with that URL. Do not install a second copy over this development checkout.

## Integration and lifecycle

`manifest.json` registers `init` as the activation hook and `dispose` as the disable/delete hook. Importing the module alone does not initialize it. `init()` coalesces concurrent calls and avoids duplicate UI/listeners. `dispose()` removes the panel and aborts its listener without erasing preferences. A lifecycle token prevents a pending template request from remounting a disabled extension.

`src/integration.js` is the only SillyTavern API boundary. It uses `SillyTavern.getContext()` and the verified `renderExtensionTemplateAsync`, `getExtensionManifest`, `extensionSettings` and `saveSettingsDebounced` interfaces. There are no direct SillyTavern internal imports. Context is reacquired after template loading and on settings interaction.

Only `extensionSettings.livingWorlds.enabled` is owned by this milestone. An absent or malformed preference is normalized to `false`; unrelated settings are preserved. Persistence is delegated to SillyTavern's account settings. Calling its debounced saver does not confirm durable disk storage. Initialization errors show a static failure message when the settings container is available and a generic console warning without dumping account data.

## Tests

From this repository:

```powershell
node --test tests/foundation.test.js
```

`npm test` is an equivalent convenience command; no `npm install` is required. The tests use Node's built-in runner, original code and synthetic settings only.

For real DOM lifecycle checks without opening a SillyTavern account:

```powershell
node tests/serve.mjs
```

Open the printed loopback URL. The page automatically runs nine tests and displays their results. Stop the server with Ctrl+C. This server uses an ephemeral port and an explicit seven-file allowlist; it cannot serve `.git`, arbitrary repository files or SillyTavern runtime data. The harness uses a synthetic API adapter and does not verify the real server's account persistence or full SillyTavern styling/drawer handlers.

Verified during foundation development: seven Node tests and nine synthetic browser tests pass. The live-account manual checklist above has not been executed. See `CHANGELOG.md` for the milestone record.

## Repository and privacy

Keep this publicly served directory code-only: original documentation, extension source and synthetic tests. Never put private chats, cards, personas, lorebooks, campaign exports, settings files, credentials or logs here, even if ignored by Git. Ignore rules do not prevent HTTP access. Runtime account settings belong to SillyTavern's user data directories outside this repository.

GitHub Desktop should use the repository path above; the parent repository should show no core changes. Codex can access it through the existing `D:\SillyTavern-Development` source folder. If a saved Codex project still points at the obsolete double-nested path, update that saved project path through the app. No GitHub Desktop changes are needed when its path already matches.

Follow `AGENTS.md`. Do not automatically commit or push; the owner reviews changes using GitHub Desktop.

## Licence decision pending

AGPL-3.0 is the proposed public release licence, subject to the project owner's approval. No licence has been selected or granted by this foundation. A `LICENSE` file and licence metadata are intentionally absent. Do not treat the upstream SillyTavern copyright notice as ownership of this original extension code.
