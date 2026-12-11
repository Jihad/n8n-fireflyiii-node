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
		['searchObjectGroups', 'object-groups'],
		['searchPiggyBanks', 'piggy-banks'],
		['searchRecurrences', 'recurring'],
		['searchRuleGroups', 'rule-groups'],
		['searchRules', 'rules'],
		['searchTags', 'tags'],
		['searchTransactions', 'transactions'],
	] as const)('%s asks /autocomplete/%s with the typed text', async (method, endpoint) => {
		const { url } = await search(method, [], 'gro ce');
		expect(url).toBe(
			`https://firefly.test/api/v1/autocomplete/${endpoint}?query=gro%20ce&limit=50`,
		);
	});

	it('covers every search method', () => {
		expect(Object.keys(listSearch)).toHaveLength(12);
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

	it('skips rows without a name or an ID, and survives a reply that is not a list', async () => {
		const { result } = await search('searchTags', [
			{ id: '1', name: 'ok' },
			{ id: '2' },
			{ name: 'no id' },
			{ id: '', name: 'empty id' },
		]);
		expect(result.results).toEqual([{ name: 'ok', value: '1' }]);

		expect((await search('searchTags', { message: 'unexpected' })).result).toEqual({ results: [] });
	});
});
