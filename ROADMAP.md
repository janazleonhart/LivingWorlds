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

This milestone still does not alter prompts, messages, lorebooks or generation. Live-account verification remains outstanding.

## Proposed next milestone — requires separate approval

After the owner completes the live SillyTavern verification of alpha.2, extend the campaign data model toward state that changes during play. Define message-linked/swipe-linked snapshot and revision rules before adding AI-driven changes. Include focused persistence and invalidation tests. This is a proposal, not authorization to implement it.

## Later review candidates

- Message-linked and swipe-linked state snapshots with reliable rollback and invalidation.
- Bounded campaign prompt summaries.
- Validated AI proposals through existing SillyTavern connections.
- Fictional time and limited off-screen NPC events.
- Controlled injection of NPC knowledge, with documented limits.

No dates or implementation commitments are assigned. Avoid a standalone engine, maintained core fork, duplicated API infrastructure or new server component without explicit approval. Keep all mechanics independent of fictional settings and preserve player agency.

## Decisions still pending

- Project-owner approval of the proposed AGPL-3.0 public release licence.
- Scope and acceptance criteria for the next implementation milestone.
- Live SillyTavern verification of alpha.1 settings persistence and alpha.2 campaign configuration on the owner's test account.
