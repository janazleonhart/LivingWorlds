# Living Worlds

Living Worlds is a scenario-independent persistent-world roleplaying extension for SillyTavern. Its long-term purpose is reliable campaign continuity, fictional time progression, independent world events and controlled NPC knowledge while preserving the player's exclusive control over their character.

## Current milestone: v0.0.1-alpha.5

This release keeps every earlier feature and adds **read-only Dynamic Context**: with the preference enabled, Living Worlds supplies validated campaign information and historically trustworthy world state to SillyTavern's ordinary narrative generation through the host's extension-prompt mechanism. Living Worlds never generates its own AI requests, never advances the world automatically and never lets the model modify stored campaign data.

## Dynamic prompt context

### Enabling and mechanism

- Enable **Enable Dynamic Context (read-only prompt injection)** in the Prompt Context section. The preference defaults to off on upgrade, controls injection only, and never affects campaign management or historical tracking.
- At each generation start, Living Worlds listens to SillyTavern's `GENERATION_STARTED` event — verified in the 1.19.1 source to fire before slash-command processing, message removal and prompt assembly — resolves committed state for that generation's boundary and registers it via the host's `setExtensionPrompt` under the single stable key `livingWorldsContext` (position `IN_PROMPT`, system role, world-info scanning disabled). Duplicate blocks are impossible: one key, replaced on every generation.
- Supported generation: SillyTavern's ordinary pipeline with Chat Completion as the primary target (the block becomes a system prompt adjacent to the chat history). Text completion receives the same block after the story string. No claims are made about other backends.

### Prompt content and format

The block is built deterministically from committed state (never unsaved drafts). Owner-authored values are wrapped in `<<<`/`>>>` fences; control characters are stripped and a closing sequence inside a value is neutralised with a zero-width space, so campaign text cannot restructure the context. Internal identifiers (campaign UUIDs, revision ids, fingerprints, schema versions, timestamps) are never sent.

```
Campaign context:
Campaign: <<<The Ashen Marches>>>
Description: <<<A grim campaign of survival.>>>
Player character: <<<Warden Ilex>>>
Starting location (historical setup, not necessarily current): <<<Greyfall Landing>>>
Campaign rules (owner-authored): <<<...>>>

Narrative instructions:
- Living Worlds maintains authoritative campaign state. The stored values above override incompatible assumptions or outdated narrative information.
- Narrate consistently with the supplied world state. Do not invent changes to authoritative values: describing an event does not itself change Living Worlds state.
- The player exclusively controls their player character. You control the narrative environment and non-player characters.
- Never present missing information as an authoritative application value.
- The supplied context is narrator-level knowledge; it is not automatically known to every non-player character.

Authoritative world state (Living Worlds maintains these values)
Fictional time: Day 2 — 06:00 (1800 minutes elapsed)
Variables:
- Gold (integer, coins): <<<150>>> [0 to 999] — Funds available
```

### Size policy

The default limit is **6,000 characters** (the host offers no reliable token estimator through existing APIs; no token counts are reported). Sections are withheld whole rather than truncating authoritative values: if the campaign configuration alone exceeds the limit nothing is injected; otherwise world-state variables are included in order until the limit is reached and the remainder is omitted with an explicit count. The Prompt Context section reports the generated character count.

### Historical resolution and withholding

- World state is injected only from a validated historical revision whose lineage the currently selected conversation still follows. An alpha.3-style campaign without historical tracking injects campaign configuration and rules but never world state.
- When the saved world state differs from the applicable revision (history changed underneath), the validated revision is used read-only and the panel says so; reconciliation is never performed automatically for prompt assembly.
- Unresolved history, revision-lineage divergence (including identical-text alternative switches recording different states), legacy swipes without `swipe_info`, and revisions whose alternative ownership cannot be verified all withhold the world-state section with a clear warning.
- Disabled or invalid campaigns, unsupported chat types and foreign or malformed data inject nothing. Ordinary generation is never blocked when Living Worlds context is unavailable.

### Regeneration, swipes and preview

- Regenerating or swiping the last response excludes the revisions recorded at that response; the pre-response revision applies when it survives validation. If no trustworthy revision exists at that boundary, world state is withheld for that generation and the reason is shown.
- **Refresh Preview** renders what would currently be injected using the same resolver and formatter as injection; it never mutates state, creates snapshots or makes AI requests. The preview reflects the current conversation — the exact context of a specific future generation may differ at regeneration/swipe boundaries.
- **Copy Prompt** copies the preview text when the clipboard is available and explains the limitation otherwise.

### Narrator-knowledge limitations

The injected instructions are narrator-level guidance inside the prompt. They are not a technical firewall: the model may still mention supplied values in NPC dialogue, and Living Worlds performs no per-NPC knowledge filtering in this release. Describing an event never changes stored state; only explicit saves do.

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

- Branches and checkpoints copy the source chat's messages (including recorded snapshots) and `livingWorlds` metadata. A branch therefore shows the state recorded at its branch point; world state from later in the original chat is flagged as inconsistent until you reconcile or save deliberately.
- Branching before the recorded baseline produces a specific unresolved-history state naming the missing baseline position; nothing is invented for the missing span.
- Edits inside a branch never modify the original chat, and original progression never leaks into the branch.

