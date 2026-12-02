# Changelog

## 0.0.1-alpha.3 — 2026-12-02

### Added

- A manually controlled campaign clock: a non-negative safe integer of elapsed fictional minutes displayed as `Day 1 — 00:00`, with 1,440-minute days. Advancement is available by 1 hour, 6 hours, 1 day, a custom positive whole-minute amount, and by explicitly setting day, hour and minute. Moving the clock backwards requires an affirmative confirmation popup.
- Typed world variables with stable version-4 UUID identity: integer, decimal number, percentage, boolean and text. Optional descriptions and units, optional numeric minimum/maximum constraints where the type supports them, required unique names (trimmed, case-insensitive), a documented 100-variable limit per campaign and documented field length limits.
- A world-state record (schema version 1) stored in the existing per-chat `livingWorlds` metadata namespace under a `world` key, associated with the current campaign UUID, created only by an explicit Initialise and Save World State action. Opening a chat writes nothing.
- World-state management controls: explicit initialisation, Save World State, Refresh / Discard, an unsaved-changes clock display marker and message, and validation feedback distinct from persistence warnings.
- Verified branch detection: SillyTavern 1.19.1 branch and checkpoint creation stamps `main_chat` into chat metadata, so branches show a specific inherited-state warning while every world-state view shows the general historical-rollback limitation warning.
- An explicit, confirmed Discard Stored World State action for stored world state that is malformed or attributed to a different campaign identity; such data is otherwise preserved, read-only and never repaired.
- Campaign deletion now also removes world state attributed to the deleted campaign after the existing confirmation; foreign or malformed world state survives and replacement campaigns start without inherited state.
- Twenty-eight additional Node tests and thirteen additional synthetic browser tests covering the clock, variables, world-state persistence, isolation and interface behaviour.

### Changed

- The drawer now nests collapsible Campaign configuration and World State sections inside the existing Living Worlds drawer.
- Campaign and world-state action buttons use a responsive full-width flex row that does not wrap short labels in narrow extension columns.
- Validation rejections that occur before any mutation or save attempt now display plain validation feedback (for example `Campaign name is required. No changes were saved.`) instead of a persistence-uncertainty warning; durability wording is reserved for operations that actually reach the host saver.
- Chat-change listening moved to a single shared subscription owned by the lifecycle hooks; each settings section refreshes itself and reports its own discarded drafts.

### Verification

- 50 Node tests and 36 synthetic browser lifecycle tests pass with no console errors; all alpha.1 and alpha.2 tests continue to pass.
- Branch inheritance was verified against SillyTavern 1.19.1 source: `bookmarks.js` mints branch metadata as `main_chat` plus a fresh `integrity`, and `saveChat` merges `withMetadata` over the current chat metadata, so branches inherit the `livingWorlds` namespace while remaining isolated by their fresh integrity slug.
- Live-account behaviour (real chat saves, real popups, drawer toggling, extension manager lifecycle) remains a manual check.

### Scope and limitations

- No AI generation, prompt injection, automatic clock progression, timers, NPC or faction simulation, automatic variable updates, formulas, snapshots, rollback or CharacterStats integration.
- The clock never derives from real-world time; sending roleplay messages does not advance it.
- Historical clock and variable restoration for branches is not supported in this release and is visibly warned about in the interface.
- Group chats and chats without a verifiable identity cannot configure campaigns or world state.
- Host savers provide no transactional durability guarantee; both panels say so after each save.
- Proposed AGPL-3.0 licence remains pending owner approval; no licence file is supplied.
- No automatic commit or push.

## 0.0.1-alpha.2 — 2026-12-02

### Added

- Per-chat campaign configuration inside the existing Living Worlds drawer: explicit creation, name/description/player character/starting location/rules editing, and campaign enable/disable applied on save.
- Campaign records validated against schema version 1: version-4 UUID identity, required fields, documented length limits, UTC application timestamps and rejection of unknown fields. `campaignId` and `createdAt` are immutable after creation.
- Campaign persistence in chat metadata under a `livingWorlds` namespace that preserves unrelated metadata and sibling keys, written through the host's `saveChat` with an explicit originating chat name.
- Chat isolation: each individual chat holds its own campaign; copied branches inherit identity and are edited independently; group and absent chats cannot configure campaigns.
- Stale asynchronous protection: capture-check-write sequencing, serialized saves, campaign-identity and namespace-fingerprint guards, chat-change listeners with automatic form refresh, and lifecycle cancellation of pending confirmation dialogs.
- Safe handling of malformed or unsupported stored data: displayed read-only, never repaired, never overwritten and never automatically replaced.
- Deletion only after an affirmative host confirmation popup; cancellation and stale confirmations preserve data.
- Fourteen additional synthetic browser tests and fifteen additional Node tests covering the above.

### Verification

- 22 Node tests and 23 synthetic browser lifecycle tests pass, including the new draft-preservation regression test, with no console errors.
- Campaign persistence assumptions were checked against SillyTavern 1.19.1 source: `saveChat` snapshots chat metadata before its first await, `updateChatMetadata` reassigns metadata, chat load assigns `integrity` when absent, and `CHAT_CHANGED`/`CHAT_RENAMED` plus the popup APIs exist on the context.
- Live-account behaviour (real chat save, extension manager disable/re-enable, popup styling) remains a manual check.

### Scope and limitations

- Campaign configuration only: no AI generation, prompt injection, campaign clocks, simulation, NPC tracking, historical snapshots or CharacterStats integration.
- Group chats and chats without a verifiable identity (including any chat lacking metadata integrity before the host assigns it) are unsupported for configuration.
- The host's debounced/settings and chat savers provide no transactional durability guarantee; the panel states this after every save.
- Unsaved drafts are volatile: switching chats, using Refresh / Discard or disabling the extension discards them, with on-screen notice wherever the panel causes the discard.
- Proposed AGPL-3.0 licence remains pending owner approval; no licence file is supplied.
- No automatic commit or push.

## 0.0.1-alpha.1 — 2026-12-02

### Added

- Discoverable frontend extension manifest targeting SillyTavern 1.19.1.
- Living Worlds settings drawer with version, API status and account-level enable preference defaulting to disabled.
- Idempotent activation, listener cleanup and cancellation of stale initialization.
- Context-based integration module with no direct internal imports.
- Development instructions, privacy ignore rules, README and roadmap.
- Dependency-free Node tests and a synthetic browser lifecycle harness.

### Verification

- Independent repository at the corrected single-level path; GitHub `origin` configured.
- Parent SillyTavern remains on release commit `82b64a45c34facbc98ff4b9f33c067d3ccab6a17` with no core changes.
- Seven Node tests and nine synthetic browser lifecycle tests passed during development.
- Live-account settings persistence, real Extensions drawer behaviour and actual manager disable/re-enable remain manual checks.

### Scope and limitations

- Enabling the preference does not activate campaign mechanics in this milestone.
- No AI requests, prompt injection, chat/lorebook modification or campaign state.
- Persistence uses the host's debounced settings saver and has no transactional durability guarantee.
- Proposed AGPL-3.0 licence remains pending owner approval; no licence file is supplied.
- No automatic commit or push.
