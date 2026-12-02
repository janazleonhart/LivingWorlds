# Living Worlds development instructions

## Project purpose

Living Worlds is a scenario-independent persistent-world roleplaying extension for SillyTavern. It improves long-running AI roleplaying through persistent campaign state, reliable continuity, fictional time progression, independent world events and controlled NPC knowledge.

The first private playtesting campaigns will be World Rot and Combine Invasion. Neither fictional setting may be hardcoded into the core extension. Keep franchise materials and personal roleplaying assets out of this repository.

## Mandatory development rules

- Do not modify SillyTavern core without explicit approval.
- Do not introduce server plugins without explicit approval.
- Reuse verified SillyTavern APIs wherever practical.
- Prefer `SillyTavern.getContext()` as the primary integration interface.
- Isolate direct internal imports inside an integration module.
- Reacquire context after asynchronous operations and chat changes.
- Use native JavaScript ES modules.
- Avoid additional runtime dependencies and build requirements unless justified and approved.
- Maintain compatibility with existing personas, characters, lorebooks and ordinary roleplaying.
- Keep campaign mechanics independent of individual fictional settings.
- Preserve exclusive player control over the player's character.
- Treat AI-generated state changes as untrusted proposals.
- Validate state proposals before applying them.
- Never allow stale asynchronous results to modify another chat or campaign revision.
- Serialize extension generation requests to avoid interference with ordinary generation.
- Maintain campaign isolation between chats and branches.
- Never store authoritative campaign state exclusively in browser local storage.
- Preserve historical state through message-linked and swipe-linked snapshots.
- Track source history and revision dependencies when validating snapshots.
- Never silently retain invalid future state following an edit, deletion or branch.
- Do not claim that frontend chat saving provides transactional durability guarantees.
- Keep initialization idempotent.
- Namespace extension settings, metadata, CSS and interface identifiers.
- Remove or deactivate extension prompt contributions and listeners appropriately when disabled.
- Do not expose credentials or collect OpenRouter API keys.
- Never commit private chats, characters, personas, lorebooks, campaign exports or other runtime data.
- Keep the publicly served extension directory code-only: source, original documentation and synthetic tests. Ignore rules do not prevent HTTP serving.
- Add focused automated tests for implemented functionality.
- Distinguish verified behaviour from assumptions and untested functionality.
- Do not expand the current implementation scope without explicit approval.
- Prioritise playable functionality over speculative architecture.
- Preserve a working extension at every development milestone.

## Current approved milestone

`v0.0.1-alpha.1` is a settings-only frontend foundation targeting SillyTavern 1.19.1, release commit `82b64a45c34facbc98ff4b9f33c067d3ccab6a17`. Implement discovery, a settings panel, a persistent enable preference defaulting to disabled, version/status display, idempotent initialization and cleanup only. Do not implement campaign simulation, NPC tracking, secondary generation, prompt injection, snapshots or knowledge filtering in this phase.

## Development workflow

Inspect relevant existing code before making changes. Implement only the currently approved feature. Run appropriate tests and report their actual results. Report changed files, integration risks, known limitations and any untested behaviour.

Do not automatically commit or push changes. The project owner reviews and manages commits using GitHub Desktop. Do not relocate, rename, recreate or delete either repository without new explicit authorization.

The proposed public release licence is AGPL-3.0, pending the project owner's decision. Do not claim an approved licence or copy upstream copyright notices.
