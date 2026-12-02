# Changelog

## 0.0.1-alpha.5 — 2026-12-02

### Added

- Read-only Dynamic Context injection: at SillyTavern's verified `GENERATION_STARTED` hook (which fires before slash-command processing, message removal and prompt assembly), Living Worlds resolves committed campaign state at the generation boundary and registers it through the host's `setExtensionPrompt` under one stable extension-owned key (`livingWorldsContext`), position `IN_PROMPT`, system role, world-info scanning disabled.
- A read-only resolver deciding what may be injected: global enablement, the new Dynamic Context preference (default off), campaign validity/enablement, supported chat type, world-state validity, historical tracking status, the applicable revision at the generation boundary, lineage consistency and alternative-ownership verifiability. Ambiguous or untrustworthy world state is withheld with explicit warnings; campaign configuration and rules may still inject for alpha.3-style untracked campaigns. Disabled, invalid or foreign campaigns inject nothing.
- Regeneration and swipe boundaries: revisions recorded at the replaced response are excluded from that generation's context; the pre-response revision applies when it survives validation.
- A deterministic, bounded prompt builder: campaign identity (starting location explicitly labelled historical setup), owner-authored campaign rules, authoritative world state (fictional day/time, elapsed minutes, typed variables with units, descriptions and constraints) and fixed narrative instructions. Owner text is wrapped in `<<<`/`>>>` fences with control characters stripped and closing sequences neutralised; no value is ever truncated. The default limit is 6,000 characters; overflowing variables are omitted with an explicit count and whole sections are withheld with a warning.
- A Prompt Context drawer section: the Dynamic Context preference, injection status, campaign/world availability, historical consistency, generated character count, a read-only preview built by the same resolver and formatter as injection, Refresh Preview and Copy Prompt controls, and withholding warnings.
- Historical lineage verification for prompt use: an identical-text alternative switch at an earlier position whose slot records a different state now withholds the affected world state from the prompt (the history panel and stored snapshots are unchanged), and revisions on legacy swipes without `swipe_info` are never used as authoritative prompt context.

### Verification

- 95 Node tests and 54 synthetic browser lifecycle tests pass with no console errors; all alpha.1–alpha.4 tests continue to pass.
- Host integration verified against SillyTavern 1.19.1 source: `Generate()` emits `GENERATION_STARTED` with its type before any assembly; chat-completion prompt building (`prepareOpenAIMessages`) and text-completion assembly both read extension prompts afterwards; unknown extension keys are collected as system prompts at the configured position; regenerate/swipe remove or re-select the last message only after the event.
- Live OpenRouter behaviour was not verified and is not claimed.

### Scope and limitations

- Strictly read-only: no secondary AI requests, no automatic world progression, no interpretation of narrative responses as state changes, no NPC-specific knowledge filtering. Prompt instructions are narrator-level guidance, not a technical knowledge firewall.
- Character-based size policy (the host offers no reliable token estimator through existing APIs); no token counts are reported.
- The preview reflects the current conversation; the exact context of a specific future generation may use a different boundary (regeneration and swipes exclude the replaced response's revisions).
- Quiet and impersonation generations receive the same inclusive boundary as normal generation; no claims are made about backends other than SillyTavern's ordinary generation pipeline (Chat Completion is the primary target).
- Proposed AGPL-3.0 licence remains pending owner approval; no licence file is supplied.
- No automatic commit or push.

## 0.0.1-alpha.4 — 2026-12-02

### Added

- Historical world-state snapshots: compact full records stored in the `livingWorlds` key of a message's extras and mirrored into the active swipe's per-swipe extras record (the structures SillyTavern 1.19.1 transports through `syncMesToSwipe`/`syncSwipeToMes`), so revisions follow swipe selection and regeneration automatically.
- A history identity fingerprint: a non-cryptographic 53-bit chained hash over each message's narrative role and SELECTED narrative text for the whole preceding conversation. Unselected alternatives are treated as abandoned drafts, not history: generating, deleting or reordering alternatives never invalidates revisions recorded for the alternatives that remain, and numerical swipe indices are never treated as permanent identity — which alternative a revision belongs to is decided structurally by the swipe slot that holds it, so identical-text alternatives still never cross-inherit revisions. Message extras (volatile rendering metadata and Living Worlds' own records) are excluded from fingerprints. The fingerprint is not collision-proof; a match is only ever one factor alongside campaign identity, message index, slot agreement and full snapshot validation.
- Snapshot schema version 2. Snapshots recorded by earlier alpha.4 development builds (schema version 1, whose fingerprints included the full swipe collection) are preserved untouched, reported as unsupported, and never silently reinterpreted; affected chats report unresolved history until an explicit confirmed manual reconciliation re-anchors tracking.
- Explicit baseline establishment for legacy alpha.3 campaigns and new campaigns: the current world state becomes the first recorded revision at the current message. Opening a chat never creates history; nothing is fabricated for earlier messages.
- Automatic reconciliation on verified host events (`MESSAGE_EDITED`, `MESSAGE_UPDATED`, `MESSAGE_DELETED`, `MESSAGE_SWIPED`, `MESSAGE_SWIPE_DELETED`, `MESSAGE_SENT`, `MESSAGE_RECEIVED`) plus the existing chat events: the History section re-evaluates which revision applies and reports consistency, stale state or unresolved history. Event handling never writes.
- Manual controls: Establish Historical Baseline, Reconcile History (restores the applicable revision without stamping a duplicate), Inspect Current Snapshot, and confirmed manual reconciliation that re-anchors tracking at the current position when reliable history is unavailable.
- Tracked world-state saves now record a revision at the current message and swipe position in the same host save; unchanged saves create no duplicate revision; saves are refused while history is unresolved for the current position (except in chats with no eligible messages).
- Campaign deletion clears the history pointer with the campaign; message snapshots of the deleted campaign become permanently inert because revisions validate the campaign identity.

