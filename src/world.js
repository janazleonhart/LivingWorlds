// Campaign clock and typed world variables. Application timestamps are not fictional time.
import { isRecord } from './campaign.js';

export const WORLD_SCHEMA_VERSION = 1;
export const CLOCK = Object.freeze({ MINUTES_PER_DAY: 1440, HOURS_PER_DAY: 24, MINUTES_PER_HOUR: 60 });
export const VARIABLE_TYPES = Object.freeze(['integer', 'decimal', 'percentage', 'boolean', 'text']);
export const VARIABLE_LIMITS = Object.freeze({ name: 120, description: 4000, unit: 60, textValue: 2000 });
export const MAX_VARIABLES = 100;
const MAX_MINUTES = Number.MAX_SAFE_INTEGER;
// Largest day whose full minute span stays a safe integer.
const MAX_DAY = Math.floor((MAX_MINUTES - (CLOCK.MINUTES_PER_DAY - 1)) / CLOCK.MINUTES_PER_DAY) + 1;
const VARIABLE_KEYS = Object.freeze(['id', 'name', 'description', 'type', 'value', 'unit', 'min', 'max']);
const WORLD_KEYS = Object.freeze(['schemaVersion', 'campaignId', 'clock', 'variables', 'createdAt', 'updatedAt']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const NUMERIC_TYPES = Object.freeze(['integer', 'decimal', 'percentage']);

function isTimestamp(value) {
    return typeof value === 'string' && value.length === 24 && Number.isFinite(Date.parse(value))
        && new Date(value).toISOString() === value;
}

function newUuid() {
    if (typeof globalThis.crypto?.randomUUID !== 'function') throw new Error('Secure UUID creation is unavailable. Use localhost or HTTPS.');
    return globalThis.crypto.randomUUID();
}

function normalizedNames(variables) {
    return variables.map(variable => variable.name.trim().toLowerCase());
}

export function validateClock(value) {
    if (!isRecord(value)) return { valid: false, errors: ['Campaign clock must be an object.'] };
    const errors = [];
    if (Object.keys(value).some(key => key !== 'elapsedMinutes')) errors.push('Unknown clock fields; stored data was preserved.');
    if (!Number.isSafeInteger(value.elapsedMinutes) || value.elapsedMinutes < 0) {
        errors.push('Elapsed minutes must be a non-negative safe integer.');
    }
    return { valid: errors.length === 0, errors };
}

function validateBounds(type, min, max) {
    const errors = [];
    if (!NUMERIC_TYPES.includes(type)) {
        if (min !== null || max !== null) errors.push('Only numeric variable types support minimum and maximum values.');
        return errors;
    }
    for (const [key, limit] of [['min', min], ['max', max]]) {
        if (limit === null) continue;
        if (type === 'integer' && !Number.isSafeInteger(limit)) errors.push(`A ${key}imum must be a safe integer for integer variables.`);
        else if (type !== 'integer' && !Number.isFinite(limit)) errors.push(`A ${key}imum must be a finite number.`);
        else if (type === 'percentage' && (limit < 0 || limit > 100)) errors.push(`A percentage ${key}imum must stay between 0 and 100.`);
    }
    if (min !== null && max !== null && min > max) errors.push('The minimum must not exceed the maximum.');
    return errors;
}

function validateValue(type, value, min, max) {
    const errors = [];
    if (type === 'integer') {
        if (!Number.isSafeInteger(value)) errors.push('An integer value must be a safe integer.');
    } else if (type === 'decimal' || type === 'percentage') {
        if (typeof value !== 'number' || !Number.isFinite(value)) errors.push('A numeric value must be a finite number.');
        else if (type === 'percentage' && (value < 0 || value > 100)) errors.push('A percentage value must stay between 0 and 100.');
    } else if (type === 'boolean') {
        if (typeof value !== 'boolean') errors.push('A boolean value must be true or false.');
    } else if (typeof value !== 'string') {
        errors.push('A text value must be a string.');
    } else if (value.length > VARIABLE_LIMITS.textValue) {
        errors.push(`A text value must not exceed ${VARIABLE_LIMITS.textValue} characters.`);
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
        if (min !== null && value < min) errors.push('The value must not fall below the minimum.');
        if (max !== null && value > max) errors.push('The value must not exceed the maximum.');
    }
    return errors;
}

export function validateVariable(value) {
    if (!isRecord(value)) return { valid: false, errors: ['A world variable must be an object.'] };
    const errors = [];
    if (Object.keys(value).some(key => !VARIABLE_KEYS.includes(key))) errors.push('Unknown variable fields; stored data was preserved.');
    if (typeof value.id !== 'string' || !UUID.test(value.id)) errors.push('Variable identity must be a version 4 UUID.');
    if (typeof value.name !== 'string' || !value.name.trim()) errors.push('Variable name is required.');
    else if (value.name.length > VARIABLE_LIMITS.name) errors.push(`Variable name must not exceed ${VARIABLE_LIMITS.name} characters.`);
    if (typeof value.description !== 'string') errors.push('Variable description must be text.');
    else if (value.description.length > VARIABLE_LIMITS.description) errors.push(`Variable description must not exceed ${VARIABLE_LIMITS.description} characters.`);
    if (!VARIABLE_TYPES.includes(value.type)) errors.push('Unsupported variable type; stored data was preserved.');
    if (typeof value.unit !== 'string') errors.push('Variable unit must be text.');
    else if (value.unit.length > VARIABLE_LIMITS.unit) errors.push(`Variable unit must not exceed ${VARIABLE_LIMITS.unit} characters.`);
    if (VARIABLE_TYPES.includes(value.type)) {
        errors.push(...validateBounds(value.type, value.min, value.max));
        errors.push(...validateValue(value.type, value.value, value.min, value.max));
    }
    return { valid: errors.length === 0, errors };
}

export function validateWorldState(value) {
    if (!isRecord(value)) return { valid: false, errors: ['Stored world state must be an object.'] };
    const errors = [];
    if (Object.keys(value).some(key => !WORLD_KEYS.includes(key))) errors.push('Unknown world-state fields; stored data was preserved.');
    if (value.schemaVersion !== WORLD_SCHEMA_VERSION) errors.push('Unsupported world-state schema version; stored data was preserved.');
    if (typeof value.campaignId !== 'string' || !UUID.test(value.campaignId)) errors.push('World state must reference a version 4 UUID campaign.');
    const clock = validateClock(value.clock);
    if (!clock.valid) errors.push(...clock.errors);
    if (!Array.isArray(value.variables)) errors.push('World variables must be a list.');
    else {
        if (value.variables.length > MAX_VARIABLES) errors.push(`At most ${MAX_VARIABLES} variables are supported per campaign.`);
        const validations = value.variables.map(validateVariable);
        errors.push(...validations.flatMap(check => check.errors));
        const names = validations.every(check => check.valid) ? normalizedNames(value.variables) : [];
        if (new Set(names).size !== names.length) errors.push('Variable names must be unique within a campaign.');
    }
    if (!isTimestamp(value.createdAt) || !isTimestamp(value.updatedAt)) errors.push('Application timestamps must be UTC ISO timestamps.');
    else if (value.updatedAt < value.createdAt) errors.push('updatedAt must not precede createdAt.');
    return { valid: errors.length === 0, errors };
}

export function createClock() {
    return { elapsedMinutes: 0 };
}

/** Returns a new clock advanced by positive whole minutes; rejects unsafe arithmetic. */
export function advanceClock(clock, minutes) {
    const check = validateClock(clock);
    if (!check.valid) throw new Error(check.errors.join(' '));
    if (!Number.isSafeInteger(minutes) || minutes <= 0) throw new Error('Advancement must be a positive whole number of minutes.');
    const next = clock.elapsedMinutes + minutes;
    if (next > MAX_MINUTES) throw new Error('That advancement would exceed the supported clock range.');
    return { elapsedMinutes: next };
}

/** Returns a new clock set to fictional day/hour/minute; rejects out-of-range or overflowing input. */
export function setClockToTime(clock, day, hour, minute) {
    const check = validateClock(clock);
    if (!check.valid) throw new Error(check.errors.join(' '));
    if (!Number.isSafeInteger(day) || day < 1) throw new Error('Day must be a whole number of at least 1.');
    if (!Number.isSafeInteger(hour) || hour < 0 || hour >= CLOCK.HOURS_PER_DAY) throw new Error('Hour must be a whole number between 0 and 23.');
    if (!Number.isSafeInteger(minute) || minute < 0 || minute >= CLOCK.MINUTES_PER_HOUR) throw new Error('Minute must be a whole number between 0 and 59.');
    if (day > MAX_DAY) throw new Error('That day would exceed the supported clock range.');
    const elapsedMinutes = (day - 1) * CLOCK.MINUTES_PER_DAY + hour * CLOCK.MINUTES_PER_HOUR + minute;
    if (!Number.isSafeInteger(elapsedMinutes)) throw new Error('That time would exceed the supported clock range.');
    return { elapsedMinutes };
}

/** Authoritative fictional display, e.g. "Day 1 — 00:00". Never derives from real time. */
export function formatClock(clock) {
    const check = validateClock(clock);
    if (!check.valid) return 'Clock unavailable';
    const withinDay = ((clock.elapsedMinutes % CLOCK.MINUTES_PER_DAY) + CLOCK.MINUTES_PER_DAY) % CLOCK.MINUTES_PER_DAY;
    const hh = String(Math.floor(withinDay / CLOCK.MINUTES_PER_HOUR)).padStart(2, '0');
    const mm = String(withinDay % CLOCK.MINUTES_PER_HOUR).padStart(2, '0');
    return `Day ${Math.floor(clock.elapsedMinutes / CLOCK.MINUTES_PER_DAY) + 1} — ${hh}:${mm}`;
}

/** Strict whole-minute parser for manual advancement input; rejects signs, fractions and unsafe sizes. */
export function parsePositiveMinutes(text) {
    const raw = typeof text === 'string' ? text.trim() : text;
    if (typeof raw !== 'string' || !/^\d+$/.test(raw)) throw new Error('Enter minutes as a whole number greater than zero.');
    const minutes = Number(raw);
    if (!Number.isSafeInteger(minutes) || minutes <= 0) throw new Error('Enter minutes as a whole number greater than zero.');
    return minutes;
}

/** Strict integer parser for form input; numbers pass through, strings must be exact integers. */
export function parseIntegerText(value) {
    if (typeof value === 'number') {
        if (!Number.isSafeInteger(value)) throw new Error('Enter a whole number within the safe integer range.');
        return value;
    }
    const raw = typeof value === 'string' ? value.trim() : value;
    if (typeof raw !== 'string' || !/^[+-]?\d+$/.test(raw)) throw new Error('Enter a whole number without fractions or extra characters.');
    const parsed = Number(raw);
    if (!Number.isSafeInteger(parsed)) throw new Error('Enter a whole number within the safe integer range.');
    return parsed;
}

function parseDecimalInput(value, label) {
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) throw new Error(`Enter ${label} as a finite number.`);
        return value;
    }
    const raw = typeof value === 'string' ? value.trim() : value;
    if (typeof raw !== 'string' || !raw) throw new Error(`Enter ${label} as a number.`);
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) throw new Error(`Enter ${label} as a finite number.`);
    return parsed;
}

