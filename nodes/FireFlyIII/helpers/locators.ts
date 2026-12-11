import type { IDisplayOptions, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { describe, isEmpty, isPlainObject, quoted } from './params';
import type { Label } from './params';

const NUMERIC_ID = /^\d+$/;

/** What the mode next to From List takes. */
export type EnterBy = 'id' | 'code' | 'nameOrId';

export interface LocatorSpec {
	displayName: string;
	/** Parameter name, for example `accountId`. */
	name: string;
	/** Name of the function in `methods.listSearch` that fills the list. */
	searchListMethod: string;
	description?: string;
	required?: boolean;
	displayOptions?: IDisplayOptions;
	/**
	 * `id` (the default) is a numeric Firefly III ID. `code` is a currency code.
	 * `nameOrId` is for tags, which Firefly III finds by either.
	 */
	enterBy?: EnterBy;
	/**
	 * Adds a By Name mode, for fields where Firefly III accepts a name in place
	 * of an ID. For an account or a category it creates the record when it does
	 * not exist; for a bill, a budget or a piggy bank an unknown name is an error.
	 */
	allowName?: boolean;
}

/**
 * A record picker: choose from a searchable list, or enter the ID. Every
 * parameter that names an existing Firefly III record is built with this.
 */
export function recordLocator(spec: LocatorSpec): INodeProperties {
	const isRequired = spec.required ?? true;
	const locator: INodeProperties = {
		displayName: spec.displayName,
		name: spec.name,
		type: 'resourceLocator',
		default: { mode: 'list', value: '' },
		required: isRequired,
		// Every mode there is. The ones this picker does not offer are removed below.
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: { searchListMethod: spec.searchListMethod, searchable: true },
			},
			{
				displayName: 'By ID',
				name: 'id',
				type: 'string',
				placeholder: 'e.g. 42',
				validation: [
					{
						type: 'regex',
						// n8n checks the pattern on an empty value too, and an optional
						// picker may be left empty.
						properties: {
							regex: isRequired ? '^[0-9]+$' : '^[0-9]*$',
							errorMessage: 'An ID is a whole number',
						},
					},
				],
			},
			{
				displayName: 'By Code',
				name: 'code',
				type: 'string',
				placeholder: 'e.g. EUR',
			},
			{
				displayName: 'By Name or ID',
				name: 'nameOrId',
				type: 'string',
				placeholder: 'e.g. groceries',
			},
			{
				displayName: 'By Name',
				name: 'name',
				type: 'string',
				placeholder: 'e.g. Groceries',
			},
		],
	};
	const offered = ['list', spec.enterBy ?? 'id', ...(spec.allowName === true ? ['name'] : [])];
	locator.modes = locator.modes?.filter((mode) => offered.includes(mode.name));

	if (spec.description !== undefined) locator.description = spec.description;
	if (spec.displayOptions !== undefined) locator.displayOptions = spec.displayOptions;
	return locator;
}

export interface LocatorValue {
	mode: string;
	value: string;
}

/** A record given by its ID, or by its name where Firefly III accepts one. */
export interface RecordReference {
	id?: string;
	name?: string;
}

function required(context: IExecuteFunctions, itemIndex: number, label: string) {
	return new NodeOperationError(context.getNode(), `${quoted(label)} is required`, {
		itemIndex,
		description: `Choose the ${label.toLowerCase()} from the list or enter it.`,
	});
}

/** `subject` is what must be an ID: the ID in a picker, or a parameter that takes the ID as text. */
function notAnId(context: IExecuteFunctions, itemIndex: number, subject: string, value: string) {
	return new NodeOperationError(
		context.getNode(),
		`${subject} must be a whole number, but got "${value}"`,
		{ itemIndex },
	);
}

/** A picker is named after its record, such as Account, so its error speaks of the ID in it. */
const idIn = (label: Label) => `The ID in ${quoted(label)}`;

