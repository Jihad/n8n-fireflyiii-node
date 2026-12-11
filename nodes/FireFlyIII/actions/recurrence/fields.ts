import type { INodePropertyOptions } from 'n8n-workflow';

import type { Field } from '../../helpers/fields';
import { recordLocator } from '../../helpers/locators';

/**
 * The fields of a recurrence and of the transactions it creates, each declared
 * once: the parameter the user sees and the key Firefly III takes. What an
 * update can clear was checked on Firefly III 6.4.0 and 6.7.17.
 */

/** What a recurrence creates. Firefly III takes no other transaction type here. */
export const RECURRENCE_TYPE_OPTIONS: INodePropertyOptions[] = [
	{
		name: 'Deposit',
		value: 'deposit',
		description: 'Money arrives in one of your accounts from a revenue account',
	},
	{
		name: 'Transfer',
		value: 'transfer',
		description: 'Money moves between two of your asset accounts',
	},
	{
		name: 'Withdrawal',
		value: 'withdrawal',
		description: 'Money leaves one of your accounts to an expense account',
	},
];

export const titleField: Field = {
	property: {
		displayName: 'Title',
		name: 'title',
		type: 'string',
		default: '',
		placeholder: 'e.g. Rent',
	},
	kind: 'text',
	api: 'title',
	clear: false,
};

export const firstDateField: Field = {
	property: {
		displayName: 'First Date',
		name: 'firstDate',
		type: 'dateTime',
		default: '',
		description:
			'The first day the recurrence can create a transaction. Its repetitions count from here.',
	},
	kind: 'date',
	api: 'first_date',
	clear: false,
};

export const nrOfRepetitionsField: Field = {
	property: {
		displayName: 'Number of Repetitions',
		name: 'nrOfRepetitions',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 1,
		description:
			"How many transactions the recurrence creates before it stops. Cannot be set together with 'Repeat Until'; setting it removes 'Repeat Until'.",
	},
	kind: 'integer',
	api: 'nr_of_repetitions',
};

export const repeatUntilField: Field = {
	property: {
		displayName: 'Repeat Until',
		name: 'repeatUntil',
		type: 'dateTime',
		default: '',
		description:
			"The last day the recurrence can create a transaction. Cannot be set together with 'Number of Repetitions'; setting it removes 'Number of Repetitions'. On an update, leave it empty to make the recurrence repeat without end.",
	},
	kind: 'date',
	api: 'repeat_until',
};

/** The fields of the recurrence itself that are optional on create and changeable on update. */
export const OWN_FIELDS: Field[] = [
	{
		property: {
			displayName: 'Active',
			name: 'active',
			type: 'boolean',
			default: true,
			description: 'Whether the recurrence creates transactions',
		},
		kind: 'boolean',
		api: 'active',
	},
	{
		property: {
			displayName: 'Apply Rules',
			name: 'applyRules',
			type: 'boolean',
			default: true,
			description: 'Whether Firefly III runs your rules on the transactions the recurrence creates',
		},
		kind: 'boolean',
		api: 'apply_rules',
	},
	{
		property: {
			displayName: 'Description',
			name: 'description',
			type: 'string',
			default: '',
			description:
				'A description of the recurrence itself, not of the transactions it creates. Firefly III can change it, but cannot remove it.',
		},
		kind: 'text',
		api: 'description',
		// The server answers 422 to an empty description.
		clear: false,
	},
	{
		property: {
			displayName: 'Notes',
			name: 'notes',
			type: 'string',
			typeOptions: { rows: 4 },
			default: '',
			description: 'On an update, leave it empty to remove the notes',
		},
		kind: 'text',
		api: 'notes',
	},
	nrOfRepetitionsField,
	repeatUntilField,
];

/** Update Fields: every field of the recurrence itself. Firefly III ignores a new type. */
export const UPDATE_FIELDS: Field[] = [titleField, firstDateField, ...OWN_FIELDS];

export const amountField: Field = {
	property: {
		displayName: 'Amount',
		name: 'amount',
		type: 'string',
		default: '',
		placeholder: 'e.g. 12.50',
		description: 'The amount of each transaction, as a positive number',
	},
	kind: 'amount',
	api: 'amount',
	clear: false,
};

export const transactionDescriptionField: Field = {
	property: {
		displayName: 'Description',
		name: 'description',
		type: 'string',
		default: '',
		placeholder: 'e.g. Rent for this month',
		description: 'The description of each transaction the recurrence creates',
	},
	kind: 'text',
	api: 'description',
	clear: false,
};

