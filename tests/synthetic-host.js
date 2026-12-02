// Only synthetic fixtures. The saver captures its target synchronously like core saveChat.
export function createHost() {
    const chats = new Map(['A', 'B'].map(id => [id, { integrity: `synthetic-${id}`, unrelated: { value: id } }]));
    const threads = new Map([['A', []], ['B', []]]);
    const saved = new Map();
    const savedMessages = new Map();
    const listeners = new Map();
    const prompts = new Map();
    const settings = { livingWorlds: { enabled: true } };
    let selected = 'A';
    let groupId = null;
    const emit = (event, ...payload) => { for (const listener of listeners.get(event) ?? []) listener(...payload); };
    const host = {
        chats, threads, saved, savedMessages, settings, listeners, writes: [], prompts,
        confirm: async () => 1,
        finishSave: async () => {},
        setExtensionPrompt(key, value, position, depth, scan, role) {
            prompts.set(key, { value: String(value ?? ''), position, depth, scan: !!scan, role });
        },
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
                chat: threads.get(selected) ?? [],
                updateChatMetadata(values) { chats.set(selected, { ...chats.get(selected), ...values }); },
                eventSource: host.eventSource,
                eventTypes: {
                    CHAT_CHANGED: 'chat_id_changed', CHAT_RENAMED: 'chat_renamed',
                    MESSAGE_EDITED: 'message_edited', MESSAGE_UPDATED: 'message_updated',
                    MESSAGE_DELETED: 'message_deleted', MESSAGE_SWIPED: 'message_swiped',
                    MESSAGE_SWIPE_DELETED: 'message_swipe_deleted',
                    MESSAGE_SENT: 'message_sent', MESSAGE_RECEIVED: 'message_received',
                    GENERATION_STARTED: 'generation_started',
                },
                callGenericPopup: (...args) => host.confirm(...args),
                setExtensionPrompt: host.setExtensionPrompt,
                POPUP_TYPE: { CONFIRM: 1 }, POPUP_RESULT: { AFFIRMATIVE: 1 },
            };
        },
        async saveChat({ chatName }) {
            const copy = JSON.parse(JSON.stringify(chats.get(selected)));
            const messages = JSON.parse(JSON.stringify(threads.get(selected) ?? []));
            host.writes.push({ chatName, metadata: copy, messages });
            await host.finishSave();
            saved.set(chatName, copy);
            savedMessages.set(chatName, messages);
        },
        switchChat(id, group = null) {
            selected = id;
            groupId = group;
            emit('chat_id_changed');
        },
        // Mirrors core Generate(): the generation event carries the type before any assembly.
        emitGeneration(type) {
            emit('generation_started', type, {}, false);
        },
        reload() {
            chats.set(selected, JSON.parse(JSON.stringify(saved.get(selected))));
            if (savedMessages.has(selected)) threads.set(selected, JSON.parse(JSON.stringify(savedMessages.get(selected))));
            host.switchChat(selected);
        },
        setMessages(id, messages) {
            threads.set(id, messages);
            return messages;
        },
        sendMessage(id, text, { is_user = false, is_system = false } = {}) {
            const thread = threads.get(id) ?? [];
            threads.set(id, thread);
            thread.push({ mes: text, is_user, is_system, extra: {} });
            emit('message_sent', thread.length - 1);
            return thread.length - 1;
        },
        editMessage(id, index, text) {
            threads.get(id)[index].mes = text;
            emit('message_edited', index);
            emit('message_updated', index);
        },
        deleteMessage(id, index) {
            const thread = threads.get(id);
            thread.splice(index, 1);
            emit('message_deleted', thread.length);
        },
        // Mirrors core ensureSwipes + swipe(regenerate): the original text becomes swipe 0 and the
        // new swipe is selected with empty per-swipe extras.
        addSwipe(id, index, text) {
            const message = threads.get(id)[index];
            if (!Array.isArray(message.swipes)) {
                message.swipes = [message.mes];
                message.swipe_info = [{ extra: JSON.parse(JSON.stringify(message.extra ?? {})) }];
                message.swipe_id = 0;
            }
            message.swipes.push(text);
            message.swipe_info.push({ extra: {} });
            message.swipe_id = message.swipes.length - 1;
            message.mes = message.swipes[message.swipe_id];
            message.extra = JSON.parse(JSON.stringify(message.swipe_info[message.swipe_id].extra ?? {}));
            emit('message_swiped', index);
            return message.swipe_id;
        },
        // Mirrors core syncSwipeToMes: selecting a swipe brings its per-swipe extras back.
        selectSwipe(id, index, swipeId) {
            const message = threads.get(id)[index];
            message.swipe_id = swipeId;
            message.mes = message.swipes[swipeId];
            message.extra = JSON.parse(JSON.stringify(message.swipe_info[swipeId]?.extra ?? {}));
            emit('message_swiped', index);
        },
        // Mirrors core swipe deletion: splice both arrays, adjust the selection, resync when the
        // active swipe was removed.
        deleteSwipe(id, index, swipeId) {
            const message = threads.get(id)[index];
            const wasActive = message.swipe_id === swipeId;
            message.swipes.splice(swipeId, 1);
            message.swipe_info.splice(swipeId, 1);
            const newSwipeId = swipeId < message.swipe_id ? message.swipe_id - 1
                : swipeId > message.swipe_id ? message.swipe_id
                    : Math.min(swipeId, message.swipes.length - 1);
            message.swipe_id = newSwipeId;
            emit('message_swipe_deleted', { messageId: index, swipeId, newSwipeId });
            if (wasActive) {
                message.mes = message.swipes[newSwipeId];
                message.extra = JSON.parse(JSON.stringify(message.swipe_info[newSwipeId]?.extra ?? {}));
                emit('message_swiped', index);
            }
            return newSwipeId;
        },
    };
    return host;
}

export const fields = (name = 'Synthetic expedition') => ({
    enabled: false, name, description: '', playerCharacter: '', startingLocation: '', rules: '',
});
