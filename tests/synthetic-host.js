// Only synthetic fixtures. The saver captures its target synchronously like core saveChat.
export function createHost() {
    const chats = new Map(['A', 'B'].map(id => [id, { integrity: `synthetic-${id}`, unrelated: { value: id } }]));
    const saved = new Map();
    const listeners = new Map();
    const settings = { livingWorlds: { enabled: true } };
    let selected = 'A';
    let groupId = null;
    const host = {
        chats, saved, settings, listeners, writes: [],
        confirm: async () => 1,
        finishSave: async () => {},
        eventSource: {
            on(event, listener) { if (!listeners.has(event)) listeners.set(event, new Set()); listeners.get(event).add(listener); },
            removeListener(event, listener) { listeners.get(event)?.delete(listener); },
        },
        getContext() {
            return {
                extensionSettings: settings,
                saveSettingsDebounced() {},
                renderExtensionTemplateAsync: async () => host.html,
                getExtensionManifest: () => host.manifest,
                characters: [{ avatar: 'Synthetic.png' }], characterId: 0, chatId: selected, groupId,
                chatMetadata: chats.get(selected),
                updateChatMetadata(values) { chats.set(selected, { ...chats.get(selected), ...values }); },
                eventSource: host.eventSource,
                eventTypes: { CHAT_CHANGED: 'chat_id_changed', CHAT_RENAMED: 'chat_renamed' },
                callGenericPopup: (...args) => host.confirm(...args),
                POPUP_TYPE: { CONFIRM: 1 }, POPUP_RESULT: { AFFIRMATIVE: 1 },
            };
        },
        async saveChat({ chatName }) {
            const copy = JSON.parse(JSON.stringify(chats.get(selected)));
            host.writes.push({ chatName, metadata: copy });
            await host.finishSave();
            saved.set(chatName, copy);
        },
        switchChat(id, group = null) {
            selected = id;
            groupId = group;
            for (const listener of listeners.get('chat_id_changed') ?? []) listener();
        },
        reload() { chats.set(selected, JSON.parse(JSON.stringify(saved.get(selected)))); host.switchChat(selected); },
    };
    return host;
}

export const fields = (name = 'Synthetic expedition') => ({
    enabled: false, name, description: '', playerCharacter: '', startingLocation: '', rules: '',
});
