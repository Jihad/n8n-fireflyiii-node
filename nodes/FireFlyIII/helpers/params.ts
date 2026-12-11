import type { IDataObject, IExecuteFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { isDateObject, isUuid, toAmount, toDateString, toDateTimeString, toList } from './values';

/**
 * Typed parameter readers. A parameter holds whatever an expression evaluated
 * to, so each reader checks the value at run time and names the field in its
 * error instead of trusting a cast.
 */

function fail(
	context: IExecuteFunctions,
	itemIndex: number,
	message: string,
	description?: string,
): NodeOperationError {
	return new NodeOperationError(context.getNode(), message, { itemIndex, description });
}

/**
 * What a reader calls a parameter in its error: the display name, or the
 * display name and where the parameter is, for one that a list has in every
 * row, as in `{ name: 'Weekday', where: ' in repetition 2' }`.
 */
export type Label = string | { name: string; where: string };

/**
 * A label as a message writes it: the name in single quotation marks, which
 * n8n's guidelines ask for wherever a text names a parameter or a field. The
 * readers call this, so a caller passes the name without marks.
 */
export function quoted(label: Label): string {
	return typeof label === 'string' ? `'${label}'` : `'${label.name}'${label.where}`;
}

/** How an unexpected value is named in an error message. */
export function describe(value: unknown): string {
	if (value === null) return 'null';
	if (Array.isArray(value)) return 'a list';
	if (typeof value === 'object') return 'an object';
	return `"${String(value)}"`;
}

/**
 * True for a key-value object. The prototype is deliberately not checked: a
 * value produced by an expression can come from another JavaScript realm.
 */
export function isPlainObject(value: unknown): value is IDataObject {
	return (
		typeof value === 'object' && value !== null && !Array.isArray(value) && !isDateObject(value)
	);
}

/** Nothing entered: no value, or text that is only spaces. */
export function isEmpty(value: unknown): boolean {
	return (
		value === undefined || value === null || (typeof value === 'string' && value.trim() === '')
	);
}

/** Text as entered. A number or boolean from an expression is accepted and converted. */
export function readString(
	context: IExecuteFunctions,
	name: string,
	itemIndex: number,
	label: string,
	fallback = '',
): string {
	const value: unknown = context.getNodeParameter(name, itemIndex, fallback);
	if (value === undefined || value === null) return fallback;
	if (typeof value === 'string') return value;
	if (typeof value === 'boolean') return String(value);
	if (typeof value === 'number' && Number.isFinite(value)) return String(value);
	throw fail(context, itemIndex, `${quoted(label)} must be text, but got ${describe(value)}`);
}

export function readRequiredString(
	context: IExecuteFunctions,
	name: string,
	itemIndex: number,
	label: string,
): string {
	const value = readString(context, name, itemIndex, label).trim();
	if (value === '') throw fail(context, itemIndex, `${quoted(label)} is required`);
	return value;
}

export function readBoolean(
	context: IExecuteFunctions,
	name: string,
	itemIndex: number,
	label: string,
	fallback = false,
): boolean {
	const value: unknown = context.getNodeParameter(name, itemIndex, fallback);
	if (isEmpty(value)) return fallback;
	if (typeof value === 'boolean') return value;
	if (value === 'true') return true;
	if (value === 'false') return false;
	throw fail(
		context,
		itemIndex,
		`${quoted(label)} must be true or false, but got ${describe(value)}`,
	);
}

export function readNumber(
	context: IExecuteFunctions,
	name: string,
	itemIndex: number,
	label: string,
	fallback: number,
): number {
	const value: unknown = context.getNodeParameter(name, itemIndex, fallback);
	if (isEmpty(value)) return fallback;
	const number = typeof value === 'string' ? Number(value.trim()) : value;
	if (typeof number === 'number' && Number.isFinite(number)) return number;
	throw fail(context, itemIndex, `${quoted(label)} must be a number, but got ${describe(value)}`);
}

/** One of a fixed set of values, read from a collection. `undefined` when the user did not add it. */
export function asOption<T extends string>(
	context: IExecuteFunctions,
	value: unknown,
	itemIndex: number,
	label: Label,
	allowed: readonly T[],
): T | undefined {
	if (isEmpty(value)) return undefined;
	const match = allowed.find((option) => option === value);
	if (match !== undefined) return match;
	throw fail(
		context,
		itemIndex,
		`${quoted(label)} must be one of ${allowed.join(', ')}, but got ${describe(value)}`,
	);
}

/** One of a fixed set of values, as offered by an options parameter. */
export function readOption<T extends string>(
	context: IExecuteFunctions,
	name: string,
	itemIndex: number,
	label: string,
	allowed: readonly T[],
	fallback: T,
): T {
	const value: unknown = context.getNodeParameter(name, itemIndex, fallback);
	return asOption(context, value, itemIndex, label, allowed) ?? fallback;
}

/** The keys the user added to a collection such as Additional Fields, Filters or Options. */
export function readCollection(
	context: IExecuteFunctions,
	name: string,
	itemIndex: number,
): IDataObject {
	const value: unknown = context.getNodeParameter(name, itemIndex, {});
	return isPlainObject(value) ? value : {};
}

/**
 * The rows of a list the form builds (a fixed collection), which n8n stores as
 * `{ <key>: [ ... ] }`. Empty when nothing was added. Anything else can only
 * come from an expression in place of the whole list, and is refused: taken
 * for an empty list, an update would leave the rows out without a word.
 * `label` is the plural name of the list, such as Transactions.
 */
export function asRows(
	context: IExecuteFunctions,
	raw: unknown,
	key: string,
	itemIndex: number,
	label: string,
): IDataObject[] {
	if (isEmpty(raw)) return [];
	const entries: unknown = isPlainObject(raw) ? raw[key] : undefined;
	if (entries === undefined || entries === null) {
		if (isPlainObject(raw) && Object.keys(raw).length === 0) return [];
		throw fail(
			context,
			itemIndex,
			`${quoted(label)} must be the list the form builds, but got ${describe(raw)}`,
			`From an expression, the list has the form { "${key}": [ … ] }.`,
		);
	}
	const list: unknown[] = Array.isArray(entries) ? entries : [entries];
	if (!list.every(isPlainObject)) {
		throw fail(
			context,
			itemIndex,
			`${quoted(label)} must be a list of ${label.toLowerCase()}, but got ${describe(entries)}`,
		);
	}
	return list;
}

/** The parsed text, or `undefined` when it is not JSON. `null` is valid JSON, so it is wrapped. */
function parseJson(text: string): { value: unknown } | undefined {
	try {
		return { value: JSON.parse(text) };
	} catch {
		return undefined;
	}
}

/**
 * Reads a JSON parameter that holds a list of objects, given as text or as the
 * result of an expression. One object alone counts as a list of one. Empty
 * when nothing was entered, and when an expression found nothing: that is how
 * an update leaves a list as it is.
 */
export function readJsonList(
	context: IExecuteFunctions,
	name: string,
	itemIndex: number,
	label: string,
	example: string,
): IDataObject[] {
	const raw: unknown = context.getNodeParameter(name, itemIndex, '');
	if (isEmpty(raw)) return [];
	let value = raw;
	if (typeof raw === 'string') {
		const parsed = parseJson(raw);
		if (parsed === undefined) {
			throw fail(
				context,
				itemIndex,
				`${quoted(label)} is not valid JSON`,
				`It must be a list of objects, for example ${example}.`,
			);
		}
		value = parsed.value;
	}

	if (!Array.isArray(value) && !isPlainObject(value)) {
		throw fail(
			context,
			itemIndex,
			`${quoted(label)} must be a list of objects, but got ${describe(value)}`,
		);
	}
	const list: unknown[] = Array.isArray(value) ? value : [value];
	const wrong = list.findIndex((entry) => !isPlainObject(entry));
	if (wrong !== -1) {
		throw fail(
			context,
			itemIndex,
			`${quoted(label)} must be a list of objects, but entry ${wrong + 1} is ${describe(list[wrong])}`,
		);
	}
	return list.filter(isPlainObject);
}

/**
 * Resolves Return All and Limit. `undefined` means every record.
 */
export function readLimit(context: IExecuteFunctions, itemIndex: number): number | undefined {
	if (readBoolean(context, 'returnAll', itemIndex, 'Return All', false)) return undefined;
	const limit = readNumber(context, 'limit', itemIndex, 'Limit', 50);
	if (!Number.isInteger(limit) || limit < 1) {
		throw fail(context, itemIndex, `'Limit' must be a whole number of 1 or more, but got ${limit}`);
	}
	return limit;
}

/** A switch read from a collection. `undefined` when the user did not add it. */
export function asBoolean(
	context: IExecuteFunctions,
	value: unknown,
	itemIndex: number,
	label: Label,
): boolean | undefined {
	if (isEmpty(value)) return undefined;
	if (typeof value === 'boolean') return value;
	if (value === 'true') return true;
	if (value === 'false') return false;
	throw fail(
		context,
		itemIndex,
		`${quoted(label)} must be true or false, but got ${describe(value)}`,
	);
}

/** A value for a `YYYY-MM-DD` field. `undefined` when the value is empty. */
export function asDate(
	context: IExecuteFunctions,
	value: unknown,
	itemIndex: number,
	label: Label,
): string | undefined {
	if (isEmpty(value)) return undefined;
	const date = toDateString(value, context.getTimezone());
	if (date === undefined) {
		throw fail(
			context,
			itemIndex,
			`${quoted(label)} must be a date, but got ${describe(value)}`,
			'Use a date such as 2026-01-31, or an expression such as {{ $today }}.',
		);
	}
	return date;
}

/** A value for a date-time field. `undefined` when the value is empty. */
export function asDateTime(
	context: IExecuteFunctions,
	value: unknown,
	itemIndex: number,
	label: Label,
): string | undefined {
	if (isEmpty(value)) return undefined;
	const dateTime = toDateTimeString(value, context.getTimezone());
	if (dateTime === undefined) {
		throw fail(
			context,
			itemIndex,
			`${quoted(label)} must be a date and time, but got ${describe(value)}`,
			'Use a value such as 2026-01-31T09:30:00, or an expression such as {{ $now }}.',
		);
	}
	return dateTime;
}

/** An amount as the string Firefly III expects. `undefined` when the value is empty. */
export function asAmount(
	context: IExecuteFunctions,
	value: unknown,
	itemIndex: number,
	label: Label,
): string | undefined {
	if (isEmpty(value)) return undefined;
	const amount = toAmount(value);
	if (amount === undefined) {
		throw fail(
			context,
			itemIndex,
			`${quoted(label)} must be a number such as 12.50, but got ${describe(value)}`,
		);
	}
	return amount;
}

/**
 * Firefly III IDs from comma-separated text, a single number or a list of
 * either. Empty when nothing was entered. An entry that is not a whole number
 * is an error, and so is a value that holds no ID at all, such as `,` or an
 * empty list: left out without a word, it would widen what the request covers.
 */
export function asIdList(
	context: IExecuteFunctions,
	value: unknown,
	itemIndex: number,
	label: Label,
): string[] {
	if (isEmpty(value)) return [];
	const entries: unknown[] = Array.isArray(value) ? value : [value];
	const unreadable = entries.findIndex(
		(entry) => typeof entry !== 'string' && !(typeof entry === 'number' && Number.isFinite(entry)),
	);
	const ids = unreadable === -1 ? toList(value) : [];
	const wrong = unreadable === -1 ? ids.find((id) => !/^\d+$/.test(id)) : entries[unreadable];
	if (unreadable !== -1 || wrong !== undefined) {
		throw fail(
			context,
			itemIndex,
			`${quoted(label)} must be IDs separated by commas, such as 1,4, but got ${describe(wrong)}`,
		);
	}
	if (ids.length === 0) {
		throw fail(context, itemIndex, `${quoted(label)} must hold at least one ID, such as 1,4`);
	}
	return ids;
}

/**
 * The optional Trace ID from an Options collection. Firefly III answers 400 to
 * anything but a UUID, so it is checked here, per item.
 */
export function asTraceId(
	context: IExecuteFunctions,
	value: unknown,
	itemIndex: number,
): string | undefined {
	if (isEmpty(value)) return undefined;
	const text = typeof value === 'string' ? value.trim() : '';
	if (!isUuid(text)) {
		throw fail(
			context,
			itemIndex,
			`'Trace ID' must be a UUID, but got ${describe(value)}`,
			'Example: 123e4567-e89b-12d3-a456-426614174000. Leave the field empty to send none.',
		);
	}
	return text;
}
