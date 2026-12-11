import type {
	IDataObject,
	IExecuteFunctions,
	INodeProperties,
	INodePropertyOptions,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { asLocatorText, asRecordReference } from './locators';
import {
	asAmount,
	asBoolean,
	asDate,
	asDateTime,
	asOption,
	describe,
	isEmpty,
	quoted,
} from './params';
import { toList } from './values';

/**
 * How a form value becomes a value in the request body.
 *
 * - `text`: sent as typed
 * - `amount`: a decimal number, sent as a string
 * - `date`: `YYYY-MM-DD`; `dateTime`: ISO 8601 with offset
 * - `integer`, `number`, `boolean`
 * - `list`: an array of strings, from a comma-separated string or an array
 * - `option`: one of the values the parameter offers
 * - `record`: a picker; sends the ID under `api`, or the name under `apiName`
 * - `code`: a picker whose value is text, such as a currency code
 */
export type FieldKind =
	| 'text'
	| 'amount'
	| 'date'
	| 'dateTime'
	| 'integer'
	| 'number'
	| 'boolean'
	| 'list'
	| 'option'
	| 'record'
	| 'code';

/**
 * One field of a record: the parameter the user sees and the key it is sent
 * under. Declaring both in one place keeps the form and the request from
 * drifting apart.
 */
export interface Field {
	property: INodeProperties;
	kind: FieldKind;
	/** Key in the request body. For a `record`, the key that takes the ID. */
	api: string;
	/** For a `record` with a By Name mode: the key that takes the name. */
	apiName?: string;
	/**
	 * What an update sends when the user added the field and left it empty.
	 * Left out: `null`, or `[]` for a list, which is how Firefly III clears most
	 * fields. `false`: the server cannot clear this field (it answers 422, or
	 * keeps the old value without saying so), so the node refuses. A string:
	 * the value that clears it, where `null` does not.
	 */
	clear?: false | string;
	/**
	 * The key the clearing value is sent under, where that is not `api`: a
	 * piggy bank leaves its object group through the key that takes the title.
	 */
	clearKey?: string;
}

export interface BodyOptions {
	/**
	 * What a field means when the user added it and left it empty. On an update
	 * that is a request to clear it: see `Field.clear`. On a create it is left
	 * out.
	 */
	clearEmpty: boolean;
}

/** The parameters of the fields, in alphabetical order, as a collection lists them. */
export function fieldProperties(fields: Field[]): INodeProperties[] {
	return fields
		.map((field) => field.property)
		.sort((a, b) => a.displayName.localeCompare(b.displayName));
}

function fail(
	context: IExecuteFunctions,
	itemIndex: number,
	message: string,
	description?: string,
): NodeOperationError {
	return new NodeOperationError(context.getNode(), message, { itemIndex, description });
}

function asText(
	context: IExecuteFunctions,
	value: unknown,
	itemIndex: number,
	label: string,
): string | undefined {
	if (isEmpty(value)) return undefined;
	if (typeof value === 'string') return value;
	if (typeof value === 'boolean') return String(value);
	if (typeof value === 'number' && Number.isFinite(value)) return String(value);
	throw fail(context, itemIndex, `${quoted(label)} must be text, but got ${describe(value)}`);
}

function asNumber(
	context: IExecuteFunctions,
	value: unknown,
	itemIndex: number,
	label: string,
	whole: boolean,
): number | undefined {
	if (isEmpty(value)) return undefined;
	const number = typeof value === 'string' ? Number(value.trim()) : value;
	if (
		typeof number === 'number' &&
		Number.isFinite(number) &&
		(!whole || Number.isInteger(number))
	) {
		return number;
	}
	const kind = whole ? 'a whole number' : 'a number';
	throw fail(context, itemIndex, `${quoted(label)} must be ${kind}, but got ${describe(value)}`);
}

const isListEntry = (entry: unknown) =>
	typeof entry === 'string' || (typeof entry === 'number' && Number.isFinite(entry));

/**
 * A list of text values. A value that is not one is an error, not an empty
 * list: on an update an empty list removes what the record has.
 */
function asList(
	context: IExecuteFunctions,
	value: unknown,
	itemIndex: number,
	label: string,
): string[] {
	if (isEmpty(value)) return [];
	const entries: unknown[] = Array.isArray(value) ? value : [value];
	const unreadable = entries.findIndex((entry) => !isListEntry(entry));
	if (unreadable !== -1) {
		const where = Array.isArray(value) ? ' in the list' : '';
		throw fail(
			context,
			itemIndex,
			`${quoted(label)} must be comma-separated text or a list of text values, but got ${describe(entries[unreadable])}${where}`,
		);
	}
	return toList(value);
}

/** The values an options parameter offers. */
function optionValues(field: Field): string[] {
	return ((field.property.options ?? []) as INodePropertyOptions[]).map((option) =>
		String(option.value),
	);
}

/** The part of the request body one field contributes. `undefined` when the value is empty. */
function convert(
	context: IExecuteFunctions,
	field: Field,
	value: unknown,
	itemIndex: number,
): IDataObject | undefined {
	const label = field.property.displayName;
	const single = (converted: IDataObject[string] | undefined) =>
		converted === undefined ? undefined : { [field.api]: converted };

	switch (field.kind) {
		case 'text':
			return single(asText(context, value, itemIndex, label));
		case 'amount':
			return single(asAmount(context, value, itemIndex, label));
		case 'date':
			return single(asDate(context, value, itemIndex, label));
		case 'dateTime':
			return single(asDateTime(context, value, itemIndex, label));
		case 'integer':
			return single(asNumber(context, value, itemIndex, label, true));
		case 'number':
			return single(asNumber(context, value, itemIndex, label, false));
		case 'boolean':
			return single(asBoolean(context, value, itemIndex, label));
		case 'option':
			return single(asOption(context, value, itemIndex, label, optionValues(field)));
		case 'code':
			return single(asLocatorText(context, value, itemIndex, label));
		case 'list': {
			const list = asList(context, value, itemIndex, label);
			return list.length === 0 ? undefined : { [field.api]: list };
		}
		case 'record': {
			const reference = asRecordReference(context, value, itemIndex, label);
			if (reference === undefined) return undefined;
			if (reference.id !== undefined) return { [field.api]: reference.id };
			if (field.apiName !== undefined) return { [field.apiName]: reference.name };
			throw fail(
				context,
				itemIndex,
				`${quoted(label)} must be given by ID, but got "${reference.name}"`,
			);
		}
	}
}

/**
 * Kinds that have no empty state to send: a switch is on or off, an option is
 * one of its values, and a number field always holds a number in the editor.
 * Left empty by an expression, such a field is not sent.
 */
const NEVER_CLEARED: FieldKind[] = ['boolean', 'option', 'integer', 'number'];

/** What an update sends for a field that was added and left empty. `undefined`: nothing. */
function emptied(
	context: IExecuteFunctions,
	field: Field,
	itemIndex: number,
): IDataObject[string] | undefined {
	if (NEVER_CLEARED.includes(field.kind)) return undefined;
	if (field.clear === false) {
		throw fail(
			context,
			itemIndex,
			`${quoted(field.property.displayName)} cannot be empty`,
			'Firefly III cannot clear this field. Give it a value, or remove it from the fields to leave it as it is.',
		);
	}
	if (field.clear !== undefined) return field.clear;
	return field.kind === 'list' ? [] : null;
}

/**
 * Builds the request body from the values the user entered. Only keys that
 * are present in `values` are looked at, so a field the user did not add to a
 * collection is never sent.
 */
export function fieldsToBody(
	context: IExecuteFunctions,
	values: IDataObject,
	fields: Field[],
	itemIndex: number,
	options: BodyOptions,
): IDataObject {
	const body: IDataObject = {};
	for (const field of fields) {
		const name = field.property.name;
		if (!Object.prototype.hasOwnProperty.call(values, name)) continue;

		const converted = convert(context, field, values[name], itemIndex);
		if (converted !== undefined) {
			Object.assign(body, converted);
		} else if (options.clearEmpty) {
			const value = emptied(context, field, itemIndex);
			if (value !== undefined) body[field.clearKey ?? field.api] = value;
		}
	}
	return body;
}

/**
 * Reads fields that are parameters of their own, not members of a collection,
 * into the shape `fieldsToBody` takes.
 */
export function readFieldValues(
	context: IExecuteFunctions,
	fields: Field[],
	itemIndex: number,
): IDataObject {
	const values: IDataObject = {};
	for (const field of fields) {
		const name = field.property.name;
		values[name] = context.getNodeParameter(name, itemIndex, '') as IDataObject[string];
	}
	return values;
}

/** Throws when a required field produced nothing to send. */
export function requireFields(
	context: IExecuteFunctions,
	body: IDataObject,
	fields: Field[],
	itemIndex: number,
	where = '',
): void {
	for (const field of fields) {
		const sent = body[field.api] ?? (field.apiName ? body[field.apiName] : undefined);
		if (sent === undefined || sent === null) {
			throw fail(context, itemIndex, `${quoted(field.property.displayName)} is required${where}`);
		}
	}
}
