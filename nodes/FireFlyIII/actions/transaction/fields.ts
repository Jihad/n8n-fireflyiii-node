import type { Field } from '../../helpers/fields';
import { recordLocator } from '../../helpers/locators';
import { TYPE_OPTIONS } from './types';

/**
 * The fields of one split, each declared once: the parameter the user sees and
 * the key Firefly III takes. Create and update, in every input mode, are built
 * from these lists.
 */

export const typeField: Field = {
	property: {
		displayName: 'Type',
		name: 'type',
		type: 'options',
		options: TYPE_OPTIONS,
		default: 'withdrawal',
		description:
			'What kind of transaction this is. It decides which accounts can be the source and the destination.',
	},
	kind: 'option',
	api: 'type',
};

const dateField: Field = {
	property: {
		displayName: 'Date',
		name: 'date',
		type: 'dateTime',
		default: '',
		description: 'When the transaction took place',
	},
	kind: 'dateTime',
	api: 'date',
	clear: false,
};

const amountField: Field = {
	property: {
		displayName: 'Amount',
		name: 'amount',
		type: 'string',
		default: '',
		placeholder: 'e.g. 12.50',
		description:
			"The amount as a positive number. It is in the currency of the source account unless 'Currency' is set.",
	},
	kind: 'amount',
	api: 'amount',
	clear: false,
};

const descriptionField: Field = {
	property: {
		displayName: 'Description',
		name: 'description',
		type: 'string',
		default: '',
		placeholder: 'e.g. Groceries at the market',
		description: 'What the transaction was for',
	},
	kind: 'text',
	api: 'description',
	// Firefly III keeps the old description when it gets an empty one.
	clear: false,
};

const sourceField: Field = {
	property: recordLocator({
		displayName: 'Source Account',
		name: 'source',
		searchListMethod: 'searchSourceAccounts',
		allowName: true,
		required: false,
		description:
			'The account the money comes from. For a deposit this is a revenue account; given by name, Firefly III creates it when it does not exist.',
	}),
	kind: 'record',
	api: 'source_id',
	apiName: 'source_name',
};

const destinationField: Field = {
	property: recordLocator({
		displayName: 'Destination Account',
		name: 'destination',
		searchListMethod: 'searchDestinationAccounts',
		allowName: true,
		required: false,
		description:
			'The account the money goes to. For a withdrawal this is an expense account; given by name, Firefly III creates it when it does not exist.',
	}),
	kind: 'record',
	api: 'destination_id',
	apiName: 'destination_name',
};

/** What Firefly III needs for every new split, besides the type. */
export const requiredFields: Field[] = [dateField, amountField, descriptionField];

/** The fields shown at the top of a new split. */
export const mainFields: Field[] = [...requiredFields, sourceField, destinationField];

const pickerFields: Field[] = [
	{
		property: recordLocator({
			displayName: 'Bill',
			name: 'bill',
			searchListMethod: 'searchBills',
			allowName: true,
			required: false,
			description: 'The bill (called a subscription in Firefly III) this transaction pays',
		}),
		kind: 'record',
		api: 'bill_id',
		apiName: 'bill_name',
	},
	{
		property: recordLocator({
			displayName: 'Budget',
			name: 'budget',
			searchListMethod: 'searchBudgets',
			allowName: true,
			required: false,
			description: 'The budget this transaction counts against',
		}),
		kind: 'record',
		api: 'budget_id',
		apiName: 'budget_name',
	},
	{
		property: recordLocator({
			displayName: 'Category',
			name: 'category',
			searchListMethod: 'searchCategories',
			allowName: true,
			required: false,
			description:
				'The category of this transaction. Given by name, Firefly III creates it when it does not exist.',
		}),
		kind: 'record',
		api: 'category_id',
		apiName: 'category_name',
	},
	{
		property: recordLocator({
			displayName: 'Currency',
			name: 'currency',
			searchListMethod: 'searchCurrencies',
			enterBy: 'code',
			required: false,
			description: 'The currency of the amount. Defaults to the currency of the source account.',
		}),
		kind: 'code',
		api: 'currency_code',
		// An empty code would make Firefly III switch the split to the default
		// currency and keep the amount.
		clear: false,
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
		// Removed together with the foreign amount: see Foreign Amount.
		clear: false,
	},
];

const piggyBankField: Field = {
	property: recordLocator({
		displayName: 'Piggy Bank',
		name: 'piggyBank',
		searchListMethod: 'searchPiggyBanks',
		allowName: true,
		required: false,
		description: 'The piggy bank a transfer adds to or takes from',
	}),
	kind: 'record',
	api: 'piggy_bank_id',
	apiName: 'piggy_bank_name',
};

