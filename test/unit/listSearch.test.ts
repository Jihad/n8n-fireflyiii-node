import type { IDataObject } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';

import { listSearch } from '../../nodes/FireFlyIII/methods/listSearch';
import { fakeLoadOptions } from '../support/fake-context';

async function search(method: keyof typeof listSearch, rows: unknown, filter?: string) {
	const { context, requests } = fakeLoadOptions({ reply: () => ({ body: rows }) });
	const result = await listSearch[method].call(context, filter);
	return { result, url: requests[0].options.url };
}

describe('picker searches', () => {
	it.each([
		['searchAccounts', 'accounts'],
		['searchBills', 'bills'],
		['searchBudgets', 'budgets'],
		['searchCategories', 'categories'],
		['searchCurrencies', 'currencies'],
		['searchDestinationAccounts', 'accounts'],
		['searchObjectGroups', 'object-groups'],
		['searchPiggyBanks', 'piggy-banks'],
		['searchRecurrenceDestinationAccounts', 'accounts'],
		['searchRecurrences', 'recurring'],
		['searchRecurrenceSourceAccounts', 'accounts'],
		['searchRuleGroups', 'rule-groups'],
		['searchRules', 'rules'],
		['searchSourceAccounts', 'accounts'],
		['searchTags', 'tags'],
		['searchTransactions', 'transactions'],
	] as const)('%s asks /autocomplete/%s with the typed text', async (method, endpoint) => {
		const { url } = await search(method, [], 'gro ce');
		expect(url).toBe(
			`https://firefly.test/api/v1/autocomplete/${endpoint}?query=gro%20ce&limit=50`,
		);
	});

	it('covers every search method', () => {
		expect(Object.keys(listSearch)).toHaveLength(18);
	});

	it('uses no endpoint that newer Firefly III versions removed', async () => {
		for (const method of Object.keys(listSearch) as Array<keyof typeof listSearch>) {
			const { url } = await search(method, []);
			expect(url, method).not.toMatch(/-with-(code|id|balance)/);
		}
	});

	it('leaves the query out when nothing was typed', async () => {
		const { url } = await search('searchBudgets', []);
		expect(url).toBe('https://firefly.test/api/v1/autocomplete/budgets?limit=50');
	});

	it('maps a row to its name and ID', async () => {
		const { result } = await search('searchBudgets', [{ id: '3', name: 'Groceries' }]);
		expect(result).toEqual({ results: [{ name: 'Groceries', value: '3' }] });
	});

	it('shows the account type next to the account name', async () => {
		const { result } = await search('searchAccounts', [
			{ id: '1', name: 'Checking', type: 'Asset account' },
			{ id: '2', name: 'No type' },
			{ id: '3', name: '', type: 'Asset account' },
		]);
		expect(result.results).toEqual([
			{ name: 'Checking (Asset account)', value: '1' },
			{ name: 'No type', value: '2' },
		]);
	});

	describe('accounts of a transaction', () => {
		async function types(
			method: 'searchSourceAccounts' | 'searchDestinationAccounts',
			parameters: IDataObject,
			pickerPath?: string,
		) {
			const { context, requests } = fakeLoadOptions({
				parameters,
				pickerPath,
				reply: () => ({ body: [] }),
			});
			await listSearch[method].call(context, '');
			return new URL(requests[0].options.url).searchParams.get('types');
		}

		it('narrows the list to the account types the transaction type accepts on that side', async () => {
			const withdrawal = { type: 'withdrawal' };
			expect(await types('searchSourceAccounts', withdrawal)).toBe(
				'Asset account,Loan,Debt,Mortgage',
			);
			expect(await types('searchDestinationAccounts', withdrawal)).toBe(
				'Expense account,Cash account,Loan,Debt,Mortgage',
			);

			const deposit = { type: 'deposit' };
			expect(await types('searchSourceAccounts', deposit)).toBe(
				'Revenue account,Cash account,Loan,Debt,Mortgage',
			);
			expect(await types('searchDestinationAccounts', deposit)).toBe(
				'Asset account,Loan,Debt,Mortgage',
			);

			expect(await types('searchSourceAccounts', { type: 'reconciliation' })).toBe('Asset account');
		});

		it('sends the types as one comma-separated value, not as a list', async () => {
			const { context, requests } = fakeLoadOptions({
				parameters: { type: 'transfer' },
				reply: () => ({ body: [] }),
			});
			await listSearch.searchSourceAccounts.call(context, 'sav');
			expect(requests[0].options.url).toBe(
				'https://firefly.test/api/v1/autocomplete/accounts?types=Asset%20account%2CLoan%2CDebt%2CMortgage&query=sav&limit=50',
			);
		});

		it('reads the type next to the picker first, as in Update Fields', async () => {
			const parameters = { type: 'deposit', updateFields: { type: 'withdrawal' } };
			expect(await types('searchSourceAccounts', parameters, 'updateFields.source')).toBe(
				'Asset account,Loan,Debt,Mortgage',
			);
		});

		it('falls back to the Type of Create for a picker inside a split', async () => {
			const create = { operation: 'create', type: 'deposit', splits: { split: [{}] } };
			expect(await types('searchSourceAccounts', create, 'splits.split.0.source')).toBe(
				'Revenue account,Cash account,Loan,Debt,Mortgage',
			);
		});

		it('ignores a Type left over from Create on another operation', async () => {
			// The editor keeps the values of parameters that are no longer shown.
			const update = { operation: 'update', type: 'deposit', updateFields: {} };
			expect(await types('searchSourceAccounts', update, 'updateFields.source')).toBeNull();
		});

		it('does not narrow when the type is unknown or an expression', async () => {
			expect(await types('searchSourceAccounts', {})).toBeNull();
			expect(await types('searchSourceAccounts', { type: '={{ $json.type }}' })).toBeNull();
			expect(await types('searchSourceAccounts', { type: 'constructor' })).toBeNull();
		});
	});

	// A piggy bank saves in asset accounts and liabilities: Firefly III answers
	// HTTP 500 to an expense or a revenue account.
	it('offers a piggy bank the accounts it can save in, with their type', async () => {
		const { result, url } = await search(
			'searchPiggyBankAccounts',
			[{ id: '1', name: 'Savings', type: 'Asset account' }],
			'sav',
		);
		expect(url).toBe(
			'https://firefly.test/api/v1/autocomplete/accounts?types=Asset%20account%2CLoan%2CDebt%2CMortgage&query=sav&limit=50',
		);
		expect(result.results).toEqual([{ name: 'Savings (Asset account)', value: '1' }]);
	});

	describe('accounts of a recurrence', () => {
		async function types(
			method: 'searchRecurrenceSourceAccounts' | 'searchRecurrenceDestinationAccounts',
			parameters: IDataObject,
		) {
			const { context, requests } = fakeLoadOptions({
				parameters,
				pickerPath: 'transactions.transaction.0.source',
				reply: () => ({ body: [] }),
			});
			await listSearch[method].call(context, '');
			return new URL(requests[0].options.url).searchParams.get('types');
		}
		const create = (recurrenceType: string) => ({ operation: 'create', recurrenceType });

		it('narrows withdrawals and deposits as a transaction of their type', async () => {
			expect(await types('searchRecurrenceSourceAccounts', create('withdrawal'))).toBe(
				'Asset account,Loan,Debt,Mortgage',
			);
			expect(await types('searchRecurrenceDestinationAccounts', create('withdrawal'))).toBe(
				'Expense account,Cash account,Loan,Debt,Mortgage',
			);
			expect(await types('searchRecurrenceSourceAccounts', create('deposit'))).toBe(
				'Revenue account,Cash account,Loan,Debt,Mortgage',
			);
		});

		// 6.4.0 and 6.7.17 refuse a liability on either side of a recurring transfer.
		it('offers only asset accounts for a transfer', async () => {
			expect(await types('searchRecurrenceSourceAccounts', create('transfer'))).toBe(
				'Asset account',
			);
			expect(await types('searchRecurrenceDestinationAccounts', create('transfer'))).toBe(
				'Asset account',
			);
		});

		it('does not narrow on Update, or when the type is an expression or a leftover', async () => {
			const update = { operation: 'update', recurrenceType: 'transfer' };
			expect(await types('searchRecurrenceSourceAccounts', update)).toBeNull();
			const expression = create('={{ $json.type }}');
			expect(await types('searchRecurrenceSourceAccounts', expression)).toBeNull();
			// The Type of a transaction is not the type of a recurrence.
			const transaction = { operation: 'create', type: 'deposit' };
			expect(await types('searchRecurrenceSourceAccounts', transaction)).toBeNull();
		});
	});

	it('uses the currency code as the value and shows it next to the name', async () => {
		const { result } = await search('searchCurrencies', [
			{ id: '1', name: 'Euro', code: 'EUR', symbol: '€', decimal_places: 2 },
			{ id: '2', name: 'No code' },
		]);
		expect(result.results).toEqual([{ name: 'Euro (EUR)', value: 'EUR' }]);
	});

	it('uses the title of an object group', async () => {
		const { result } = await search('searchObjectGroups', [
			{ id: '4', title: 'Utilities', name: 'x' },
		]);
		expect(result.results).toEqual([{ name: 'Utilities', value: '4' }]);
	});

	it('selects the transaction a matching split belongs to, and lists it once', async () => {
		const { result } = await search('searchTransactions', [
			{ id: '90', transaction_group_id: '45', name: 'Groceries', description: 'Groceries' },
			{ id: '91', transaction_group_id: '45', name: 'Household', description: 'Household' },
			{ id: '92', transaction_group_id: '46', name: 'Coffee', description: 'Coffee' },
			{ id: '93', name: 'No transaction' },
		]);
		expect(result.results).toEqual([
			{ name: '#45: Groceries', value: '45' },
			{ name: '#46: Coffee', value: '46' },
		]);
	});

	describe('searchLinkTypes', () => {
		// There is no /autocomplete/link-types: the list is read and filtered here.
		const types = (current = 1, total = 1) => ({
			data: [
				{
					id: '2',
					attributes: {
						name: 'Refund',
						inward: 'is (partially) refunded by',
						outward: '(partially) refunds',
					},
				},
				{ id: '1', attributes: { name: 'Related', inward: 'relates to', outward: 'relates to' } },
				{ id: '9', attributes: { name: '' } },
			],
			meta: { pagination: { current_page: current, total_pages: total } },
		});

		it('lists /link-types with what the inward side does to the outward, and filters by name or phrase', async () => {
			const { result, url } = await search('searchLinkTypes', types());
			expect(url).toBe('https://firefly.test/api/v1/link-types?limit=100&page=1');
			expect(result.results).toEqual([
				{ name: 'Refund: inward (partially) refunds outward', value: '2' },
				{ name: 'Related: inward relates to outward', value: '1' },
			]);
			expect((await search('searchLinkTypes', types(), ' REFUNDS ')).result.results).toEqual([
				{ name: 'Refund: inward (partially) refunds outward', value: '2' },
			]);
			expect((await search('searchLinkTypes', types(), 'paid')).result.results).toEqual([]);
		});

		it('reads every page', async () => {
			const { context, requests } = fakeLoadOptions({
				reply: (_request, index) => ({ body: types(index + 1, 2) }),
			});
			await listSearch.searchLinkTypes.call(context);
			expect(requests.map((request) => request.options.url)).toEqual([
				'https://firefly.test/api/v1/link-types?limit=100&page=1',
				'https://firefly.test/api/v1/link-types?limit=100&page=2',
			]);
		});
	});

	it('skips rows without a name or an ID, and survives a reply that is not a list', async () => {
		const { result } = await search('searchBudgets', [
			{ id: '1', name: 'ok' },
			{ id: '2' },
			{ name: 'no id' },
			{ id: '', name: 'empty id' },
		]);
		expect(result.results).toEqual([{ name: 'ok', value: '1' }]);

		expect((await search('searchTags', { message: 'unexpected' })).result).toEqual({ results: [] });
	});

	// Firefly III looks a tag up by name before it tries an ID (6.4.0 and 6.7.17).
	it('offers each tag by its name, which cannot reach another tag', async () => {
		const { result } = await search('searchTags', [
			{ id: '4', name: '1', tag: '1' },
			{ id: '1', tag: 'groceries' },
			{ id: '7', name: 'trips/2026', tag: 'trips/2026' },
			{ id: '8', name: '' },
		]);
		expect(result.results).toEqual([
			{ name: '1', value: '1' },
			{ name: 'groceries', value: 'groceries' },
			{ name: 'trips/2026', value: 'trips/2026' },
		]);
	});
});