## Historical snapshots

### Snapshot schema

Each revision is a compact full snapshot stored in the message's `extra.livingWorlds` key and mirrored into the active swipe's `swipe_info[swipe].extra.livingWorlds` record (the structures SillyTavern 1.19.1 transports through its own swipe synchronization):

```json
{
  "schemaVersion": 1,
  "revisionId": "<UUID v4>",
  "previousRevisionId": "<UUID v4 | null>",
  "campaignId": "<campaign UUID v4>",
  "messageId": 0,
  "swipeId": null,
  "historyFingerprint": "<16 hex characters>",
  "world": { "<validated alpha.3 world-state record>" },
  "recordedAt": "<UTC ISO>"
}
```

The history pointer in chat metadata (`livingWorlds.history`) records only the tracking start: schema version, campaign identity, the baseline revision with its message and swipe position, and an update timestamp. Metadata caches are never trusted over validated message records.

### History identity and fingerprints

- A revision belongs to a position only while the entire preceding SELECTED conversation matches: campaign identity, message index, and a chained 53-bit fingerprint over every message up to that point (narrative role and the selected narrative text).
- Unselected alternatives are abandoned drafts, not history. Generating, deleting or reordering alternatives never invalidates revisions recorded for the alternatives that remain, and numerical swipe indices are never treated as permanent historical identity.
- Which alternative a revision belongs to is decided structurally: the active record must also be the record held by the currently selected swipe slot (verified SillyTavern `swipe_info` behaviour). Identical-text alternatives therefore still never cross-inherit each other's revisions, and a newly generated alternative starts with no record at all.
- The fingerprint is deliberately not collision-proof: it is a non-cryptographic change-detection hash, and a match is only one factor alongside campaign identity, message index, slot agreement and full snapshot validation. A collision could at worst produce a false "consistent" verdict for an edited history; it can never alter stored data.
- Message extras are excluded from fingerprints — they hold volatile rendering metadata, other extensions' state and Living Worlds' own records.
- Any edit of the selected response or of earlier conversation history changes the fingerprint chain and invalidates dependent revisions for the alternatives it affects. Unreliable history is reported, never silently reused.
- Snapshot schema version 2. Snapshots recorded by earlier alpha.4 development builds (schema version 1) are preserved untouched, reported as unsupported, and never silently reinterpreted; affected chats report unresolved history until an explicit confirmed manual reconciliation re-anchors tracking.

### Baseline and legacy campaigns

- Alpha.3 campaigns keep working unchanged: without a history pointer, world saves behave exactly as before and no snapshots are written.
- **Establish Historical Baseline** records the current world state as the first revision at the current message after a confirmation popup. It requires valid world state and at least one eligible message; nothing is fabricated for earlier messages.
- When no valid revision applies (history before the baseline, all revisions invalidated, or a branch cut off the baseline), the section reports unresolved history and **Confirm Manual Reconciliation** — an explicit, confirmed action — records the current state as the new baseline. Ordinary world-state saves are refused in that situation (except in chats with no eligible messages).

### Saves, restoration and reconciliation

- While tracking is active, **Save World State** records a full revision at the current message and swipe in the same host save as the world-state write. Repeated saves at the same position replace that revision (no competing authoritative records), and unchanged saves create no revision.
- If the current state differs from the applicable recorded revision (history changed underneath), saving requires a confirmation popup that states the new revision supersedes the recorded state.
- **Reconcile History** restores the applicable revision's clock and variables without stamping a duplicate revision. Restoration applies to world state only; campaign configuration remains independently editable.
- Event handling (edits, deletions, swipes, regeneration, message flow) only re-evaluates status — it never writes. Reconciliation, baselines and saves are always explicit user actions through the guarded, serialized persistence path.
- Deleting a campaign clears its history pointer; surviving message snapshots of the deleted campaign validate the campaign identity and can never restore it into a replacement campaign.

## Local installation and verification

The independent development repository is located at:

`D:\SillyTavern-Development\public\scripts\extensions\third-party\LivingWorlds`

Its `manifest.json` is directly in that directory. Do not introduce another nested LivingWorlds folder or move/recreate either repository. The parent SillyTavern repository ignores this extension checkout.

