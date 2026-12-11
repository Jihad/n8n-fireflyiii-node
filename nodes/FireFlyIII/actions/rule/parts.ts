import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import type { ShowFor } from '../../helpers/descriptions';
import {
	asBoolean,
	asDate,
	describe,
	isEmpty,
	isPlainObject,
	readJsonList,
	readOption,
} from '../../helpers/params';
import { ACTION_TYPES, TRIGGERS_WITHOUT_VALUE, TRIGGER_TYPES } from './keywords';

/**
 * The triggers and the actions of a rule, shared by Create and Update. They
 * are entered as two lists of fields, or as two JSON lists in the shape Get
 * returns them, so that the triggers of one rule can be given to another.
 */

const INPUT_MODES = ['fields', 'json'] as const;

type Part = 'trigger' | 'action';

/** How each list is described: Create needs both, Update replaces what it is given. */
export interface PartsWording {
	triggers: string;
	actions: string;
}

const stopProcessing = (description: string): INodeProperties => ({
	displayName: 'Stop Processing',
	name: 'stopProcessing',
	type: 'boolean',
	default: false,
	description,
});

const triggerOptions: INodeProperties[] = [
	{
		displayName: 'Active',
		name: 'active',
		type: 'boolean',
		default: true,
		description: 'Whether the trigger is used',
	},
	{
		displayName: 'Negate',
		name: 'prohibited',
		type: 'boolean',
		default: false,
		description: 'Whether the trigger matches the transactions that do not meet it',
	},
	stopProcessing('Whether Firefly III skips the triggers that follow once this one matches'),
];

const actionOptions: INodeProperties[] = [
	{
		displayName: 'Active',
		name: 'active',
		type: 'boolean',
		default: true,
		description: 'Whether the action is carried out',
	},
	stopProcessing('Whether Firefly III skips the actions that follow once this one is done'),
];

/** The selector, the two lists of fields and the two JSON lists. */
export function partsProperties(show: ShowFor, wording: PartsWording): INodeProperties[] {
	const asFields = { show: { ...show, ruleInputMode: ['fields'] } };
	const asJson = { show: { ...show, ruleInputMode: ['json'] } };
	// Put together here: the lint rules cannot read a description that is a template.
	const triggersJson = `${wording.triggers} Each entry takes "type", "value", "prohibited", "active" and "stop_processing".`;
	const actionsJson = `${wording.actions} Each entry takes "type", "value", "active" and "stop_processing".`;
	return [
		{
			displayName: 'Define Triggers and Actions',
			name: 'ruleInputMode',
			type: 'options',
			noDataExpression: true,
			default: 'fields',
			displayOptions: { show },
			options: [
				{ name: 'Using Fields Below', value: 'fields' },
				{
					name: 'Using JSON',
					value: 'json',
					description:
						'Two JSON lists in the field names of the Firefly III API, as Get returns them. Use it when the number of triggers or actions comes from an expression.',
				},
			],
		},
		{
			displayName: 'Triggers',
			name: 'triggers',
			type: 'fixedCollection',
			typeOptions: { multipleValues: true, sortable: true },
			placeholder: 'Add trigger',
			default: {},
			description: wording.triggers,
			displayOptions: asFields,
			options: [
				{
					displayName: 'Trigger',
					name: 'trigger',
					values: [
						{
							displayName: 'Type',
							name: 'type',
							type: 'options',
							options: TRIGGER_TYPES,
							default: 'description_contains',
							description: 'What the rule looks for in a transaction',
						},
						{
							displayName: 'Value',
							name: 'value',
							type: 'string',
							default: '',
							placeholder: 'e.g. market',
							description: 'What to compare with. Not used by a type that takes no value.',
							// Shown again when the type is an expression, which n8n cannot compare.
							displayOptions: { hide: { type: [...TRIGGERS_WITHOUT_VALUE] } },
						},
						{
							displayName: 'Options',
							name: 'options',
							type: 'collection',
							placeholder: 'Add option',
							default: {},
							options: triggerOptions,
						},
					],
				},
			],
		},
		{
			displayName: 'Actions',
			name: 'actions',
			type: 'fixedCollection',
			typeOptions: { multipleValues: true, sortable: true },
			placeholder: 'Add action',
			default: {},
			description: wording.actions,
			displayOptions: asFields,
			options: [
				{
					displayName: 'Action',
					name: 'action',
					values: [
						{
							displayName: 'Type',
							name: 'type',
							type: 'options',
							options: ACTION_TYPES,
							default: 'set_category',
							description: 'What the rule does to a transaction that matches',
						},
						{
							displayName: 'Value',
							name: 'value',
							type: 'string',
							default: '',
							placeholder: 'e.g. Groceries',
							description:
								'What to set, add or remove: the name of the category, the tag, the account and so on. Leave it empty for a type that takes no value.',
						},
						{
							displayName: 'Options',
							name: 'options',
							type: 'collection',
							placeholder: 'Add option',
							default: {},
							options: actionOptions,
						},
					],
				},
			],
		},
		{
			displayName: 'Triggers (JSON)',
			name: 'triggersJson',
			type: 'json',
			default: '[]',
			placeholder: 'e.g. [{ "type": "description_contains", "value": "market" }]',
			description: triggersJson,
			displayOptions: asJson,
		},
		{
			displayName: 'Actions (JSON)',
			name: 'actionsJson',
			type: 'json',
			default: '[]',
			placeholder: 'e.g. [{ "type": "set_category", "value": "Groceries" }]',
			description: actionsJson,
			displayOptions: asJson,
		},
	];
}

