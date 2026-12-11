import type { Field } from '../../helpers/fields';
import { recordLocator } from '../../helpers/locators';

/**
 * The fields of a rule, each declared once: the parameter the user sees and
 * the key Firefly III takes. Create and update are built from these lists.
 * What an update can clear was checked on Firefly III 6.4.0 and 6.7.17.
 * The triggers and the actions of a rule are lists: see `parts.ts`.
 */

export const titleField: Field = {
	property: {
		displayName: 'Title',
		name: 'title',
		type: 'string',
		default: '',
		placeholder: 'e.g. Groceries at the market',
	},
	kind: 'text',
	api: 'title',
	// Firefly III answers 422 to an empty title and to null.
	clear: false,
};

export const ruleGroupField: Field = {
	property: recordLocator({
		displayName: 'Rule Group',
		name: 'ruleGroup',
		searchListMethod: 'searchRuleGroups',
		required: false,
		description:
			'The group the rule is in. Firefly III runs the groups one after the other, and the rules of a group in their order.',
	}),
	kind: 'record',
	// `rule_group_title` works only for a group that exists: an unknown title
	// gives HTTP 500 on create and is ignored on update. So there is no By Name.
	api: 'rule_group_id',
	clear: false,
};

// The specification lists two values. The server takes all three on create.
export const firesOnField: Field = {
	property: {
		displayName: 'Fires On',
		name: 'firesOn',
		type: 'options',
		options: [
			{
				name: 'Manual Activation',
				value: 'manual-activation',
				description: 'Never by itself: the rule runs only when it is triggered',
			},
			{
				name: 'New Transaction',
				value: 'store-journal',
				description: 'When a transaction is created',
			},
			{
				name: 'Updated Transaction',
				value: 'update-journal',
				description: 'When a transaction is changed',
			},
		],
		default: 'store-journal',
		description: 'When Firefly III runs the rule by itself',
	},
	kind: 'option',
	api: 'trigger',
};

/** Create: what goes in Additional Fields. Update takes every one of them too. */
export const ADDITIONAL_FIELDS: Field[] = [
	{
		property: {
			displayName: 'Active',
			name: 'active',
			type: 'boolean',
			default: true,
			description: 'Whether the rule is in use',
		},
		kind: 'boolean',
		api: 'active',
	},
	{
		property: {
			displayName: 'Description',
			name: 'description',
			type: 'string',
			typeOptions: { rows: 4 },
			default: '',
		},
		kind: 'text',
		api: 'description',
	},
	{
		property: {
			displayName: 'Order',
			name: 'order',
			type: 'number',
			typeOptions: { minValue: 1, numberPrecision: 0 },
			default: 1,
			description:
				'The position of the rule in its group, starting at 1. Without one, a new rule comes last.',
		},
		kind: 'integer',
		api: 'order',
	},
	{
		property: {
			displayName: 'Stop Processing',
			name: 'stopProcessing',
			type: 'boolean',
			default: false,
			description:
				'Whether Firefly III skips the rules that follow in the group once this rule has changed a transaction',
		},
		kind: 'boolean',
		api: 'stop_processing',
	},
	{
		property: {
			displayName: 'Strict',
			name: 'strict',
			type: 'boolean',
			default: true,
			description:
				'Whether a transaction must match every trigger. When off, one trigger is enough. The node creates a rule strict unless you turn this off, as the Firefly III interface does; the API on its own would not.',
		},
		kind: 'boolean',
		api: 'strict',
	},
];

// On update, 6.4.0 answers 422 to every value but `store-journal`, also to the
// value the rule already has. 6.7.17 takes all three.
const firesOnUpdateField: Field = {
	...firesOnField,
	property: {
		...firesOnField.property,
		description:
			'When Firefly III runs the rule by itself. Firefly III 6.4.0 can only change it to New Transaction.',
	},
};

// What happens on Create does not belong in the form of Update.
const UPDATE_DESCRIPTIONS: Record<string, string> = {
	order: 'The position of the rule in its group, starting at 1',
	strict: 'Whether a transaction must match every trigger. When off, one trigger is enough.',
};
const forUpdate = (field: Field): Field => {
	const description = UPDATE_DESCRIPTIONS[field.api];
	return description === undefined
		? field
		: { ...field, property: { ...field.property, description } };
};

/** Update: every field the endpoint takes, besides the triggers and the actions. */
export const UPDATE_FIELDS: Field[] = [
	titleField,
	ruleGroupField,
	firesOnUpdateField,
	...ADDITIONAL_FIELDS.map(forUpdate),
];