const detailFields: Field[] = [
	{
		property: {
			displayName: 'External ID',
			name: 'externalId',
			type: 'string',
			default: '',
			description: 'The ID of this transaction in another system, such as your bank',
		},
		kind: 'text',
		api: 'external_id',
	},
	{
		property: {
			displayName: 'External URL',
			name: 'externalUrl',
			type: 'string',
			default: '',
			placeholder: 'e.g. https://example.com/receipts/123',
			description: 'A link to more about this transaction',
		},
		kind: 'text',
		api: 'external_url',
	},
	{
		property: {
			displayName: 'Foreign Amount',
			name: 'foreignAmount',
			type: 'string',
			default: '',
			placeholder: 'e.g. 13.75',
			description:
				'The amount in the foreign currency. On an update, leave it empty to remove the foreign amount and its currency.',
		},
		kind: 'amount',
		api: 'foreign_amount',
		// Firefly III ignores `null` here. Zero removes the foreign amount and its currency.
		clear: '0',
	},
	{
		property: {
			displayName: 'Internal Reference',
			name: 'internalReference',
			type: 'string',
			default: '',
			description: 'A reference of your own for this transaction',
		},
		kind: 'text',
		api: 'internal_reference',
	},
	{
		property: {
			displayName: 'Notes',
			name: 'notes',
			type: 'string',
			typeOptions: { rows: 4 },
			default: '',
			description: 'Free text kept with the transaction. Firefly III shows it as Markdown.',
		},
		kind: 'text',
		api: 'notes',
	},
	{
		property: {
			displayName: 'Order',
			name: 'order',
			type: 'number',
			typeOptions: { minValue: 0 },
			default: 0,
			description: 'The position of this split among the splits of the transaction',
		},
		kind: 'integer',
		api: 'order',
	},
	{
		property: {
			displayName: 'Reconciled',
			name: 'reconciled',
			type: 'boolean',
			default: false,
			description:
				'Whether the transaction has been checked against a bank statement. Firefly III locks the amount and the accounts of a reconciled transaction.',
		},
		kind: 'boolean',
		api: 'reconciled',
	},
	{
		property: {
			displayName: 'Tags',
			name: 'tags',
			type: 'string',
			default: '',
			placeholder: 'e.g. holiday, shared',
			description:
				'Comma-separated tags. A tag that does not exist is created. An expression may also give a list.',
		},
		kind: 'list',
		api: 'tags',
	},
];

const extraDateFields: Field[] = (
	[
		['Book Date', 'bookDate', 'book_date', 'The day the bank booked the transaction'],
		['Due Date', 'dueDate', 'due_date', 'The day the payment is due'],
		['Interest Date', 'interestDate', 'interest_date', 'The day interest is counted from'],
		['Invoice Date', 'invoiceDate', 'invoice_date', 'The date on the invoice'],
		['Payment Date', 'paymentDate', 'payment_date', 'The day the payment was made'],
		['Process Date', 'processDate', 'process_date', 'The day the bank processed the transaction'],
	] as const
).map(
	([displayName, name, api, description]): Field => ({
		property: { displayName, name, type: 'dateTime', default: '', description },
		kind: 'date',
		api,
	}),
);

const sepaFields: Field[] = (
	[
		['SEPA Batch ID', 'sepaBatchId', 'sepa_batch_id', 'The batch the payment was part of'],
		['SEPA Clearing Code', 'sepaClearingCode', 'sepa_cc', 'The clearing code of the payment'],
		['SEPA Country', 'sepaCountry', 'sepa_country', 'The country of the other party'],
		['SEPA Creditor Identifier', 'sepaCreditorId', 'sepa_ci', 'The identifier of the creditor'],
		[
			'SEPA End-to-End ID',
			'sepaEndToEndId',
			'sepa_ct_id',
			'The identifier that travels with the payment from payer to payee',
		],
		['SEPA External Purpose', 'sepaExternalPurpose', 'sepa_ep', 'The purpose code of the payment'],
		['SEPA Mandate Identifier', 'sepaMandateId', 'sepa_db', 'The direct debit mandate'],
		[
			'SEPA Opposing Account Identifier',
			'sepaOpposingAccountId',
			'sepa_ct_op',
			'The identifier of the account on the other side',
		],
	] as const
).map(
	([displayName, name, api, description]): Field => ({
		property: { displayName, name, type: 'string', default: '', description },
		kind: 'text',
		api,
	}),
);

const optionalFields: Field[] = [
	...pickerFields,
	...detailFields,
	...extraDateFields,
	...sepaFields,
];

/** Additional Fields of a new split. */
export const createExtraFields: Field[] = [...optionalFields, piggyBankField];

/** The type as Update Fields offers it. */
const updateTypeField: Field = {
	...typeField,
	property: {
		...typeField.property,
		description:
			'The new type of the transaction. Firefly III changes it only when the source and the destination fit the new type, so set the accounts that change in the same update.',
	},
};

/**
 * Update Fields of an existing split. Firefly III does not take a piggy bank on
 * update, so that field is not offered.
 */
export const updateFields: Field[] = [updateTypeField, ...mainFields, ...optionalFields];

/** Every field a new split can have, for reading one entry of the splits list. */
export const createFields: Field[] = [...mainFields, ...createExtraFields];