function fail(
	context: IExecuteFunctions,
	itemIndex: number,
	message: string,
	description?: string,
): NodeOperationError {
	return new NodeOperationError(context.getNode(), message, { itemIndex, description });
}

const NAMES: Record<Part, string> = { trigger: 'Trigger', action: 'Action' };
const EXAMPLES: Record<Part, string> = {
	trigger: 'description_contains',
	action: 'set_category',
};

/** What Get returns with an entry and the server works out by itself. */
const READ_ONLY = ['id', 'created_at', 'updated_at', 'order'];
const SWITCHES: Record<Part, string[]> = {
	trigger: ['prohibited', 'active', 'stop_processing'],
	action: ['active', 'stop_processing'],
};

/**
 * The keyword of a trigger or an action. Any keyword is passed on, not only the
 * ones the list offers: the server knows other names for many triggers, and a
 * newer version may know more. It answers 422 to one it does not know.
 */
function asKeyword(
	context: IExecuteFunctions,
	value: unknown,
	itemIndex: number,
	part: Part,
	label: string,
): string {
	const keyword = typeof value === 'string' ? value.trim() : '';
	if (/^[a-z0-9_]+$/.test(keyword)) return keyword;
	if (isEmpty(value)) {
		throw fail(context, itemIndex, `${label} needs a type, such as ${EXAMPLES[part]}`);
	}
	throw fail(
		context,
		itemIndex,
		`The type of ${label} must be a keyword such as ${EXAMPLES[part]}, but got ${describe(value)}`,
	);
}

/** The triggers and the action that take a day: `date_on`, `created_at_before`, `set_transaction_date`. */
const TAKES_A_DAY =
	/^(?:(?:[a-z]+_)?date|created_at|updated_at)_(?:on|before|after)$|^set_transaction_date$/;

/**
 * The value of an entry as text, or `undefined` when none was given.
 *
 * For a day, `{{ $today }}` arrives as a Luxon `DateTime` in the JSON of an
 * expression and as a date with a time in a form row. Both become the day in
 * the workflow's timezone. Other text, such as a relative date Firefly III
 * understands, is passed on as it is.
 */
function asValue(
	context: IExecuteFunctions,
	value: unknown,
	itemIndex: number,
	label: string,
	type: string,
): string | undefined {
	if (isEmpty(value)) return undefined;
	if (typeof value === 'boolean') return String(value);
	if (typeof value === 'number' && Number.isFinite(value)) return String(value);
	if (TAKES_A_DAY.test(type)) return asDate(context, value, itemIndex, `The value of ${label}`);
	if (typeof value === 'string') return value;
	throw fail(context, itemIndex, `The value of ${label} must be text, but got ${describe(value)}`);
}

