// All SillyTavern access belongs here. No direct internal imports are needed.
export const SETTINGS_KEY = 'livingWorlds';
export const EXTENSION_NAME = `third-party/${decodeURIComponent(new URL('../', import.meta.url).pathname.split('/').filter(Boolean).at(-1))}`;

export function getContext() {
    const context = globalThis.SillyTavern?.getContext?.();
    const required = ['saveSettingsDebounced', 'renderExtensionTemplateAsync', 'getExtensionManifest'];
    if (!context || !context.extensionSettings || typeof context.extensionSettings !== 'object'
        || Array.isArray(context.extensionSettings) || required.some(key => typeof context[key] !== 'function')) {
        throw new Error('Required SillyTavern extension APIs are unavailable.');
    }
    return context;
}

export function ensureSettings(context) {
    const current = context.extensionSettings[SETTINGS_KEY];
    if (current && typeof current === 'object' && !Array.isArray(current) && typeof current.enabled === 'boolean') {
        return current;
    }
    const existing = current && typeof current === 'object' && !Array.isArray(current) ? current : {};
    const settings = { ...existing, enabled: false };
    context.extensionSettings[SETTINGS_KEY] = settings;
    context.saveSettingsDebounced();
    return settings;
}

export function setEnabled(enabled) {
    const context = getContext();
    const settings = ensureSettings(context);
    if (settings.enabled !== enabled) {
        settings.enabled = enabled === true;
        context.saveSettingsDebounced();
    }
    return settings;
}