// Firefly III takes accounts by ID only here. Version 6.4.0 answers 500 to a
// name, and newer versions put a cash account in its place without saying so.
export const sourceField: Field = {
	property: recordLocator({
		displayName: 'Source Account',
		name: 'source',
		searchListMethod: 'searchRecurrenceSourceAccounts',
		required: false,
		description:
			'The account the money comes from: an asset account or a liability, or for a deposit a revenue account',
	}),
	kind: 'record',
	api: 'source_id',
	clear: false,
};

export const destinationField: Field = {
	property: recordLocator({
		displayName: 'Destination Account',
		name: 'destination',
		searchListMethod: 'searchRecurrenceDestinationAccounts',
		required: false,
		description:
			'The account the money goes to: an asset account or a liability, or for a withdrawal an expense account',
	}),
	kind: 'record',
	api: 'destination_id',
	clear: false,
};

/**
 * What every transaction of a recurrence needs. Without a destination 6.4.0
 * answers 500, and without a description every version does on update.
 */
export const TRANSACTION_REQUIRED: Field[] = [
	amountField,
	transactionDescriptionField,
	sourceField,
	destinationField,
];

/**
 * The optional fields of a transaction. Firefly III ignores a category, a
 * budget, a bill or a piggy bank given by name here, so the pickers take IDs.
 * Version 6.4.0 stores these fields but leaves them out of what it returns;
 * the transactions it creates have them.
 */
export const TRANSACTION_OPTIONAL: Field[] = [
	{
		property: recordLocator({
			displayName: 'Bill',
			name: 'bill',
			searchListMethod: 'searchBills',
			required: false,
			description:
				"The bill (called a subscription in Firefly III) each transaction pays. Firefly III returns it as 'subscription_id'.",
		}),
		kind: 'record',
		api: 'bill_id',
	},
	{
		property: recordLocator({
			displayName: 'Budget',
			name: 'budget',
			searchListMethod: 'searchBudgets',
			required: false,
			description: 'The budget each transaction counts against',
		}),
		kind: 'record',
		api: 'budget_id',
	},
	{
		property: recordLocator({
			displayName: 'Category',
			name: 'category',
			searchListMethod: 'searchCategories',
			required: false,
			description: 'The category of each transaction',
		}),
		kind: 'record',
		api: 'category_id',
	},
	{
		property: recordLocator({
			displayName: 'Currency',
			name: 'currency',
			searchListMethod: 'searchCurrencies',
			enterBy: 'code',
			required: false,
			description: 'The currency of the amount. Defaults to your primary currency.',
		}),
		kind: 'code',
		api: 'currency_code',
		// An empty currency makes Firefly III switch to the primary currency.
		clear: false,
	},
	{
		property: {
			displayName: 'Foreign Amount',
			name: 'foreignAmount',
			type: 'string',
			default: '',
			placeholder: 'e.g. 13.75',
			description:
				"The amount in the foreign currency. Firefly III takes it only together with 'Foreign Currency'. On an update, leave it empty to remove it.",
		},
		kind: 'amount',
		api: 'foreign_amount',
	},
	{
		property: recordLocator({
			displayName: 'Foreign Currency',
			name: 'foreignCurrency',
			searchListMethod: 'searchCurrencies',
			enterBy: 'code',
			required: false,
			description:
				"The currency of the foreign amount. Firefly III takes it only together with 'Foreign Amount'.",
		}),
		kind: 'code',
		api: 'foreign_currency_code',
		// The server keeps the old one when it gets null.
		clear: false,
	},
	{
		property: recordLocator({
			displayName: 'Piggy Bank',
			name: 'piggyBank',
			searchListMethod: 'searchPiggyBanks',
			required: false,
			description: 'The piggy bank each transaction adds to or takes from',
		}),
		kind: 'record',
		api: 'piggy_bank_id',
	},
	{
		property: {
			displayName: 'Tags',
			name: 'tags',
			type: 'string',
			default: '',
			placeholder: 'e.g. rent, home',
			description:
				'Comma-separated tags. An expression may also give a list. On an update, leave it empty to remove the tags; Firefly III 6.4.0 refuses that.',
		},
		kind: 'list',
		api: 'tags',
	},
];

/** Every field of a transaction, as an update of one takes them. */
export const TRANSACTION_FIELDS: Field[] = [...TRANSACTION_REQUIRED, ...TRANSACTION_OPTIONAL];