/**
 * One trigger or action as Firefly III takes it, from an entry in the API's
 * field names. The `value` key is always sent: without it the server answers
 * HTTP 500, on create for an action and on update for a trigger too.
 */
function toEntry(
	context: IExecuteFunctions,
	raw: IDataObject,
	itemIndex: number,
	part: Part,
	position: number,
): IDataObject {
	const label = `${NAMES[part]} ${position}`;
	const known = ['type', 'value', ...SWITCHES[part], ...READ_ONLY];
	const unknown = Object.keys(raw).find((key) => !known.includes(key));
	if (unknown !== undefined) {
		throw fail(
			context,
			itemIndex,
			`${label} has the key "${unknown}", which Firefly III does not take`,
			`${NAMES[part]}s take "type", "value", ${SWITCHES[part].map((key) => `"${key}"`).join(', ')}.`,
		);
	}

	const type = asKeyword(context, raw.type, itemIndex, part, label);
	const value = asValue(context, raw.value, itemIndex, label, type);
	const entry: IDataObject = { type };
	if (part === 'action') {
		// null is taken by the actions that need no value. For the others the
		// server answers 422 and says that the value is required.
		entry.value = value ?? null;
	} else {
		// A trigger without a value is stored with "true", and takes nothing else.
		// An empty value for another trigger is refused by the server with a 422.
		entry.value = TRIGGERS_WITHOUT_VALUE.has(type) ? 'true' : (value ?? '');
	}
	for (const key of SWITCHES[part]) {
		const flag = asBoolean(context, raw[key], itemIndex, `"${key}" of ${label}`);
		if (flag !== undefined) entry[key] = flag;
	}
	// Said every time: on update, 6.4.0 stores an action without this key inactive.
	entry.active ??= true;
	return entry;
}

/** The entries of the list of fields `name`, in the field names of the API. */
function readFormEntries(
	context: IExecuteFunctions,
	itemIndex: number,
	name: string,
	part: Part,
): IDataObject[] {
	const raw: unknown = context.getNodeParameter(name, itemIndex, {});
	const entries: unknown = isPlainObject(raw) ? raw[part] : undefined;
	if (entries === undefined || entries === null) return [];
	const list: unknown[] = Array.isArray(entries) ? entries : [entries];
	if (!list.every(isPlainObject)) {
		throw fail(
			context,
			itemIndex,
			`${NAMES[part]}s must be a list of ${part}s, but got ${describe(entries)}`,
		);
	}
	return list.map((entry) => {
		const options = isPlainObject(entry.options) ? entry.options : {};
		const converted: IDataObject = { type: entry.type, value: entry.value };
		if ('active' in options) converted.active = options.active;
		if ('prohibited' in options) converted.prohibited = options.prohibited;
		if ('stopProcessing' in options) converted.stop_processing = options.stopProcessing;
		return converted;
	});
}

export interface RuleParts {
	triggers: IDataObject[];
	actions: IDataObject[];
}

/** The triggers and the actions that were entered. A list that was left empty is empty. */
export function readParts(context: IExecuteFunctions, itemIndex: number): RuleParts {
	const mode = readOption(
		context,
		'ruleInputMode',
		itemIndex,
		'Define Triggers and Actions',
		INPUT_MODES,
		'fields',
	);
	const read = (part: Part, formName: string, jsonName: string, jsonLabel: string) => {
		const entries =
			mode === 'json'
				? readJsonList(
						context,
						jsonName,
						itemIndex,
						jsonLabel,
						`[{ "type": "${EXAMPLES[part]}", "value": "…" }]`,
					)
				: readFormEntries(context, itemIndex, formName, part);
		return entries.map((entry, index) => toEntry(context, entry, itemIndex, part, index + 1));
	};
	return {
		triggers: read('trigger', 'triggers', 'triggersJson', 'Triggers (JSON)'),
		actions: read('action', 'actions', 'actionsJson', 'Actions (JSON)'),
	};
}
