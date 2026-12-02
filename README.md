# Living Worlds

Living Worlds is a scenario-independent persistent-world roleplaying extension for SillyTavern. Its long-term purpose is reliable campaign continuity, fictional time progression, independent world events and controlled NPC knowledge while preserving the player's exclusive control over their character.

## Current milestone: v0.0.1-alpha.2

This release keeps the alpha.1 settings foundation and adds manual per-chat campaign configuration. With the account preference enabled and an individual character chat open, the drawer lets you create, edit, enable/disable and delete one campaign configuration per chat. Configurations are stored in that chat's metadata under a namespaced `livingWorlds` key, validated against schema version 1 (version-4 UUID identity, field length limits, UTC application timestamps), and saved through the host's own chat saver.

There is still no AI generation, prompt injection, message modification, lorebook modification, NPC simulation, campaign clock, snapshot system or knowledge filter in this release. No API key is requested or stored by Living Worlds.

## Development target

- SillyTavern **1.19.1**, `release` branch.
- Verified source commit: `82b64a45c34facbc98ff4b9f33c067d3ccab6a17`.
- Native browser ES modules; no build step, runtime dependencies or server plugin.
- Node.js 20 or newer is needed only for the development tests.

The manifest requires SillyTavern 1.19.1 or newer. This is a compatibility floor, not a claim that every later release has been tested. The status panel checks required API availability; it does not independently validate the host commit.

## Campaign configuration behaviour

- Creation is explicit; nothing is written until **Save Campaign** is chosen, and a campaign name is required.
- Each campaign record carries a stable version-4 UUID and `createdAt`/`updatedAt` timestamps. Identity and creation time survive edits; the UUID cannot be replaced.
- Length limits: name 120, description 4,000, player character 1,000, starting location 500, rules 8,000 characters.
- Chats are isolated: each individual chat has its own campaign. A branch copied from a chat inherits its configuration and UUID but is edited independently. Group chats and states without an open individual chat cannot configure campaigns.
- Stored data that fails validation, or metadata that cannot be read safely, is shown read-only and is never repaired, overwritten or deleted by the extension.
- Saving serializes saves, re-checks the target chat and namespace before writing, and refuses stale writes after a chat switch or an external metadata edit. `campaignId` cannot change during an edit, so a campaign created elsewhere between refresh and save cannot be silently replaced.
- Deletion requires an affirmative confirmation popup; other chats and branch configurations are never deleted.
- Unsaved drafts are volatile: switching chats or choosing **Refresh / Discard** discards them with an on-screen notice. Toggling the account preference preserves the draft but disables the controls while Living Worlds is disabled.
- After a save the panel reports that the host save completed without a durability acknowledgement; verify persistence by reloading.

## Local installation and verification

The independent development repository is located at:

`D:\SillyTavern-Development\public\scripts\extensions\third-party\LivingWorlds`

Its `manifest.json` is directly in that directory. Do not introduce another nested LivingWorlds folder or move/recreate either repository. The parent SillyTavern repository ignores this extension checkout.

1. Start the development SillyTavern installation through the owner's normal launcher, if it is not already running. No configuration changes are needed.
2. Reload SillyTavern, then open **Extensions → Manage extensions**. Confirm **Living Worlds**, version `0.0.1-alpha.2`, appears. If manager-disabled, enable it there and reload when requested.
3. Open the **Living Worlds** drawer in Extensions. Confirm the version, API status and initially unchecked **Enable Living Worlds** preference.
4. Check the preference. Confirm the status reads **Enabled — manual campaign configuration only**. Wait at least two seconds for the host's debounced settings save, then reload. Confirm the checkbox remains checked.
5. Uncheck it, wait for saving, then reload again. Confirm it remains unchecked, then re-check it and wait for saving again before the campaign steps.
6. Open an individual character chat. Confirm the campaign section reads **This chat has no campaign**, with **Create Campaign** available and no fields shown.
7. Choose **Create Campaign**, confirm the form appears marked as unsaved, choose **Save Campaign** with an empty name and confirm the required-name message appears with no write performed. Then enter a name (and optionally other fields), save, and confirm the status reads **Campaign configured — disabled**.
8. Wait a moment for the host save, reload SillyTavern (or reopen the chat) and confirm the configuration is restored with the same values.
9. Edit the campaign (for example rename it and tick **Enable this campaign**), save, reload again and confirm the edit persisted while the campaign kept its identity (the UUID is visible only in chat metadata).
10. Type an unsaved change, switch to another chat, switch back and confirm the draft was discarded with a notice and the stored values are shown.
11. Open or create a second chat and confirm its campaign section is independent of the first chat's configuration.
12. Choose **Delete Campaign**, confirm the host confirmation popup appears; cancel it first and confirm nothing changed, then delete and confirm the campaign is gone after a reload while the other chat's campaign remains.
13. Open a group chat and confirm the campaign section reads that group chats are not supported, with no create or edit controls.
14. Uncheck **Enable Living Worlds** while a campaign exists: confirm the configuration controls become unavailable and the stored campaign is untouched after a reload. Re-check the preference.
15. Disable Living Worlds through **Manage extensions**. Confirm its settings panel is removed. Re-enable and reload; confirm there is only one panel and that the saved preference is retained.
16. Use a synthetic/empty test account for these checks. No AI generation is needed. The extension should not initiate any AI requests or change roleplaying assets beyond its `livingWorlds` chat metadata and the account preference.