### Changed

- The alpha.3 rollback limitation warning was replaced with an accurate description: branches inherit the revisions recorded up to their branch point, later original-chat state is flagged until reconciled or saved, and pre-baseline state cannot be restored.
- Branching before the recorded baseline produces a specific unresolved-history state naming the missing baseline position.
- The synthetic test host gained message threads and event-firing helpers mirroring verified SillyTavern message, swipe and deletion behaviour.

### Verification

- 77 Node tests and 47 synthetic browser lifecycle tests pass with no console errors; all alpha.1–alpha.3 tests continue to pass.
- Host behaviour verified against SillyTavern 1.19.1 source: `swipe_info[i].extra` per-swipe extras with `syncSwipeToMes` transport on swipe switch, `structuredClone(mes.extra)` preserved into `swipe_info[0]` on first swipe creation, message edit/delete/swipe event emission order, display-only `MORE_MESSAGES_LOADED`, and branch metadata cloning of message extras.
- Live-account behaviour (real saves, real popups, real swipe and branch flows) remains a manual check.

### Scope and limitations

- Historical restoration covers world state only; campaign configuration stays independently editable.
- Regenerating or swiping a message that holds recorded revisions invalidates them (history identity includes swipe structure); earlier revisions apply where they survive, otherwise manual reconciliation is required.
- A failed save leaves the in-memory revision applied while disk may differ; the panels report this after every save and reloading verifies the stored state.
- Snapshots scale with conversation length: evaluation hashes the history chain once per event, which is sized for playtesting-scale conversations rather than very long archives.
- No AI generation, automatic progression, prompt injection, snapshots of campaign configuration, delta/event-sourcing history, or CharacterStats integration.
- Proposed AGPL-3.0 licence remains pending owner approval; no licence file is supplied.
- No automatic commit or push.

## 0.0.1-alpha.3 — 2026-12-02

### Added

- A manually controlled campaign clock: a non-negative safe integer of elapsed fictional minutes displayed as `Day 1 — 00:00`, with 1,440-minute days. Advancement is available by 1 hour, 6 hours, 1 day, a custom positive whole-minute amount, and by explicitly setting day, hour and minute. Moving the clock backwards requires an affirmative confirmation popup.
- Typed world variables with stable version-4 UUID identity: integer, decimal number, percentage, boolean and text. Optional descriptions and units, optional numeric minimum/maximum constraints where the type supports them, required unique names (trimmed, case-insensitive), a documented 100-variable limit per campaign and documented field length limits.
- A world-state record (schema version 1) stored in the existing per-chat `livingWorlds` metadata namespace under a `world` key, associated with the current campaign UUID, created only by an explicit Initialise and Save World State action. Opening a chat writes nothing.
- World-state management controls: explicit initialisation, Save World State, Refresh / Discard, an unsaved-changes clock display marker and message, and validation feedback distinct from persistence warnings.
- Verified branch detection: SillyTavern 1.19.1 branch and checkpoint creation stamps `main_chat` into chat metadata, so branches show a specific inherited-state warning while every world-state view shows the general historical-rollback limitation warning.
- An explicit, confirmed Discard Stored World State action for stored world state that is malformed or attributed to a different campaign identity; such data is otherwise preserved, read-only and never repaired.
- Campaign deletion now also removes world state attributed to the deleted campaign after the existing confirmation; foreign or malformed world state survives and replacement campaigns start without inherited state.
- Twenty-eight additional Node tests and thirteen additional synthetic browser tests covering the clock, variables, world-state persistence, isolation and interface behaviour, plus four historical-identity regression tests added by the pre-release review (alternative generation, unrelated alternative deletion, identical-text alternatives, selective invalidation).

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
