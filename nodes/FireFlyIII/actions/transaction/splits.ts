import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import type { ShowFor } from '../../helpers/descriptions';
import { asRecordId } from '../../helpers/locators';
import { describe, isPlainObject, readString } from '../../helpers/params';
import { toAmount, toList } from '../../helpers/values';

/**
 * The three ways to enter the splits of a transaction, shared by Create and
 * Update: one split as plain fields, a list of splits, or JSON.
 */

export const INPUT_MODES = ['single', 'splits', 'json'] as const;
export type InputMode = (typeof INPUT_MODES)[number];

export function inputModeProperty(show: ShowFor): INodeProperties {
	return {
		displayName: 'Input Mode',
		name: 'inputMode',
		type: 'options',
		noDataExpression: true,
		default: 'single',
		displayOptions: { show },
		options: [
			{
				name: 'JSON',
				value: 'json',
				description:
					'The splits as a JSON list in the field names of the Firefly III API. Use it when the number of splits comes from an expression.',
			},
			{
				name: 'Multiple Splits',
				value: 'splits',
				description: 'A transaction that is divided over several categories, budgets or accounts',
			},
			{
				name: 'Single Transaction',
				value: 'single',
				description: 'A transaction with one amount, one source and one destination',
			},
		],
	};
}

export function groupTitleProperty(show: ShowFor, description: string): INodeProperties {
	return {
		displayName: 'Group Title',
		name: 'groupTitle',
		type: 'string',
		default: '',
		placeholder: 'e.g. Weekly shopping',
		description,
		displayOptions: { show: { ...show, inputMode: ['splits', 'json'] } },
	};
}

export function splitsJsonProperty(show: ShowFor, description: string): INodeProperties {
	return {
		displayName: 'Splits (JSON)',
		name: 'splitsJson',
		type: 'json',
		default: '[]',
		required: true,
		placeholder:
			'e.g. [{ "type": "withdrawal", "date": "2026-01-31", "amount": "12.50", "description": "Groceries", "source_id": "1", "destination_name": "Market" }]',
		description,
		displayOptions: { show: { ...show, inputMode: ['json'] } },
	};
}

function fail(
	context: IExecuteFunctions,
	itemIndex: number,
	message: string,
	description?: string,
): NodeOperationError {
	return new NodeOperationError(context.getNode(), message, { itemIndex, description });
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
 * A split given as JSON is sent as it is, in the API's own field names. Only
 * what JSON cannot express the way Firefly III wants it is converted: an
 * amount written as a number, and tags written as one comma-separated string.
 */
function normalizeJsonSplit(
	context: IExecuteFunctions,
	split: IDataObject,
	itemIndex: number,
	position: number,
): IDataObject {
	const normalized: IDataObject = { ...split };
	for (const key of ['amount', 'foreign_amount']) {
		const value = split[key];
		if (typeof value !== 'number') continue;
		const amount = toAmount(value);
		if (amount === undefined) {
			throw fail(
				context,
				itemIndex,
				`"${key}" in split ${position} must be a number such as 12.50, but got ${describe(value)}`,
			);
		}
		normalized[key] = amount;
	}
	if (typeof split.tags === 'string') normalized.tags = toList(split.tags);
	return normalized;
}

/** Reads Splits (JSON): a list of objects, as text or as the result of an expression. */
export function readJsonSplits(context: IExecuteFunctions, itemIndex: number): IDataObject[] {
	const raw: unknown = context.getNodeParameter('splitsJson', itemIndex, '');
	let value = raw;
	if (typeof raw === 'string') {
		if (raw.trim() === '') return [];
		const parsed = parseJson(raw);
		if (parsed === undefined) {
			throw fail(
				context,
				itemIndex,
				'Splits (JSON) is not valid JSON',
				'It must be a list of objects, for example [{ "amount": "12.50", "description": "Groceries" }].',
			);
		}
		value = parsed.value;
	}

	const list: unknown[] = isPlainObject(value) ? [value] : Array.isArray(value) ? value : [];
	if ((!Array.isArray(value) && !isPlainObject(value)) || !list.every(isPlainObject)) {
		throw fail(
			context,
			itemIndex,
			`Splits (JSON) must be a list of objects, but got ${describe(value)}`,
		);
	}
	return list.map((split, index) => normalizeJsonSplit(context, split, itemIndex, index + 1));
}

/**
 * Reads the entries of the Splits list `name`. Each entry is returned flat: its
 * own fields together with those of the collection nested in it (`nested`).
 */
export function readSplitEntries(
	context: IExecuteFunctions,
	itemIndex: number,
	name: string,
	nested: string,
): IDataObject[] {
	const raw: unknown = context.getNodeParameter(name, itemIndex, {});
	const entries: unknown = isPlainObject(raw) ? raw.split : undefined;
	if (entries === undefined || entries === null) return [];
	const list: unknown[] = Array.isArray(entries) ? entries : [entries];
	if (!list.every(isPlainObject)) {
		throw fail(context, itemIndex, `Splits must be a list of splits, but got ${describe(entries)}`);
	}
	return list.map((entry) => {
		const inner = entry[nested];
		return { ...entry, ...(isPlainObject(inner) ? inner : {}) };
	});
}

/** The group title, or `undefined` when none was entered. */
export function readGroupTitle(context: IExecuteFunctions, itemIndex: number): string | undefined {
	const title = readString(context, 'groupTitle', itemIndex, 'Group Title').trim();
	return title === '' ? undefined : title;
}

/** The numeric ID of a split (a transaction journal). `undefined` when the value is empty. */
export function asSplitId(
	context: IExecuteFunctions,
	value: unknown,
	itemIndex: number,
): string | undefined {
	return asRecordId(context, value, itemIndex, 'Split');
}

export function splitIdProperty(
	show: ShowFor,
	description = 'The ID of one split of a transaction. Firefly III returns it as transaction_journal_id.',
): INodeProperties {
	return {
		displayName: 'Split ID',
		name: 'splitId',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'e.g. 42',
		description,
		displayOptions: { show },
	};
}

/** Reads the required Split ID parameter. */
export function readSplitId(context: IExecuteFunctions, itemIndex: number): string {
	const id = asSplitId(context, context.getNodeParameter('splitId', itemIndex, ''), itemIndex);
	if (id === undefined) throw fail(context, itemIndex, 'Split ID is required');
	return id;
}