/** Parses one raw form field per variable type; empty numeric constraints become null. */
export function parseVariableField(type, field, value) {
    if (field === 'value') {
        if (type === 'integer') return parseIntegerText(value);
        if (type === 'decimal' || type === 'percentage') return parseDecimalInput(value, 'a value');
        if (type === 'boolean') {
            if (typeof value !== 'boolean') throw new Error('Choose whether the boolean variable is true or false.');
            return value;
        }
        if (typeof value !== 'string') throw new Error('Enter the text value.');
        return value;
    }
    const empty = value === null || value === undefined || (typeof value === 'string' && !value.trim());
    if (empty) return null;
    if (type === 'integer') return parseIntegerText(value);
    return parseDecimalInput(value, field === 'min' ? 'a minimum' : 'a maximum');
}

function variableTextErrors(fields) {
    const errors = [];
    if (typeof fields.name !== 'string' || !fields.name.trim()) errors.push('Variable name is required.');
    else if (fields.name.length > VARIABLE_LIMITS.name) errors.push(`Variable name must not exceed ${VARIABLE_LIMITS.name} characters.`);
    if (typeof fields.description !== 'string') errors.push('Variable description must be text.');
    else if (fields.description.length > VARIABLE_LIMITS.description) errors.push(`Variable description must not exceed ${VARIABLE_LIMITS.description} characters.`);
    if (typeof fields.unit !== 'string') errors.push('Variable unit must be text.');
    else if (fields.unit.length > VARIABLE_LIMITS.unit) errors.push(`Variable unit must not exceed ${VARIABLE_LIMITS.unit} characters.`);
    return errors;
}