The manager's enabled state controls whether SillyTavern loads the extension. The panel's checkbox is a separate Living Worlds preference. Keeping the panel visible when that preference is off allows the user to turn it on again.

The configured GitHub remote is `https://github.com/janazleonhart/LivingWorlds.git`. Remote authentication, publication and branch availability have not been verified; no commit or push has been performed. Once the owner publishes the files, a fresh installation can use SillyTavern's normal extension installer with that URL. Do not install a second copy over this development checkout.

## Integration and lifecycle

`manifest.json` registers `init` as the activation hook and `dispose` as the disable/delete hook. Importing the module alone does not initialize it. `init()` coalesces concurrent calls and avoids duplicate UI/listeners. `dispose()` removes the panel, aborts its listeners and unsubscribes chat-change events without erasing preferences or campaign data. A lifecycle token prevents a pending template request from remounting a disabled extension.

`src/integration.js` is the only SillyTavern API boundary. It uses `SillyTavern.getContext()` and the verified `renderExtensionTemplateAsync`, `getExtensionManifest`, `extensionSettings`, `saveSettingsDebounced`, `chatMetadata`, `updateChatMetadata`, `eventSource`/`eventTypes` and popup interfaces. Its one direct internal import is the core `saveChat` from `script.js`, isolated here and described below. Context is reacquired after template loading, on settings interaction and before every write.

Only `extensionSettings.livingWorlds.enabled` and `chatMetadata.livingWorlds` are owned by this milestone. An absent or malformed preference is normalized to `false`; unrelated settings, unrelated metadata keys and `livingWorlds` sibling fields are preserved. Campaign writes call the host's `saveChat` for the originating chat only; the host snapshots chat metadata synchronously before its first await, which the extension's capture-check-write sequence relies on. Neither the settings saver nor `saveChat` provides a transactional durability guarantee, and the panel says so after each save. Initialization errors show a static failure message when the settings container is available and a generic console warning without dumping account data.

## Tests

From this repository:

```powershell
node --test tests/*.test.js
```

`npm test` is an equivalent convenience command; no `npm install` is required. The tests use Node's built-in runner, original code and synthetic settings only. `tests/campaign.test.js` covers schema validation, field limits, UUID and timestamp rules, metadata reading, chat isolation and stale-async persistence guards; `tests/foundation.test.js` covers the alpha.1 preference foundation.

For real DOM lifecycle checks without opening a SillyTavern account:

```powershell
node tests/serve.mjs
```

Open the printed loopback URL. The page automatically runs 23 tests (9 foundation, 14 campaign) and displays their results. Stop the server with Ctrl+C. This server uses an ephemeral port and an explicit file allowlist; it cannot serve `.git`, arbitrary repository files or SillyTavern runtime data. The harness uses a synthetic API adapter and a synthetic `/script.js` saver, so it does not verify the real server's account persistence or full SillyTavern styling/drawer handlers.

Verified during alpha.2 development: 22 Node tests and 23 synthetic browser tests pass with no console errors. The live-account manual checklist above has not been executed. See `CHANGELOG.md` for the milestone record.

## Repository and privacy

Keep this publicly served directory code-only: original documentation, extension source and synthetic tests. Never put private chats, cards, personas, lorebooks, campaign exports, settings files, credentials or logs here, even if ignored by Git. Ignore rules do not prevent HTTP access. Runtime account settings belong to SillyTavern's user data directories outside this repository.

GitHub Desktop should use the repository path above; the parent repository should show no core changes. Codex can access it through the existing `D:\SillyTavern-Development` source folder. If a saved Codex project still points at the obsolete double-nested path, update that saved project path through the app. No GitHub Desktop changes are needed when its path already matches.

Follow `AGENTS.md`. Do not automatically commit or push; the owner reviews changes using GitHub Desktop.

## Licence decision pending

AGPL-3.0 is the proposed public release licence, subject to the project owner's approval. No licence has been selected or granted by this foundation. A `LICENSE` file and licence metadata are intentionally absent. Do not treat the upstream SillyTavern copyright notice as ownership of this original extension code.
