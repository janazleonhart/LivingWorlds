# Living Worlds

Living Worlds is a scenario-independent persistent-world roleplaying extension for SillyTavern. Its long-term purpose is reliable campaign continuity, fictional time progression, independent world events and controlled NPC knowledge while preserving the player's exclusive control over their character.

## Current milestone: v0.0.1-alpha.3

This release keeps the alpha.1 settings foundation and alpha.2 campaign configuration, and adds a manually controlled campaign clock plus typed world variables. With the account preference enabled, a configured campaign and an individual character chat open, the World State section of the drawer lets you initialise, advance, set, save and discard a fictional clock and create, edit and delete persistent typed variables. World state is stored in the same chat metadata `livingWorlds` namespace as the campaign, under a separate `world` key validated against its own schema version 1.

There is still no AI generation, prompt injection, message modification, lorebook modification, NPC simulation, automatic time progression, snapshot system or knowledge filter in this release. No API key is requested or stored by Living Worlds.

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

## Campaign clock and world variables

### World state record

- World state is created only through the explicit **Initialise World State** action followed by **Save World State**; opening a chat never writes it.
- The record is associated with the current campaign UUID and validated before modification. Malformed or unsupported stored state, and state attributed to a different campaign, is displayed read-only and never repaired, replaced or deleted — an explicit, confirmed **Discard Stored World State** action is the only way to remove it.
- Deleting a campaign removes its associated world state in the same confirmed operation. A replacement campaign starts without inherited world state.
- Clock and variable saves and campaign configuration saves preserve each other's data and all unrelated metadata.

### Campaign clock

- The clock is a non-negative safe integer of elapsed fictional minutes shown as `Day 1 — 00:00`, with 1,440-minute days. It never derives from the computer's clock, messages or timers; only manual controls change it.
- Advancement: **+1 hour**, **+6 hours**, **+1 day**, or a custom positive whole number of minutes. Setting the day (at least 1), hour (0–23) and minute (0–59) is also manual.
- Negative, fractional, non-numeric and overflowing values are rejected with plain validation feedback before anything is saved. Advancing past the safe integer range is refused.
- Moving the clock backwards requires an affirmative confirmation popup.
- Clock changes are visible (and marked unsaved) before saving and never automatically modify variables.

### World variables

- Five types are supported: integer, decimal number, percentage, boolean and text. Each variable has a stable version-4 UUID that survives renames and edits.
- Field limits: name 120 (required, unique per campaign with trimmed case-insensitive comparison), description 4,000, unit 60, text value 2,000 characters, and at most 100 variables per campaign.
- Integer values must be safe integers; decimal and percentage values must be finite numbers; percentage values stay between 0 and 100 inclusive; booleans must be actual booleans; text values must be strings.
- Optional numeric minimum and maximum constraints are supported by integer, decimal and percentage variables only; bounds must not be inverted, percentage bounds must stay within 0–100, and values must respect their bounds. Changing a variable's type requires an explicitly entered compatible value; stored values are never converted automatically.
- Variable deletion asks for confirmation. Variable content is always rendered as literal text, never HTML.

### Branching limitations

- Branches and checkpoints copy the source chat's `livingWorlds` namespace, so a branch can inherit world state from a later point in the original timeline. This is not historically accurate state, and historical clock or variable restoration is not supported in this release.
- The world-state interface always displays this limitation and, because SillyTavern 1.19.1 stamps a verified `main_chat` marker into branch metadata, names the source chat specifically inside branches. Correct inherited values manually and save.

## Local installation and verification

The independent development repository is located at:

`D:\SillyTavern-Development\public\scripts\extensions\third-party\LivingWorlds`

Its `manifest.json` is directly in that directory. Do not introduce another nested LivingWorlds folder or move/recreate either repository. The parent SillyTavern repository ignores this extension checkout.

1. Start the development SillyTavern installation through the owner's normal launcher, if it is not already running. No configuration changes are needed.
2. Reload SillyTavern, then open **Extensions → Manage extensions**. Confirm **Living Worlds**, version `0.0.1-alpha.3`, appears. If manager-disabled, enable it there and reload when requested.
3. Open the **Living Worlds** drawer in Extensions. Confirm the version, API status and initially unchecked **Enable Living Worlds** preference.
4. Check the preference. Confirm the status reads **Enabled — manual campaign and world-state configuration only**. Wait at least two seconds for the host's debounced settings save, then reload. Confirm the checkbox remains checked.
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
15. Open a chat with a configured, enabled campaign. Confirm the World State section reads that world state is not configured, that **Initialise World State** is available and that reloading without initialising leaves no world state in chat metadata.
16. Choose **Initialise World State**, confirm the clock shows `Day 1 — 00:00` marked unsaved and no data is written yet. Advance by 1 hour, 6 hours, 1 day and a custom minute amount; confirm each is visible before saving and that day rollovers read correctly. Save and reload; confirm the clock was restored.
17. Enter an invalid custom advancement (`-5`, `1.5`, `abc`) and an invalid Set Time hour (24); confirm each is rejected with a validation message and the clock is unchanged.
18. Use Set Time to move to an earlier time; confirm the backwards confirmation popup appears. Cancel first and confirm nothing changed, then confirm and save.
19. Create one variable of each type (integer, decimal, percentage, boolean, text), confirm the list rows show name, type, value and unit, then save and reload and confirm they are restored. Confirm a duplicate name is rejected, an out-of-range percentage is rejected, a boolean uses a checkbox, and text content renders literally.
20. Rename a variable and confirm its list position and behaviour persist with the same identity; edit a value and a numeric bound; change a type with an incompatible value first (rejected) and then with a compatible value. Delete a variable with the confirmation popup.
21. In a branch or checkpoint of the chat, confirm the world-state warning names the source chat, and that editing the branch's world state leaves the original chat unchanged.
22. Confirm campaign configuration edits do not disturb world state and vice versa, including after reloads.
23. Disable the campaign (untick **Enable this campaign** and save): confirm saved world state remains visible but its controls are disabled. Re-enable the campaign.
24. Choose **Delete Campaign** and confirm: after the confirmation, both campaign and world state are gone after a reload, while other chats keep their data.
25. Disable Living Worlds through **Manage extensions**. Confirm its settings panel is removed. Re-enable and reload; confirm there is only one panel and that the saved preference is retained.
26. Use a synthetic/empty test account for these checks. No AI generation is needed. The extension should not initiate any AI requests or change roleplaying assets beyond its `livingWorlds` chat metadata and the account preference.

