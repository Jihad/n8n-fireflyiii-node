import type { Field } from '../../helpers/fields';
import { recordLocator } from '../../helpers/locators';

/**
 * The fields of a bill, each declared once: the parameter the user sees and
 * the key Firefly III takes. Create and update are built from these lists.
 * What an update can clear was checked on Firefly III 6.4.0 and 6.7.17.
 */

export const nameField: Field = {
	property: {
		displayName: 'Name',
		name: 'name',
		type: 'string',
		default: '',
		placeholder: 'e.g. Rent',
	},
	kind: 'text',
	api: 'name',
	clear: false,
};

export const amountMinField: Field = {
	property: {
		displayName: 'Minimum Amount',
		name: 'amountMin',
		type: 'string',
		default: '',
		placeholder: 'e.g. 9.99',
		description: 'The least a payment of this bill comes to. Must be more than zero.',
	},
	kind: 'amount',
	api: 'amount_min',
	// Firefly III keeps the old amount when it gets an empty one.
	clear: false,
};

export const amountMaxField: Field = {
	property: {
		displayName: 'Maximum Amount',
		name: 'amountMax',
		type: 'string',
		default: '',
		placeholder: 'e.g. 12.50',
		description: "The most a payment of this bill comes to. Not less than 'Minimum Amount'.",
	},
	kind: 'amount',
	api: 'amount_max',
	clear: false,
};

export const dateField: Field = {
	property: {
		displayName: 'Date',
		name: 'date',
		type: 'dateTime',
		default: '',
		description:
			'A day on which the bill is due. Firefly III works out the other payment dates from it.',
	},
	kind: 'date',
	api: 'date',
	clear: false,
};

// The specification leaves out `half-year`, which the server takes on create
// and on update. It rejects `daily`, and `half_year` as budgets spell it.
export const repeatFreqField: Field = {
	property: {
		displayName: 'Repeats',
		name: 'repeatFreq',
		type: 'options',
		options: [
			{ name: 'Half-Yearly', value: 'half-year' },
			{ name: 'Monthly', value: 'monthly' },
			{ name: 'Quarterly', value: 'quarterly' },
			{ name: 'Weekly', value: 'weekly' },
			{ name: 'Yearly', value: 'yearly' },
		],
		default: 'monthly',
		description: 'How often the bill is due',
	},
	kind: 'option',
	api: 'repeat_freq',
};

/** Create: what goes in Additional Fields. Update takes every one of them too. */
export const ADDITIONAL_FIELDS: Field[] = [
	{
		property: {
			displayName: 'Active',
			name: 'active',
			type: 'boolean',
			default: true,
			description:
				'Whether the bill is in use. The node creates a bill active unless you turn this off; Firefly III on its own would create it inactive.',
		},
		kind: 'boolean',
		api: 'active',
	},
	{
		property: recordLocator({
			displayName: 'Currency',
			name: 'currency',
			searchListMethod: 'searchCurrencies',
			enterBy: 'code',
			required: false,
			description:
				'The currency of the amounts. Without one, a new bill is in your primary currency.',
		}),
		kind: 'code',
		api: 'currency_code',
		clear: false,
	},
	{
		property: {
			displayName: 'End Date',
			name: 'endDate',
			type: 'dateTime',
			default: '',
			description:
				"The day after which the bill is no longer due. Must be after 'Date'. Firefly III can change it later, but cannot remove it.",
		},
		kind: 'date',
		api: 'end_date',
		// The server answers 422 to an empty end date, and has no other way to remove one.
		clear: false,
	},
	{
		property: {
			displayName: 'Extension Date',
			name: 'extensionDate',
			type: 'dateTime',
			default: '',
			description:
				"The day by which the bill must be extended or cancelled. Must be after 'Date'. Firefly III can change it later, but cannot remove it.",
		},
		kind: 'date',
		api: 'extension_date',
		clear: false,
	},
	{
		property: {
			displayName: 'Notes',
			name: 'notes',
			type: 'string',
			typeOptions: { rows: 4 },
			default: '',
			description:
				'On an update, leave it empty to remove the notes. Older versions of Firefly III, such as 6.4.0, refuse to remove them.',
		},
		kind: 'text',
		api: 'notes',
	},
	{
		property: recordLocator({
			displayName: 'Object Group',
			name: 'objectGroup',
			searchListMethod: 'searchObjectGroups',
			allowName: true,
			required: false,
			description:
				'The group the bill is listed under. A name that no group has yet creates the group. On an update, leave it empty to take the bill out of its group.',
		}),
		kind: 'record',
		api: 'object_group_id',
		apiName: 'object_group_title',
	},
	{
		property: {
			displayName: 'Skip',
			name: 'skip',
			type: 'number',
			typeOptions: { minValue: 0 },
			default: 0,
			description:
				'How many periods to leave out between two payments. With 1, a monthly bill is due every other month.',
		},
		kind: 'integer',
		api: 'skip',
	},
];

/** The fields that are parameters of their own on create, all of them required. */
export const REQUIRED_FIELDS: Field[] = [
	nameField,
	amountMinField,
	amountMaxField,
	dateField,
	repeatFreqField,
];

/** Update: every field the endpoint takes. The server ignores an order on create. */
export const UPDATE_FIELDS: Field[] = [
	...REQUIRED_FIELDS,
	...ADDITIONAL_FIELDS,
	{
		property: {
			displayName: 'Order',
			name: 'order',
			type: 'number',
			typeOptions: { minValue: 1 },
			default: 1,
			description: 'The position of the bill in lists',
		},
		kind: 'integer',
		api: 'order',
	},
];