function buildVariable(existing, fields) {
    const type = fields.type;
    if (!VARIABLE_TYPES.includes(type)) throw new Error('Choose one of the supported variable types.');
    const errors = variableTextErrors(fields);
    if (errors.length) throw new Error(errors.join(' '));
    let min;
    let max;
    try {
        min = parseVariableField(type, 'min', fields.min);
        max = parseVariableField(type, 'max', fields.max);
    } catch (error) {
        throw new Error(`${error.message} The variable was not changed.`);
    }
    const boundErrors = validateBounds(type, min, max);
    if (boundErrors.length) throw new Error(`${boundErrors.join(' ')} The variable was not changed.`);
    let value;
    try {
        value = parseVariableField(type, 'value', fields.value);
    } catch (error) {
        const changed = existing && existing.type !== type ? 'Enter a value compatible with the new type; the stored value is not converted automatically.' : '';
        throw new Error(`${error.message}${changed ? ` ${changed}` : ' The variable was not changed.'}`);
    }
    const valueErrors = validateValue(type, value, min, max);
    if (valueErrors.length) throw new Error(`${valueErrors.join(' ')} The variable was not changed.`);
    return {
        id: existing ? existing.id : newUuid(),
        name: fields.name,
        description: fields.description,
        type,
        value,
        unit: fields.unit,
        min,
        max,
    };
}

