// Generation-time prompt injection. Synchronous resolution from committed state at the verified
// GENERATION_STARTED hook (which fires before slash processing, message removal and prompt
// assembly); no AI requests and no state mutation.
import {
    applyExtensionPrompt, currentChat, getDynamicContext, onGenerationStarted, getContext,
} from './integration.js';
import { resolvePromptContext } from './resolver.js';
import { buildPromptContext } from './prompt.js';

/**
 * Boundary semantics (verified against host Generate()): 'swipe' and 'regenerate' replace the last
 * response, so revisions recorded at that position belong to the replaced response's own timeline
 * and are excluded; every other type generates at or after the current end and includes it.
 */
function boundaryIndexFor(type, messageCount) {
    return type === 'swipe' || type === 'regenerate' ? messageCount - 2 : messageCount - 1;
}

export function mountPromptInjection(hooks = {}) {
    let disposed = false;
    let lastStatus = null;
    const globallyEnabled = () => getContext().extensionSettings?.livingWorlds?.enabled === true;

    function resolveFor(boundary) {
        const context = getContext();
        const messages = Array.isArray(context.chat) ? context.chat : [];
        const view = currentChat();
        return resolvePromptContext({
            view,
            messages,
            extensionEnabled: globallyEnabled(),
            dynamicContext: getDynamicContext(),
            boundary,
        });
    }

    function injectForGeneration(type) {
        if (disposed) return;
        try {
            const messages = Array.isArray(getContext().chat) ? getContext().chat : [];
            const resolved = resolveFor(boundaryIndexFor(type, messages.length));
            const built = resolved.decision === 'none'
                ? { text: '', warnings: [] }
                : buildPromptContext({ campaign: resolved.campaign, world: resolved.world });
            const text = built.text.length ? built.text : '';
            applyExtensionPrompt(text);
            lastStatus = {
                decision: resolved.decision,
                injected: Boolean(text),
                characters: built.characters,
                warnings: [...resolved.warnings, ...built.warnings],
                reason: resolved.reason,
                revision: resolved.revision,
                worldSource: resolved.worldSource,
                historyKind: resolved.historyKind,
            };
            hooks.onResolved?.(lastStatus);
        } catch (error) {
            // Never block ordinary generation: clear the block and report.
            try {
                applyExtensionPrompt('');
            } catch { /* the host API is unavailable; nothing was registered */ }
            lastStatus = { decision: 'none', injected: false, characters: 0, warnings: [error.message], reason: 'Prompt assembly failed.' };
            hooks.onResolved?.(lastStatus);
        }
    }

    function clear(message = null) {
        if (disposed) return;
        try {
            applyExtensionPrompt('');
        } catch { /* the host API is unavailable; nothing was registered */ }
        lastStatus = { decision: 'none', injected: false, characters: 0, warnings: [], reason: message };
        hooks.onResolved?.(lastStatus);
    }

    function forceClear() {
        // Cleanup must run even after disposal: a stale prompt must never survive disable.
        try {
            applyExtensionPrompt('');
        } catch { /* the host API is unavailable; nothing was registered */ }
        lastStatus = null;
    }

    function refresh() {
        if (disposed) return;
        // Re-evaluate the standing registration after state, preference or campaign changes.
        injectForGeneration('__refresh__');
    }

    const unsubscribe = onGenerationStarted(injectForGeneration);
    // A chat switch must never leak another chat's campaign context.
    injectForGeneration('__refresh__');

    return {
        get status() { return lastStatus; },
        refresh,
        chatChanged() {
            clear('Chat changed; registered context was cleared.');
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            forceClear();
            unsubscribe();
        },
    };
}
