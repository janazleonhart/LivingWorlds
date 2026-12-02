import { init, dispose } from '../index.js';
import { createHost } from './synthetic-host.js';
import { createCampaign } from '../src/campaign.js';
import { buildWorldState } from '../src/world.js';
import {
    currentChat, establishHistoryBaseline, persistCampaign, persistWorldState, setDynamicContext,
} from '../src/integration.js';

export async function runContextBrowserTests({ run, check }) {
    dispose();
    const host = createHost();
    host.manifest = await (await fetch('../manifest.json')).json();
    host.html = await (await fetch('../settings.html')).text();
    globalThis.SillyTavern = host;
    globalThis.livingWorldsSyntheticHost = host;
    const q = selector => document.querySelector(selector);
    const context = name => q(`#living-worlds-context-${name}`);
    async function until(condition) {
        for (let i = 0; i < 100; i++) {
            if (condition()) return;
            await new Promise(resolve => setTimeout(resolve, 10));
        }
        throw new Error('Timed out waiting for synthetic operation');
    }
    const options = { loadSaver: async () => host.saveChat };
    host.chats.set('C', { integrity: 'synthetic-C', unrelated: { value: 'C' } });
    host.switchChat('C');
    host.sendMessage('C', 'Intro', { is_user: true });
    host.sendMessage('C', 'Reply');
    const campaign = createCampaign({
        enabled: true, name: 'Context campaign', description: 'Described.', playerCharacter: 'The Warden',
        startingLocation: 'Greyfall', rules: 'Manual clock only.',
    });
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, buildWorldState(null, campaign.campaignId, { clock: { elapsedMinutes: 120 }, variables: [] }), options);
    await establishHistoryBaseline(currentChat().target, options);
    await init();

    await run('Dynamic Context defaults to off and the preference controls injection only', async () => {
        check(context('enabled').checked === false, 'Dynamic Context defaulted on');
        check(host.prompts.get('livingWorldsContext')?.value === '', 'Disabled preference registered a prompt');
        check(context('status').textContent.includes('disabled'), 'Status unclear');
        const writes = host.writes.length;
        context('enabled').click();
        await until(() => context('status').textContent.includes('Injecting'));
        check(host.prompts.get('livingWorldsContext')?.value?.includes('Context campaign') === true, 'Enabling did not register the prompt');
        check(host.writes.length === writes, 'Preference toggle wrote chat data');
        context('enabled').click();
        await until(() => host.prompts.get('livingWorldsContext')?.value === '');
        context('enabled').click();
        await until(() => host.prompts.get('livingWorldsContext')?.value?.includes('Context campaign') === true);
    });

    await run('the preview matches the injected prompt without AI requests or state writes', async () => {
        context('refresh').click();
        await until(() => context('preview').textContent.includes('Context campaign'));
        check(context('preview').textContent.includes('Fictional time: Day 1 — 02:00 (120 minutes elapsed)'), 'Preview lacks the committed clock');
        check(context('size').textContent.includes('characters'), 'Character count missing');
        host.emitGeneration('normal');
        check(host.prompts.get('livingWorldsContext').value === context('preview').textContent, 'Preview and injected prompt differ');
        const writes = host.writes.length;
        context('refresh').click();
        check(host.writes.length === writes, 'Preview mutated chat data');
    });

    await run('unsaved drafts never reach the preview or the injected prompt', async () => {
        q('#living-worlds-clock-1h').click();
        context('refresh').click();
        check(context('preview').textContent.includes('02:00 (120 minutes elapsed)'), 'Draft leaked into the preview');
        host.emitGeneration('normal');
        check(host.prompts.get('livingWorldsContext').value.includes('02:00 (120 minutes elapsed)'), 'Draft leaked into the injection');
        q('#living-worlds-world-refresh').click();
    });

    await run('a disabled campaign injects nothing and the interface explains why', async () => {
        await persistCampaign(currentChat().target, { ...campaign, enabled: false }, options);
        context('refresh').click();
        await until(() => context('message').textContent.includes('Nothing would be injected'));
        check(context('message').textContent.includes('campaign is disabled'), 'Withholding reason unclear');
        check(context('preview').hidden, 'Disabled campaign rendered a preview');
        check(context('availability').textContent.includes('World state: available'), 'Availability mismatch');
        host.emitGeneration('normal');
        check(host.prompts.get('livingWorldsContext').value === '', 'Disabled campaign injected context at generation');
        await persistCampaign(currentChat().target, campaign, options);
        context('refresh').click();
        await until(() => context('preview').textContent.includes('Authoritative world state'));
    });

    await run('chat switching clears the registered prompt and refreshes the section', async () => {
        host.switchChat('B');
        await until(() => host.prompts.get('livingWorldsContext')?.value === '');
        check(context('status').textContent.includes('cleared'), 'Chat switch not explained');
        host.switchChat('C');
        await until(() => context('preview').textContent.includes('Context campaign'));
        host.emitGeneration('normal');
        check(host.prompts.get('livingWorldsContext').value.includes('Context campaign'), 'Return switch did not re-register');
    });

    await run('untracked campaigns withhold world state with an explicit warning', async () => {
        host.chats.set('D', { integrity: 'synthetic-D', unrelated: { value: 'D' } });
        host.sendMessage('D', 'Hello', { is_user: true });
        const legacy = createCampaign({ enabled: true, name: 'Legacy campaign', description: '', playerCharacter: '', startingLocation: '', rules: '' });
        host.switchChat('D');
        await persistCampaign(currentChat().target, legacy, options);
        await persistWorldState(currentChat().target, buildWorldState(null, legacy.campaignId, { clock: { elapsedMinutes: 30 }, variables: [] }), options);
        context('refresh').click();
        await until(() => context('message').textContent.includes('world state was withheld'));
        check(context('preview').textContent.includes('Legacy campaign') && !context('preview').textContent.includes('Authoritative world state'), 'Untracked campaign injected world state');
        host.switchChat('C');
        await until(() => context('preview').textContent.includes('Context campaign'));
    });

    await run('the copy control reports an unavailable clipboard without breaking', async () => {
        const previous = navigator.clipboard;
        Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
        context('copy').click();
        await until(() => context('message').textContent.includes('clipboard'));
        if (previous !== undefined) Object.defineProperty(navigator, 'clipboard', { value: previous, configurable: true });
    });
}