/** Creates a variable for the list, enforcing the campaign-wide limit and unique names. */
export function createVariable(variables, fields) {
    if (!Array.isArray(variables)) throw new Error('World variables must be a list.');
    if (variables.length >= MAX_VARIABLES) throw new Error(`At most ${MAX_VARIABLES} variables are supported per campaign.`);
    const variable = buildVariable(null, fields);
    const names = normalizedNames(variables);
    if (names.includes(variable.name.trim().toLowerCase())) throw new Error('A variable with this name already exists in the campaign.');
    return [...variables, variable];
}

/** Replaces one variable by identity; renames keep the UUID and reject duplicate names. */
export function editVariable(variables, id, fields) {
    if (!Array.isArray(variables)) throw new Error('World variables must be a list.');
    const index = variables.findIndex(variable => variable.id === id);
    if (index === -1) throw new Error('The variable being edited no longer exists. Refresh the world state.');
    const existing = variables[index];
    const check = validateVariable(existing);
    if (!check.valid) throw new Error('The stored variable is invalid; editing is unavailable.');
    const variable = buildVariable(existing, fields);
    const names = variables.filter((_, at) => at !== index).map(candidate => candidate.name.trim().toLowerCase());
    if (names.includes(variable.name.trim().toLowerCase())) throw new Error('A variable with this name already exists in the campaign.');
    return [...variables.slice(0, index), variable, ...variables.slice(index + 1)];
}

/** Removes one variable by identity from a copy of the list. */
export function deleteVariable(variables, id) {
    if (!Array.isArray(variables)) throw new Error('World variables must be a list.');
    if (!variables.some(variable => variable.id === id)) throw new Error('The variable being deleted no longer exists. Refresh the world state.');
    return variables.filter(variable => variable.id !== id);
}

export function createWorldState(campaignId) {
    if (typeof campaignId !== 'string' || !UUID.test(campaignId)) throw new Error('World state requires a configured campaign identity.');
    const now = new Date().toISOString();
    return { schemaVersion: WORLD_SCHEMA_VERSION, campaignId, clock: createClock(), variables: [], createdAt: now, updatedAt: now };
}

/**
 * Builds the next world-state record from an optional stored base. The clock and variables are
 * supplied by the caller's draft; identity and timestamps come from the base when editing.
 */
export function buildWorldState(base, campaignId, { clock, variables }) {
    if (base === null) {
        const created = createWorldState(campaignId);
        return finishWorldState(created, created.createdAt, { clock, variables });
    }
    const check = validateWorldState(base);
    if (!check.valid) throw new Error('Stored world state is invalid; editing is unavailable.');
    if (base.campaignId !== campaignId) throw new Error('World state is associated with a different campaign identity. Refresh the form.');
    const next = { ...base };
    return finishWorldState(next, new Date(Math.max(Date.now(), Date.parse(base.updatedAt) + 1)).toISOString(), { clock, variables });
}

function finishWorldState(record, updatedAt, { clock, variables }) {
    const clockCheck = validateClock(clock);
    if (!clockCheck.valid) throw new Error(clockCheck.errors.join(' '));
    const variableCheck = validateWorldState({ ...record, clock, variables, updatedAt });
    if (!variableCheck.valid) throw new Error(variableCheck.errors.join(' '));
    return { ...record, clock: { ...clock }, variables: [...variables], updatedAt };
}

/** Reads the world-state section of chat metadata without changing it. */
export function readWorldMetadata(metadata, campaignId) {
    if (!isRecord(metadata)) return { kind: 'none' };
    if (!Object.hasOwn(metadata, 'livingWorlds')) return { kind: 'none' };
    const namespace = metadata.livingWorlds;
    if (!isRecord(namespace)) return { kind: 'none' };
    if (!Object.hasOwn(namespace, 'world')) return { kind: 'none' };
    const validation = validateWorldState(namespace.world);
    if (!validation.valid) return { kind: 'invalid', message: validation.errors.join(' ') };
    if (campaignId === undefined || namespace.world.campaignId !== campaignId) {
        return { kind: 'foreign', message: 'Stored world state is associated with a different campaign identity. It was left unchanged.' };
    }
    return { kind: 'configured', world: structuredClone(namespace.world) };
}
