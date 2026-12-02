// Campaign configuration only. Application timestamps are not fictional time.
export const SCHEMA_VERSION = 1;
export const FIELD_LIMITS = Object.freeze({ name: 120, description: 4000, playerCharacter: 1000, startingLocation: 500, rules: 8000 });
export const EDITABLE_FIELDS = Object.freeze(['enabled', ...Object.keys(FIELD_LIMITS)]);
const KEYS = ['schemaVersion', 'campaignId', ...EDITABLE_FIELDS, 'createdAt', 'updatedAt'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        && [Object.prototype, null].includes(Object.getPrototypeOf(value));
}

function fieldErrors(value) {
    if (!isRecord(value)) return ['Campaign fields must be an object.'];
    const errors = [];
    if (typeof value.enabled !== 'boolean') errors.push('enabled must be a boolean.');
    for (const [key, max] of Object.entries(FIELD_LIMITS)) {
        if (typeof value[key] !== 'string') errors.push(`${key} must be text.`);
        else if (value[key].length > max) errors.push(`${key} must not exceed ${max} characters.`);
    }
    if (typeof value.name === 'string' && !value.name.trim()) errors.push('Campaign name is required.');
    return errors;
}

function isTimestamp(value) {
    return typeof value === 'string' && value.length === 24 && Number.isFinite(Date.parse(value))
        && new Date(value).toISOString() === value;
}

export function validateCampaign(value) {
    if (!isRecord(value)) return { valid: false, errors: ['Stored campaign must be an object.'] };
    const errors = fieldErrors(value);
    if (value.schemaVersion !== SCHEMA_VERSION) errors.push('Unsupported campaign schema version; stored data was preserved.');
    if (typeof value.campaignId !== 'string' || !UUID.test(value.campaignId)) errors.push('campaignId must be a version 4 UUID.');
    if (!isTimestamp(value.createdAt) || !isTimestamp(value.updatedAt)) errors.push('Application timestamps must be UTC ISO timestamps.');
    else if (value.updatedAt < value.createdAt) errors.push('updatedAt must not precede createdAt.');
    if (Object.keys(value).some(key => !KEYS.includes(key))) errors.push('Unknown campaign fields; stored data was preserved.');
    return { valid: errors.length === 0, errors };
}

function editableValues(fields) {
    const errors = fieldErrors(fields);
    if (isRecord(fields) && Object.keys(fields).some(key => !EDITABLE_FIELDS.includes(key))) errors.push('Unexpected configuration field.');
    if (errors.length) throw new Error(errors.join(' '));
    return Object.fromEntries(EDITABLE_FIELDS.map(key => [key, fields[key]]));
}

export function createCampaign(fields) {
    const values = editableValues(fields);
    if (typeof globalThis.crypto?.randomUUID !== 'function') throw new Error('Secure UUID creation is unavailable. Use localhost or HTTPS.');
    const now = new Date().toISOString();
    return { schemaVersion: SCHEMA_VERSION, campaignId: globalThis.crypto.randomUUID(), ...values, createdAt: now, updatedAt: now };
}

export function editCampaign(campaign, fields) {
    const validation = validateCampaign(campaign);
    if (!validation.valid) throw new Error(validation.errors.join(' '));
    const values = editableValues(fields);
    return { ...campaign, ...values, updatedAt: new Date(Math.max(Date.now(), Date.parse(campaign.updatedAt) + 1)).toISOString() };
}

export function readCampaignMetadata(metadata) {
    if (!isRecord(metadata)) return { kind: 'invalid', message: 'Chat metadata is malformed; no data was changed.' };
    if (!Object.hasOwn(metadata, 'livingWorlds')) return { kind: 'empty' };
    const namespace = metadata.livingWorlds;
    if (!isRecord(namespace)) return { kind: 'invalid', message: 'Living Worlds metadata is malformed; no data was changed.' };
    if (!Object.hasOwn(namespace, 'campaign')) return { kind: 'empty' };
    const validation = validateCampaign(namespace.campaign);
    if (!validation.valid) return { kind: 'invalid', message: validation.errors.join(' ') };
    return { kind: 'configured', campaign: structuredClone(namespace.campaign) };
}