The manager's enabled state controls whether SillyTavern loads the extension. The panel's checkbox is a separate Living Worlds preference. Keeping the panel visible when that preference is off allows the user to turn it on again.

The configured GitHub remote is `https://github.com/janazleonhart/LivingWorlds.git`. Remote authentication, publication and branch availability have not been verified; no commit or push has been performed. Once the owner publishes the files, a fresh installation can use SillyTavern's normal extension installer with that URL. Do not install a second copy over this development checkout.

## Integration and lifecycle

`manifest.json` registers `init` as the activation hook and `dispose` as the disable/delete hook. Importing the module alone does not initialize it. `init()` coalesces concurrent calls and avoids duplicate UI/listeners. `dispose()` removes the panel, aborts its listeners and unsubscribes chat-change events without erasing preferences or campaign data. A lifecycle token prevents a pending template request from remounting a disabled extension.

`src/integration.js` is the only SillyTavern API boundary. It uses `SillyTavern.getContext()` and the verified `renderExtensionTemplateAsync`, `getExtensionManifest`, `extensionSettings`, `saveSettingsDebounced`, `chatMetadata`, `updateChatMetadata`, `eventSource`/`eventTypes` and popup interfaces. Its one direct internal import is the core `saveChat` from `script.js`, isolated here and described below. Context is reacquired after template loading, on settings interaction and before every write.

Only `extensionSettings.livingWorlds.enabled` and the `chatMetadata.livingWorlds` namespace (`campaign` and `world` keys) are owned by this milestone. An absent or malformed preference is normalized to `false`; unrelated settings, unrelated metadata keys and `livingWorlds` sibling fields are preserved. Campaign and world-state writes call the host's `saveChat` for the originating chat only; the host snapshots chat metadata synchronously before its first await, which the extension's capture-check-write sequence relies on. Saves are serialized across both sections, and each section re-checks the current chat, campaign identity and stored section data before writing. Neither the settings saver nor `saveChat` provides a transactional durability guarantee, and the panels say so after each save. Initialization errors show a static failure message when the settings container is available and a generic console warning without dumping account data.

## Tests

From this repository:

```powershell
node --test tests/*.test.js
```

`npm test` is an equivalent convenience command; no `npm install` is required. The tests use Node's built-in runner, original code and synthetic settings only. `tests/world.test.js` covers the clock arithmetic, variable typing and bounds, world-state validation, persistence and isolation; `tests/campaign.test.js` covers campaign schema, metadata reading and stale-async persistence guards; `tests/foundation.test.js` covers the alpha.1 preference foundation.

For real DOM lifecycle checks without opening a SillyTavern account:

```powershell
node tests/serve.mjs
```

Open the printed loopback URL. The page automatically runs 36 tests (9 foundation, 14 campaign, 13 world state) and displays their results. Stop the server with Ctrl+C. This server uses an ephemeral port and an explicit file allowlist; it cannot serve `.git`, arbitrary repository files or SillyTavern runtime data. The harness uses a synthetic API adapter and a synthetic `/script.js` saver, so it does not verify the real server's account persistence or full SillyTavern styling/drawer handlers.

Verified during alpha.3 development: 50 Node tests and 36 synthetic browser tests pass with no console errors. The live-account manual checklist above has not been executed. See `CHANGELOG.md` for the milestone record.

## Repository and privacy

Keep this publicly served directory code-only: original documentation, extension source and synthetic tests. Never put private chats, cards, personas, lorebooks, campaign exports, settings files, credentials or logs here, even if ignored by Git. Ignore rules do not prevent HTTP access. Runtime account settings belong to SillyTavern's user data directories outside this repository.

GitHub Desktop should use the repository path above; the parent repository should show no core changes. Codex can access it through the existing `D:\SillyTavern-Development` source folder. If a saved Codex project still points at the obsolete double-nested path, update that saved project path through the app. No GitHub Desktop changes are needed when its path already matches.

Follow `AGENTS.md`. Do not automatically commit or push; the owner reviews changes using GitHub Desktop.

## Licence decision pending

AGPL-3.0 is the proposed public release licence, subject to the project owner's approval. No licence has been selected or granted by this foundation. A `LICENSE` file and licence metadata are intentionally absent. Do not treat the upstream SillyTavern copyright notice as ownership of this original extension code.
