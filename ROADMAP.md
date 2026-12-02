# Living Worlds roadmap

## Approved foundation: v0.0.1-alpha.1

- Standard frontend extension discovery and lifecycle hooks.
- Namespaced settings drawer, version and initialization status.
- Account-level enable preference, disabled by default.
- Idempotent initialization and disable/delete cleanup.
- Original documentation, permanent development rules and synthetic tests.

This milestone does not alter prompts, messages, lorebooks or generation.

## Proposed next milestone — requires separate approval

After the owner completes the live SillyTavern smoke test, introduce a small campaign data model and explicit manual campaign setup in one chat. Define schema validation, chat/branch isolation and historical revision rules before adding AI-driven changes. Include focused persistence and invalidation tests. This is a proposal, not authorization to implement it during the foundation phase.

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
- Live SillyTavern verification of the foundation on the owner's test account.
