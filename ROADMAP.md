# Living Worlds roadmap

## Approved foundation: v0.0.1-alpha.1

- Standard frontend extension discovery and lifecycle hooks.
- Namespaced settings drawer, version and initialization status.
- Account-level enable preference, disabled by default.
- Idempotent initialization and disable/delete cleanup.
- Original documentation, permanent development rules and synthetic tests.

This milestone does not alter prompts, messages, lorebooks or generation.

## Approved manual campaign configuration: v0.0.1-alpha.2

- Per-chat campaign creation, editing, enable/disable and confirmed deletion in the existing drawer.
- Schema version 1 validation: UUID identity, field limits, UTC application timestamps, unknown-field rejection, no automatic repair of malformed data.
- Campaign persistence in chat metadata under a `livingWorlds` namespace that preserves unrelated data, saved through the host's `saveChat` for the originating chat only.
- Chat and branch isolation, group-chat exclusion, serialized saves and stale-async guards against chat switches and external metadata edits.

This milestone still does not alter prompts, messages, lorebooks or generation.

## Approved campaign clock and world variables: v0.0.1-alpha.3

- A manually controlled fictional campaign clock (elapsed safe-integer minutes, `Day N — HH:MM`, 1,440-minute days) with hour/day/custom advancement, explicit time setting, backward-time confirmation, strict numeric validation and overflow detection.
- Typed world variables (integer, decimal, percentage, boolean, text) with stable UUID identity, unique names, optional units and numeric constraints, documented limits and explicit type changes.
- A world-state record (schema version 1) in the existing chat-metadata namespace, associated with the campaign UUID, initialised and saved only through explicit user actions and never written by opening a chat.
- Campaign deletion removes associated world state; foreign or malformed world state stays read-only with an explicit confirmed discard action.
- Verified branch detection through SillyTavern's `main_chat` metadata marker, with specific and general warnings that historical clock and variable restoration is unsupported.

## Approved historical snapshots: v0.0.1-alpha.4

- Full compact world-state snapshots stored in message extras and mirrored into the active swipe's per-swipe extras, reusing SillyTavern's verified swipe synchronization structures.
- Chained 53-bit history fingerprints over narrative content and swipe identity; extras excluded; identical swipe texts distinguished.
- Explicit baseline establishment for legacy campaigns; nothing fabricated before the baseline; confirmed manual reconciliation when reliable history is unavailable.
- Event-driven status re-evaluation for edits, deletions, swipes, regeneration and message flow — detection without writes; restoration and re-anchoring remain explicit, confirmed user actions.
- Tracked saves record revisions at the current message and swipe in the same host save; unresolved history blocks ordinary saves; campaign deletion makes old revisions permanently inert.

This milestone still does not alter prompts, messages, lorebooks or generation, and adds no automatic progression. Live-account verification remains outstanding.

## Approved read-only dynamic prompt injection: v0.0.1-alpha.5

- Read-only context injection through the host's extension-prompt mechanism at the verified `GENERATION_STARTED` hook, with one stable extension key, system role, world-info scanning disabled and per-generation boundary resolution.
- A resolver that withholds world state unless global enablement, campaign validity and enablement, chat support, world-state validity, historical tracking, revision applicability, lineage consistency and alternative ownership all hold; campaign configuration and rules may inject for untracked legacy campaigns; disabled or invalid situations inject nothing.
- A deterministic bounded builder (6,000-character default) with fenced owner data, fixed narrative instructions and no internal identifiers; whole-section withholding and counted variable omission instead of truncation.
- Regeneration and swipe boundaries exclude the replaced response's revisions; the Prompt Context section provides the preference (default off), status, availability, consistency, character count, preview and copy controls.
- Lineage verification for prompt use: identical-text alternative divergence and unverifiable legacy swipe ownership withhold world state from the prompt without altering stored history.

This milestone is strictly read-only: no secondary AI requests, no automatic progression, no interpretation of narrative as state changes, no NPC knowledge filtering. Live-account verification remains outstanding.

## Proposed next milestones — require separate approval

Per the original roadmap separation:

- Alpha.6: validated AI-assisted state proposals — the model may propose clock and variable changes that the user explicitly reviews and applies through the existing validation and snapshot machinery. No automatic application.
- Alpha.7: world events and chronicle — scheduled or narratively anchored world happenings and a growing campaign record, with strict manual control.

Define validation, approval and invalidation rules before implementing either. These are proposals, not authorizations to implement.

## Future architecture directions (records only, not commitments)

- Optional CharacterStats integration instead of duplicating existing character-sheet functionality.
- Configurable RPG progression systems.
- Context-sensitive knowledge retrieval.
- A distinction between source lore, evolving campaign state, historical events and character-specific knowledge.
- A campaign encyclopedia that can grow through approved roleplay developments.
- Support for original user-created worlds.

No dates or implementation commitments are assigned. Avoid a standalone engine, maintained core fork, duplicated API infrastructure or new server component without explicit approval. Keep all mechanics independent of fictional settings and preserve player agency.

## Decisions still pending

- Project-owner approval of the proposed AGPL-3.0 public release licence.
- Scope and acceptance criteria for the next implementation milestone.
- Live SillyTavern verification of alpha.1 settings persistence, alpha.2 campaign configuration, alpha.3 clock and world state, alpha.4 historical snapshots and alpha.5 dynamic prompt context on the owner's test account.
