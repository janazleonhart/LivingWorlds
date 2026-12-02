# Changelog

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
