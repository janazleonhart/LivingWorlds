// Read-only resolution of what campaign information may safely be injected at a generation boundary.
import { applicableSnapshot, lineageConsistent } from './history.js';

/**
 * Decides which sections may be injected. `view` is the currentChat() result; `messages` the live
 * chat array; `boundary` an inclusive maximum message index for historical applicability (null =
 * the last message). The resolver never reads unsaved editor drafts and never mutates state.
 */
export function resolvePromptContext({ view, messages, extensionEnabled, dynamicContext, boundary = null }) {
    const list = Array.isArray(messages) ? messages : [];
    const base = { warnings: [], historyKind: null, revision: null, worldSource: null };
    if (!extensionEnabled) {
        return { ...base, decision: 'none', reason: 'Living Worlds is disabled.', campaign: null, world: null };
    }
    if (!dynamicContext) {
        return { ...base, decision: 'none', reason: 'Dynamic Context is disabled.', campaign: null, world: null };
    }
    if (view.kind !== 'configured') {
        return { ...base, decision: 'none', reason: view.message ?? 'This chat has no campaign configuration.', campaign: null, world: null };
    }
    if (!view.campaign.enabled) {
        return { ...base, decision: 'none', reason: 'The campaign is disabled.', campaign: null, world: null };
    }
    const campaign = {
        name: view.campaign.name,
        description: view.campaign.description,
        playerCharacter: view.campaign.playerCharacter,
        startingLocation: view.campaign.startingLocation,
        rules: view.campaign.rules,
    };
    const campaignOnly = warning => ({ ...base, decision: 'campaign-only', reason: null, campaign, world: null, warnings: [warning] });
    if (view.world.kind !== 'configured') {
        return campaignOnly(`World state is not available for injection: ${view.world.kind === 'none' ? 'world state is not configured.' : view.world.message}`);
    }
    const pointer = view.history;
    if (pointer.kind === 'none') {
        return campaignOnly('Historical tracking is not established for this campaign; potentially inherited or ambiguous world state is withheld.');
    }
    if (pointer.kind === 'foreign' || pointer.kind === 'invalid') {
        return campaignOnly(`Historical tracking is unavailable: ${pointer.message}`);
    }
    const revision = applicableSnapshot(list, view.campaign.campaignId, boundary);
    if (!revision) {
        return campaignOnly('No recorded historical revision applies at this generation boundary; world state is withheld.');
    }
    const revisionMessage = list[revision.messageId];
    if (Array.isArray(revisionMessage?.swipes) && revisionMessage.swipes.length > 0 && !Array.isArray(revisionMessage.swipe_info)) {
        return campaignOnly('The recorded revision’s alternative ownership cannot be verified (legacy swipe data); world state is withheld.');
    }
    if (!lineageConsistent(list, revision)) {
        return campaignOnly('The selected conversation diverges from the recorded state lineage of the applicable revision; world state is withheld.');
    }
    const warnings = [];
    if (!sameWorld(view.world.world, revision.world)) {
        warnings.push('The saved world state differs from the recorded revision; the validated historical revision is used as read-only context.');
    }
    return {
        ...base,
        decision: 'full',
        reason: null,
        campaign,
        world: revision.world,
        worldSource: 'recorded-revision',
        revision: { messageId: revision.messageId, swipeId: revision.swipeId, recordedAt: revision.recordedAt },
        warnings,
    };
}

function sameWorld(left, right) {
    if (left.clock.elapsedMinutes !== right.clock.elapsedMinutes) return false;
    const project = variables => JSON.stringify(variables.map(variable => [variable.id, variable.name, variable.type, variable.value, variable.unit, variable.min, variable.max]));
    return project(left.variables) === project(right.variables);
}
