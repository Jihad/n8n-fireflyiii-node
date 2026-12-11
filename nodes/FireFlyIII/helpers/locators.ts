import type { IDisplayOptions, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { describe, isEmpty, isPlainObject } from './params';

const NUMERIC_ID = /^\d+$/;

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
	 * Adds a By Name mode. Only for fields where Firefly III accepts a name in
	 * place of an ID and creates the record when it does not exist.
	 */
	allowName?: boolean;
}

/**
 * A record picker: choose from a searchable list, or give the ID. Every
 * parameter that names an existing Firefly III record is built with this.
 */
export function recordLocator(spec: LocatorSpec): INodeProperties {
	const locator: INodeProperties = {
		displayName: spec.displayName,
		name: spec.name,
		type: 'resourceLocator',
		default: { mode: 'list', value: '' },
		required: spec.required ?? true,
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
						properties: { regex: '^[0-9]+$', errorMessage: 'An ID is a whole number' },
					},
				],
			},
			{
				displayName: 'By Name',
				name: 'name',
				type: 'string',
				placeholder: 'e.g. Groceries',
			},
		],
	};
	if (spec.allowName !== true) {
		locator.modes = locator.modes?.filter((mode) => mode.name !== 'name');
	}
	if (spec.description !== undefined) locator.description = spec.description;
	if (spec.displayOptions !== undefined) locator.displayOptions = spec.displayOptions;
	return locator;
}

export interface LocatorValue {
	mode: string;
	value: string;
}

/**
 * Reads a picker with the mode the user chose. A bare string or number, as an
 * expression or an AI agent may supply, is read as an ID. `label` names the
 * field in the error, for example "Account".
 */
export function readLocator(
	context: IExecuteFunctions,
	name: string,
	itemIndex: number,
	label: string,
): LocatorValue {
	const raw: unknown = context.getNodeParameter(name, itemIndex, '');
	const picked = isPlainObject(raw) && ('__rl' in raw || ('mode' in raw && 'value' in raw));
	const mode = picked && typeof raw.mode === 'string' ? raw.mode : 'id';
	const value: unknown = picked ? raw.value : raw;

	if (isEmpty(value)) return { mode, value: '' };
	if (typeof value === 'string') return { mode, value: value.trim() };
	if (typeof value === 'number' && Number.isFinite(value)) return { mode, value: String(value) };
	// An expression that yields a whole record instead of its ID, for example.
	throw new NodeOperationError(
		context.getNode(),
		`${label} must be an ID or a name, but got ${describe(value)}`,
		{ itemIndex },
	);
}

/**
 * Reads a picker that must yield a numeric Firefly III ID. `label` names the
 * field in the error, for example "Account".
 */
export function readRecordId(
	context: IExecuteFunctions,
	name: string,
	itemIndex: number,
	label: string,
): string {
	const { value } = readLocator(context, name, itemIndex, label);
	if (value === '') {
		throw new NodeOperationError(context.getNode(), `${label} is required`, {
			itemIndex,
			description: `Choose the ${label.toLowerCase()} from the list or enter its ID.`,
		});
	}
	if (!NUMERIC_ID.test(value)) {
		throw new NodeOperationError(
			context.getNode(),
			`${label} ID must be a whole number, but got "${value}"`,
			{ itemIndex },
		);
	}
	return value;
}
