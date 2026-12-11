import type { IDataObject, IExecuteFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import type { Field } from '../../helpers/fields';
import { recordLocator } from '../../helpers/locators';
import { TYPE_OPTIONS } from './types';

/**
 * The fields of an account, each declared once: the parameter the user sees
 * and the key Firefly III takes. Create and update are built from these lists.
 * Where the server accepts different values on the two, each has its own field.
 */

export const nameField: Field = {
	property: {
		displayName: 'Name',
		name: 'name',
		type: 'string',
		default: '',
		placeholder: 'e.g. Checking account',
	},
	kind: 'text',
	api: 'name',
	clear: false,
};

/**
 * Create only: the update endpoint does not take a type. The parameter is not
 * named `type`, because n8n keeps the value of a parameter when the resource
 * changes to one that has a parameter of the same name, and the type of a
 * transaction is not the type of an account.
 */
export const typeField: Field = {
	property: {
		displayName: 'Type',
		name: 'accountType',
		type: 'options',
		options: TYPE_OPTIONS,
		default: 'asset',
	},
	kind: 'option',
	api: 'type',
};

export const accountRoleField: Field = {
	property: {
		displayName: 'Account Role',
		name: 'accountRole',
		type: 'options',
		options: [
			{ name: 'Cash Wallet', value: 'cashWalletAsset' },
			{ name: 'Credit Card', value: 'ccAsset' },
			{ name: 'Default', value: 'defaultAsset' },
			{ name: 'Savings', value: 'savingAsset' },
			{ name: 'Shared', value: 'sharedAsset' },
		],
		default: 'defaultAsset',
		description: 'What an asset account is used for',
	},
	kind: 'option',
	api: 'account_role',
};

export const creditCardTypeField: Field = {
	property: {
		displayName: 'Card Type',
		name: 'creditCardType',
		type: 'options',
		options: [
			{
				name: 'Monthly Full',
				value: 'monthlyFull',
				description: 'The full balance is paid every month',
			},
		],
		default: 'monthlyFull',
		description: 'How a credit card is paid off',
	},
	kind: 'option',
	api: 'credit_card_type',
};

export const monthlyPaymentDateField: Field = {
	property: {
		displayName: 'Monthly Payment Date',
		name: 'monthlyPaymentDate',
		type: 'dateTime',
		default: '',
		description: 'The day the bank collects the payment for a credit card',
	},
	kind: 'date',
	api: 'monthly_payment_date',
	// Firefly III keeps the old date when it gets an empty one.
	clear: false,
};

export const liabilityTypeField: Field = {
	property: {
		displayName: 'Liability Type',
		name: 'liabilityType',
		type: 'options',
		options: [
			{ name: 'Debt', value: 'debt' },
			{ name: 'Loan', value: 'loan' },
			{ name: 'Mortgage', value: 'mortgage' },
		],
		default: 'loan',
	},
	kind: 'option',
	api: 'liability_type',
};

export const liabilityDirectionField: Field = {
	property: {
		displayName: 'Liability Direction',
		name: 'liabilityDirection',
		type: 'options',
		options: [
			{ name: 'Credit', value: 'credit', description: 'Somebody owes you this amount' },
			{ name: 'Debit', value: 'debit', description: 'You owe this amount' },
		],
		default: 'debit',
	},
	kind: 'option',
	api: 'liability_direction',
};

export const interestField: Field = {
	property: {
		displayName: 'Interest',
		name: 'interest',
		type: 'string',
		default: '',
		placeholder: 'e.g. 5.3',
		description: 'The interest rate of a liability, in percent',
	},
	kind: 'text',
	api: 'interest',
	// Not nullable on the server. Zero is the way to say "no interest".
	clear: false,
};

// Firefly III validates the interest period against two different lists. On
// create, 6.4.0 takes the five values below; `daily` came later and is left out
// so that no value offered fails on a supported version.
export const createInterestPeriodField: Field = {
	property: {
		displayName: 'Interest Period',
		name: 'interestPeriod',
		type: 'options',
		options: [
			{ name: 'Half-Yearly', value: 'half-year' },
			{ name: 'Monthly', value: 'monthly' },
			{ name: 'Quarterly', value: 'quarterly' },
			{ name: 'Weekly', value: 'weekly' },
			{ name: 'Yearly', value: 'yearly' },
		],
		default: 'monthly',
		description: 'The period the interest rate of a liability is charged over',
	},
	kind: 'option',
	api: 'interest_period',
};

// On update the server takes these three values and no others.
export const updateInterestPeriodField: Field = {
	property: {
		displayName: 'Interest Period',
		name: 'interestPeriod',
		type: 'options',
		options: [
			{ name: 'Daily', value: 'daily' },
			{ name: 'Monthly', value: 'monthly' },
			{ name: 'Yearly', value: 'yearly' },
		],
		default: 'monthly',
		description: 'The period the interest rate of a liability is charged over',
	},
	kind: 'option',
	api: 'interest_period',
};

/**
 * Create: what goes in Additional Fields, the other fields being parameters of
 * their own. Update takes every one of them too.
 */
export const ADDITIONAL_FIELDS: Field[] = [
	{
		property: {
			displayName: 'Account Number',
			name: 'accountNumber',
			type: 'string',
			default: '',
			placeholder: 'e.g. 7009312345678',
		},
		kind: 'text',
		api: 'account_number',
	},
	{
		property: {
			displayName: 'Active',
			name: 'active',
			type: 'boolean',
			default: true,
			description: 'Whether the account is in use',
		},
		kind: 'boolean',
		api: 'active',
	},
	{
		property: {
			displayName: 'BIC',
			name: 'bic',
			type: 'string',
			default: '',
			placeholder: 'e.g. BOFAUS3N',
		},
		kind: 'text',
		api: 'bic',
	},
	{
		property: recordLocator({
			displayName: 'Currency',
			name: 'currency',
			searchListMethod: 'searchCurrencies',
			enterBy: 'code',
			required: false,
			description: 'The currency the account is kept in',
		}),
		kind: 'code',
		api: 'currency_code',
		clear: false,
	},
	{
		property: {
			displayName: 'IBAN',
			name: 'iban',
			type: 'string',
			default: '',
			placeholder: 'e.g. GB98MIDL07009312345678',
		},
		kind: 'text',
		api: 'iban',
	},
	{
		property: {
			displayName: 'Include in Net Worth',
			name: 'includeNetWorth',
			type: 'boolean',
			default: true,
			description: 'Whether the balance of the account counts towards your net worth',
		},
		kind: 'boolean',
		api: 'include_net_worth',
	},
	{
		property: {
			displayName: 'Latitude',
			name: 'latitude',
			type: 'number',
			typeOptions: { minValue: -90, maxValue: 90 },
			default: 0,
			description:
				'Latitude of the place the account belongs to, between -90 and 90. Set Latitude, Longitude and Zoom Level together.',
		},
		kind: 'number',
		api: 'latitude',
	},
	{
		property: {
			displayName: 'Longitude',
			name: 'longitude',
			type: 'number',
			typeOptions: { minValue: -180, maxValue: 180 },
			default: 0,
			description:
				'Longitude of the place the account belongs to, between -180 and 180. Set Latitude, Longitude and Zoom Level together.',
		},
		kind: 'number',
		api: 'longitude',
	},
	{
		property: {
			displayName: 'Notes',
			name: 'notes',
			type: 'string',
			typeOptions: { rows: 4 },
			default: '',
		},
		kind: 'text',
		api: 'notes',
	},
	{
		property: {
			displayName: 'Opening Balance',
			name: 'openingBalance',
			type: 'string',
			default: '',
			placeholder: 'e.g. 1250.00',
			description:
				'The amount the account held when you started to track it. Needs Opening Balance Date. On an update, leave it empty to remove the opening balance and its transaction.',
		},
		kind: 'amount',
		api: 'opening_balance',
	},
	{
		property: {
			displayName: 'Opening Balance Date',
			name: 'openingBalanceDate',
			type: 'dateTime',
			default: '',
			description: 'The day the account held the opening balance. Needs Opening Balance.',
		},
		kind: 'date',
		api: 'opening_balance_date',
		// Removed together with the opening balance: see Opening Balance.
		clear: false,
	},
	{
		property: {
			displayName: 'Order',
			name: 'order',
			type: 'number',
			default: 1,
			description: 'The position of the account in lists',
		},
		kind: 'integer',
		api: 'order',
	},
	{
		property: {
			displayName: 'Virtual Balance',
			name: 'virtualBalance',
			type: 'string',
			default: '',
			placeholder: 'e.g. 500.00',
			description:
				'A positive amount Firefly III adds to the balance it shows, such as a credit limit. On an update, leave it empty to remove it.',
		},
		kind: 'amount',
		api: 'virtual_balance',
	},
	{
		property: {
			displayName: 'Zoom Level',
			name: 'zoomLevel',
			type: 'number',
			typeOptions: { minValue: 0, maxValue: 80 },
			default: 6,
			description:
				'How far the map of the place of the account is zoomed in, from 0 to 80. Set Latitude, Longitude and Zoom Level together.',
		},
		kind: 'integer',
		api: 'zoom_level',
	},
];

/** Update: every field the endpoint takes. The type is not among them. */
export const UPDATE_FIELDS: Field[] = [
	nameField,
	...ADDITIONAL_FIELDS,
	accountRoleField,
	creditCardTypeField,
	monthlyPaymentDateField,
	liabilityTypeField,
	liabilityDirectionField,
	interestField,
	updateInterestPeriodField,
];

const LOCATION_KEYS = ['latitude', 'longitude', 'zoom_level'];

/**
 * Firefly III stores a location only when it gets all three parts. Given one
 * or two, it either answers 422 or stores nothing without saying so.
 */
export function checkLocation(
	context: IExecuteFunctions,
	body: IDataObject,
	itemIndex: number,
): void {
	const given = LOCATION_KEYS.filter((key) => body[key] !== undefined);
	if (given.length === 0 || given.length === LOCATION_KEYS.length) return;
	throw new NodeOperationError(
		context.getNode(),
		'Latitude, Longitude and Zoom Level must be set together',
		{
			itemIndex,
			description: 'Firefly III stores the place of an account only when it gets all three.',
		},
	);
}
