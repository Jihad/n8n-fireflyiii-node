import type { INodePropertyOptions } from 'n8n-workflow';

/**
 * Transaction types, in the two spellings Firefly III uses. Creating and
 * updating take `opening-balance`; the list filter takes `opening_balance` and
 * reads the hyphenated form as "all types" without saying so. Both lists live
 * here so the two spellings cannot be mixed up elsewhere.
 */
export const TYPE_OPTIONS: INodePropertyOptions[] = [
	{
		name: 'Deposit',
		value: 'deposit',
		description: 'Money arrives in one of your accounts from a revenue account',
	},
	{
		name: 'Opening Balance',
		value: 'opening-balance',
		description: 'The balance an account starts with',
	},
	{
		name: 'Reconciliation',
		value: 'reconciliation',
		description: 'A correction that makes an account match your bank statement',
	},
	{
		name: 'Transfer',
		value: 'transfer',
		description: 'Money moves between two of your own accounts',
	},
	{
		name: 'Withdrawal',
		value: 'withdrawal',
		description: 'Money leaves one of your accounts to an expense account',
	},
];

export const TYPE_FILTER_OPTIONS: INodePropertyOptions[] = [
	{ name: 'All', value: 'all' },
	{ name: 'Deposit', value: 'deposit' },
	{ name: 'Opening Balance', value: 'opening_balance' },
	{ name: 'Reconciliation', value: 'reconciliation' },
	{ name: 'Transfer', value: 'transfer' },
	{ name: 'Withdrawal', value: 'withdrawal' },
];

// Account types as `/autocomplete/accounts` takes them in `types`.
const ASSET = 'Asset account';
const EXPENSE = 'Expense account';
const REVENUE = 'Revenue account';
const CASH = 'Cash account';
const LIABILITIES = ['Loan', 'Debt', 'Mortgage'];

/**
 * The account types Firefly III accepts on each side of each transaction type
 * (`expected_source_types` in its configuration), without the internal types
 * that the autocomplete endpoint never returns.
 */
const ACCOUNT_TYPES: Record<'source' | 'destination', Record<string, string[]>> = {
	source: {
		withdrawal: [ASSET, ...LIABILITIES],
		deposit: [REVENUE, CASH, ...LIABILITIES],
		transfer: [ASSET, ...LIABILITIES],
		'opening-balance': [ASSET, ...LIABILITIES],
		reconciliation: [ASSET],
	},
	destination: {
		withdrawal: [EXPENSE, CASH, ...LIABILITIES],
		deposit: [ASSET, ...LIABILITIES],
		transfer: [ASSET, ...LIABILITIES],
		'opening-balance': [ASSET, ...LIABILITIES],
		reconciliation: [ASSET],
	},
};

/**
 * The value of `types` that narrows an account search to the accounts a
 * transaction of this type can use on that side. `undefined` when the type is
 * not known, which leaves the search unrestricted.
 */
export function accountTypesFor(side: 'source' | 'destination', type: unknown): string | undefined {
	if (typeof type !== 'string') return undefined;
	const types = Object.prototype.hasOwnProperty.call(ACCOUNT_TYPES[side], type)
		? ACCOUNT_TYPES[side][type]
		: undefined;
	// One comma-separated value: the endpoint does not take `types[]`.
	return types?.join(',');
}
