# Changelog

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