/**
 * Reads what a picker holds: the mode the user chose and the value. A bare
 * string or number, as an expression or an AI agent may supply, is read as an
 * ID. `label` names the field in the error, for example "Account".
 *
 * Takes the value itself, so it also reads a picker inside a collection.
 */
export function asLocator(
	context: IExecuteFunctions,
	raw: unknown,
	itemIndex: number,
	label: Label,
): LocatorValue {
	const picked = isPlainObject(raw) && ('__rl' in raw || ('mode' in raw && 'value' in raw));
	const mode = picked && typeof raw.mode === 'string' ? raw.mode : 'id';
	const value: unknown = picked ? raw.value : raw;

	if (isEmpty(value)) return { mode, value: '' };
	if (typeof value === 'string') return { mode, value: value.trim() };
	if (typeof value === 'number' && Number.isFinite(value)) return { mode, value: String(value) };
	// An expression that yields a whole record instead of its ID, for example.
	throw new NodeOperationError(
		context.getNode(),
		`${quoted(label)} must be an ID or a name, but got ${describe(value)}`,
		{ itemIndex },
	);
}

/** Reads the picker in the parameter `name`. */
export function readLocator(
	context: IExecuteFunctions,
	name: string,
	itemIndex: number,
	label: string,
): LocatorValue {
	return asLocator(context, context.getNodeParameter(name, itemIndex, ''), itemIndex, label);
}

/** The numeric Firefly III ID a picker holds. `undefined` when it is empty. */
export function asRecordId(
	context: IExecuteFunctions,
	raw: unknown,
	itemIndex: number,
	label: Label,
): string | undefined {
	const { value } = asLocator(context, raw, itemIndex, label);
	if (value === '') return undefined;
	if (!NUMERIC_ID.test(value)) throw notAnId(context, itemIndex, idIn(label), value);
	return value;
}

/**
 * The numeric Firefly III ID in a parameter that takes it as text, where there
 * is no list to pick from. `label` is the whole name of the parameter, such as
 * "Split ID". `undefined` when it is empty.
 */
export function asEnteredId(
	context: IExecuteFunctions,
	raw: unknown,
	itemIndex: number,
	label: Label,
): string | undefined {
	const { value } = asLocator(context, raw, itemIndex, label);
	if (value === '') return undefined;
	if (!NUMERIC_ID.test(value)) throw notAnId(context, itemIndex, quoted(label), value);
	return value;
}

/** The numeric Firefly III ID of the required picker in the parameter `name`. */
export function readRecordId(
	context: IExecuteFunctions,
	name: string,
	itemIndex: number,
	label: string,
): string {
	const id = asRecordId(context, context.getNodeParameter(name, itemIndex, ''), itemIndex, label);
	if (id === undefined) throw required(context, itemIndex, label);
	return id;
}

/**
 * What a picker with a By Name mode holds: a name in that mode, an ID in the
 * others. `undefined` when it is empty.
 */
export function asRecordReference(
	context: IExecuteFunctions,
	raw: unknown,
	itemIndex: number,
	label: string,
): RecordReference | undefined {
	const { mode, value } = asLocator(context, raw, itemIndex, label);
	if (value === '') return undefined;
	if (mode === 'name') return { name: value };
	if (!NUMERIC_ID.test(value)) throw notAnId(context, itemIndex, idIn(label), value);
	return { id: value };
}

/**
 * What a picker holds when its value is text that is not checked here: a
 * currency code, or the name or ID of a tag. `undefined` when it is empty.
 */
export function asLocatorText(
	context: IExecuteFunctions,
	raw: unknown,
	itemIndex: number,
	label: Label,
): string | undefined {
	const { value } = asLocator(context, raw, itemIndex, label);
	return value === '' ? undefined : value;
}

/** The text of the required picker in the parameter `name`. */
export function readLocatorText(
	context: IExecuteFunctions,
	name: string,
	itemIndex: number,
	label: string,
): string {
	const raw: unknown = context.getNodeParameter(name, itemIndex, '');
	const text = asLocatorText(context, raw, itemIndex, label);
	if (text === undefined) throw required(context, itemIndex, label);
	return text;
}