1. Start the development SillyTavern installation through the owner's normal launcher, if it is not already running. No configuration changes are needed.
2. Reload SillyTavern, then open **Extensions → Manage extensions**. Confirm **Living Worlds**, version `0.0.1-alpha.4`, appears. If manager-disabled, enable it there and reload when requested.
3. Open the **Living Worlds** drawer in Extensions. Confirm the version, API status and initially unchecked **Enable Living Worlds** preference.
4. Check the preference. Confirm the status reads **Enabled — manual campaign, world-state and history configuration only**. Wait at least two seconds for the host's debounced settings save, then reload. Confirm the checkbox remains checked.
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
25. In a chat with a configured, enabled campaign and world state, open the History section and confirm it reads that tracking is not established, with **Establish Historical Baseline** available. Reload without establishing and confirm no history was written by opening the chat.
26. Choose **Establish Historical Baseline**, confirm the confirmation popup and that the status reads **History is consistent** with the baseline at the current message. Use **Inspect Current Snapshot** to see the revision, position and clock. Reload and confirm the status is unchanged.
27. Advance the clock and save; confirm the authoritative revision moves to the same message with a new revision identity. Reload and confirm both persist.
28. Edit an earlier message with SillyTavern's message editor and confirm the History section reports the inconsistency; use **Reconcile History** and confirm the clock and variables return to the recorded values. Reload to verify persistence.
29. Delete the last message and confirm the section falls back to the surviving revision; reconcile if it reports a difference. Delete an earlier message instead and confirm unresolved history is reported rather than repaired; use **Confirm Manual Reconciliation** to re-anchor.
30. Regenerate or swipe the last message and confirm recorded revisions follow the selected alternative: switch between alternatives and reconcile to see each one's recorded state; confirm that regeneration itself writes nothing.
31. Create a branch or checkpoint from an earlier message and confirm the branch reports the mismatch with the original chat's later state until reconciled, that reconciliation restores the branch-point state, and that branch edits never change the original chat. Branch from before the baseline and confirm the specific unresolved-history message.
32. Open the Prompt Context section and confirm **Enable Dynamic Context** starts unchecked. Refresh the preview without enabling: confirm the status explains that injection is disabled and that nothing was written to chat metadata.
33. Enable Dynamic Context and refresh the preview: confirm the preview shows the campaign block (name, description, player character, starting location labelled as historical setup, rules), the narrative instructions and the world-state section with the fictional day/time and variables, plus the character count. Copy the preview with a real clipboard and confirm the clipboard receives the text.
34. Run a normal generation with any connection available to you and, if possible, inspect the assembled prompt (SillyTavern's prompt manager or a console token check without sending): confirm the Living Worlds block appears once, with the expected content, and that no extra AI request is made. This step is optional and can be skipped without an API connection.
35. Regenerate or swipe the last response with tracking active: confirm the injected world state corresponds to the pre-response revision (or is withheld with a reason when none applies), and that ordinary generation is never blocked.
36. Switch chats and confirm the registered prompt is cleared immediately and re-registered correctly on return; disable the campaign and confirm nothing is injected until it is re-enabled.
37. Disable Living Worlds through **Manage extensions**. Confirm its settings panel is removed. Re-enable and reload; confirm there is only one panel and that the saved preference is retained.
38. Use a synthetic/empty test account for these checks. No AI generation is needed for steps 1–33, 35–37. The extension should not initiate any AI requests of its own and must not change roleplaying assets beyond its `livingWorlds` chat metadata, message extras and the account preference.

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

`npm test` is an equivalent convenience command; no `npm install` is required. The tests use Node's built-in runner, original code and synthetic settings only. `tests/prompt.test.js` covers prompt building, resolver withholding, size bounds and generation-time injection; `tests/history.test.js` covers snapshot validation, fingerprinting, baseline semantics, reconciliation, swipe and branch behaviour; `tests/world.test.js` covers the clock arithmetic, variable typing and bounds, world-state validation, persistence and isolation; `tests/campaign.test.js` covers campaign schema, metadata reading and stale-async persistence guards; `tests/foundation.test.js` covers the alpha.1 preference foundation.

For real DOM lifecycle checks without opening a SillyTavern account:

```powershell
node tests/serve.mjs
```

Open the printed loopback URL. The page automatically runs 54 tests (9 foundation, 14 campaign, 13 world state, 11 history, 7 prompt context) and displays their results. Stop the server with Ctrl+C. This server uses an ephemeral port and an explicit file allowlist; it cannot serve `.git`, arbitrary repository files or SillyTavern runtime data. The harness uses a synthetic API adapter and a synthetic `/script.js` saver with message and generation fixtures that mirror verified SillyTavern behaviour, so it does not verify the real server's account persistence or full SillyTavern styling/drawer handlers.

Verified during alpha.5 development: 95 Node tests and 54 synthetic browser tests pass with no console errors. The live-account manual checklist above has not been executed. See `CHANGELOG.md` for the milestone record.

## Repository and privacy

Keep this publicly served directory code-only: original documentation, extension source and synthetic tests. Never put private chats, cards, personas, lorebooks, campaign exports, settings files, credentials or logs here, even if ignored by Git. Ignore rules do not prevent HTTP access. Runtime account settings belong to SillyTavern's user data directories outside this repository.

GitHub Desktop should use the repository path above; the parent repository should show no core changes. Codex can access it through the existing `D:\SillyTavern-Development` source folder. If a saved Codex project still points at the obsolete double-nested path, update that saved project path through the app. No GitHub Desktop changes are needed when its path already matches.

Follow `AGENTS.md`. Do not automatically commit or push; the owner reviews changes using GitHub Desktop.

## Licence decision pending

AGPL-3.0 is the proposed public release licence, subject to the project owner's approval. No licence has been selected or granted by this foundation. A `LICENSE` file and licence metadata are intentionally absent. Do not treat the upstream SillyTavern copyright notice as ownership of this original extension code.
