import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { startMockServer } from '../support/mock-server.mjs';
import type { MockReply } from '../support/mock-server.mjs';
import { runNode, runWorkflow, searchList } from '../support/n8n-harness.mjs';

// The Transaction resource inside n8n-core's real execution context: n8n fills
// in the defaults, evaluates the expressions and hands the pickers over, and
// the requests go through n8n's own request helpers to a local server.

let server: Awaited<ReturnType<typeof startMockServer>>;

beforeAll(async () => {
	server = await startMockServer();
});
afterAll(async () => {
	await server.close();
});
beforeEach(() => {
	server.reset();
});

const setup = (parameters: Record<string, unknown>) => ({
	credentials: { baseUrl: server.url, accessToken: 'tok' },
	parameters: { resource: 'transaction', ...parameters },
});

const picked = (value: unknown, mode = 'id') => ({ __rl: true, mode, value });

const split = (overrides: Record<string, unknown> = {}) => ({
	transaction_journal_id: '10',
	type: 'withdrawal',
	date: '2026-01-31T09:30:00+01:00',
	amount: '12.50',
	description: 'Groceries',
	category_name: null,
	...overrides,
});
const record = (id: string, splits: unknown[], groupTitle: string | null = null) => ({
	type: 'transactions',
	id,
	attributes: { group_title: groupTitle, transactions: splits },
});
const one = (): MockReply => ({ body: { data: record('7', [split()]) } });
const page = (records: unknown[]): MockReply => ({
	body: { data: records, meta: { pagination: { current_page: 1, total_pages: 1 } } },
});

type SentBody = Record<string, unknown> & { transactions: Array<Record<string, unknown>> };
const bodyOf = (index: number) => JSON.parse(server.requests[index].body) as SentBody;

describe('Transaction: Create inside n8n', () => {
	it('works with only the required fields entered, the rest left at its default', async () => {
		server.setHandler(one);
		const run = await runNode({
			...setup({
				operation: 'create',
				date: '2026-01-31T09:30:00',
				amount: '12.50',
				description: 'Groceries',
			}),
			timezone: 'Europe/Berlin',
		});

		expect(run.error).toBeUndefined();
		expect(server.requests).toHaveLength(1);
		expect(server.requests[0]).toMatchObject({ method: 'POST', path: '/api/v1/transactions' });
		expect(server.requests[0].headers['content-type']).toBe('application/json');
		expect(bodyOf(0)).toEqual({
			error_if_duplicate_hash: true,
			transactions: [
				{
					type: 'withdrawal',
					date: '2026-01-31T09:30:00+01:00',
					amount: '12.50',
					description: 'Groceries',
				},
			],
		});
		expect(run.items).toEqual([
			{
				json: {
					id: '7',
					transactions: [
						{
							transaction_journal_id: '10',
							type: 'withdrawal',
							date: '2026-01-31T09:30:00+01:00',
							amount: '12.50',
							description: 'Groceries',
						},
					],
				},
				pairedItem: { item: 0 },
				hasError: false,
			},
		]);
	});

	it('takes what expressions give: {{ $now }}, numbers, lists and picker values', async () => {
		server.setHandler(one);
		const run = await runNode({
			...setup({
				operation: 'create',
				type: 'deposit',
				date: '={{ $now }}',
				amount: '={{ $json.amount }}',
				description: '={{ $json.text }}',
				source: picked('={{ $json.payer }}', 'name'),
				destination: picked('={{ $json.account }}'),
				additionalFields: {
					bookDate: '={{ $today }}',
					processDate: '={{ $now }}',
					tags: '={{ $json.tags }}',
					category: picked('={{ $json.category }}', 'name'),
					foreignAmount: '={{ $json.amount * 2 }}',
				},
			}),
			timezone: 'Pacific/Kiritimati',
			items: [
				{ amount: 12.5, text: 'Salary', payer: 'Employer', account: 3, tags: ['a', 'b'] },
				{ amount: 1, text: 'Bonus', payer: 'Employer', account: 4, tags: [], category: 'Extra' },
			],
		});

		expect(run.error).toBeUndefined();
		expect(server.requests).toHaveLength(2);

		const [first] = bodyOf(0).transactions;
		// The workflow's timezone, which is 14 hours ahead of UTC all year.
		expect(first.date).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?\+14:00$/);
		expect(first.book_date).toMatch(/^\d{4}-\d\d-\d\d$/);
		expect(first.process_date).toBe(String(first.date).slice(0, 10));
		expect(first).toMatchObject({
			type: 'deposit',
			amount: '12.5',
			description: 'Salary',
			source_name: 'Employer',
			destination_id: '3',
			tags: ['a', 'b'],
			foreign_amount: '25',
		});
		// The first item has no category, so none is sent.
		expect(first).not.toHaveProperty('category_name');
		expect(first).not.toHaveProperty('category_id');

		const [second] = bodyOf(1).transactions;
		expect(second).toMatchObject({ amount: '1', destination_id: '4', category_name: 'Extra' });
		expect(second).not.toHaveProperty('tags');
		expect(run.items?.map((item) => item.pairedItem)).toEqual([{ item: 0 }, { item: 1 }]);
	});

	it('reads the pickers inside the list of splits', async () => {
		server.setHandler(one);
		const run = await runNode({
			...setup({
				operation: 'create',
				inputMode: 'splits',
				groupTitle: '={{ $json.title }}',
				splits: {
					split: [
						{
							date: '2026-01-31',
							amount: '={{ $json.food }}',
							description: 'Food',
							source: { __rl: true, mode: 'list', value: '1', cachedResultName: 'Checking' },
							destination: picked('Market', 'name'),
							additionalFields: {
								budget: { __rl: true, mode: 'list', value: 3, cachedResultName: 'Food' },
								currency: picked('EUR', 'code'),
							},
						},
						{
							date: '2026-01-31',
							amount: '2.50',
							description: 'Bag',
							source: picked('={{ $json.account }}'),
						},
					],
				},
			}),
			items: [{ title: 'Weekly shopping', food: 10, account: 1 }],
		});

		expect(run.error).toBeUndefined();
		expect(bodyOf(0)).toEqual({
			error_if_duplicate_hash: true,
			group_title: 'Weekly shopping',
			transactions: [
				{
					type: 'withdrawal',
					date: '2026-01-31',
					amount: '10',
					description: 'Food',
					source_id: '1',
					destination_name: 'Market',
					budget_id: '3',
					currency_code: 'EUR',
				},
				{
					type: 'withdrawal',
					date: '2026-01-31',
					amount: '2.50',
					description: 'Bag',
					source_id: '1',
				},
			],
		});
	});

	it('takes the splits as JSON from an expression', async () => {
		server.setHandler(one);
		const run = await runNode({
			...setup({
				operation: 'create',
				inputMode: 'json',
				groupTitle: 'Imported',
				splitsJson: '={{ $json.lines }}',
			}),
			items: [
				{
					lines: [
						{ type: 'withdrawal', date: '2026-01-31', amount: 4, description: 'A' },
						{ type: 'withdrawal', date: '2026-01-31', amount: '6.00', description: 'B' },
					],
				},
			],
		});
		expect(run.error).toBeUndefined();
		expect(bodyOf(0).transactions).toEqual([
			{ type: 'withdrawal', date: '2026-01-31', amount: '4', description: 'A' },
			{ type: 'withdrawal', date: '2026-01-31', amount: '6.00', description: 'B' },
		]);
	});

	it('reports a duplicate with the words of Firefly III, and sends it to the error output', async () => {
		server.setHandler((request) =>
			request.body.includes('Twice')
				? {
						status: 422,
						body: {
							message: 'Duplicate of transaction #5.',
							errors: { 'transactions.0.description': ['Duplicate of transaction #5.'] },
						},
					}
				: one(),
		);
		const run = await runWorkflow({
			...setup({
				operation: 'create',
				date: '2026-01-31',
				amount: '1',
				description: '={{ $json.text }}',
			}),
			items: [{ text: 'Once' }, { text: 'Twice' }],
			onError: 'continueErrorOutput',
		});
		expect(run.error).toBeUndefined();
		expect(run.outputs[0].map((item) => item.json.id)).toEqual(['7']);
		expect(run.outputs[1].map((item) => item.json)).toEqual([
			{
				text: 'Twice',
				error:
					"Firefly III rejected the data: 'transactions.0.description': Duplicate of transaction #5.",
			},
		]);
	});
});

describe('Transaction: Update inside n8n', () => {
	it('looks up the split, then sends only what was added', async () => {
		server.setHandler((request) => (request.method === 'GET' ? one() : one()));
		const run = await runNode({
			...setup({
				operation: 'update',
				transactionId: { __rl: true, mode: 'list', value: '7', cachedResultName: 'Groceries' },
				updateFields: { description: '={{ $json.text }}', notes: '', date: '={{ $now }}' },
			}),
			items: [{ text: 'Lunch' }],
			timezone: 'UTC',
		});

		expect(run.error).toBeUndefined();
		expect(server.requests.map((request) => `${request.method} ${request.path}`)).toEqual([
			'GET /api/v1/transactions/7',
			'PUT /api/v1/transactions/7',
		]);
		const body = bodyOf(1);
		expect(Object.keys(body)).toEqual(['transactions']);
		expect(body.transactions).toHaveLength(1);
		expect(body.transactions[0]).toMatchObject({
			transaction_journal_id: '10',
			description: 'Lunch',
			notes: null,
		});
		expect(Object.keys(body.transactions[0]).sort()).toEqual([
			'date',
			'description',
			'notes',
			'transaction_journal_id',
		]);
		expect(body.transactions[0].date).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/);
	});

	it('changes nothing when the transaction has several splits', async () => {
		server.setHandler(() => ({
			body: { data: record('7', [split(), split({ transaction_journal_id: '11' })], 'Shopping') },
		}));
		const run = await runNode(
			setup({
				operation: 'update',
				transactionId: picked('7'),
				updateFields: { description: 'Lunch' },
			}),
		);
		expect(run.error).toMatchObject({
			name: 'NodeOperationError',
			message:
				'Transaction 7 has 2 splits, and Single Transaction mode can only update a transaction that has one',
			itemIndex: 0,
		});
		expect(server.requests.map((request) => request.method)).toEqual(['GET']);
	});

	it('reads the list of splits, with a picker inside each, and fills in what the server wants again', async () => {
		server.setHandler(() => ({
			body: { data: record('7', [split(), split({ transaction_journal_id: '11' })], 'Shopping') },
		}));
		const run = await runNode({
			...setup({
				operation: 'update',
				transactionId: picked('={{ $json.id }}'),
				inputMode: 'splits',
				updateSplits: {
					split: [
						{ splitId: '={{ $json.first }}', fields: { category: picked('Food', 'name') } },
						{ splitId: '11' },
						{
							fields: {
								date: '2026-01-31',
								amount: 2,
								description: 'Bag',
								source: picked('={{ $json.account }}'),
							},
						},
					],
				},
			}),
			items: [{ id: 7, first: 10, account: 1 }],
		});
		expect(run.error).toBeUndefined();
		// The group title and the type of the new split are looked up, then sent.
		expect(server.requests.map((request) => `${request.method} ${request.path}`)).toEqual([
			'GET /api/v1/transactions/7',
			'PUT /api/v1/transactions/7',
		]);
		expect(bodyOf(1)).toEqual({
			group_title: 'Shopping',
			transactions: [
				{ transaction_journal_id: '10', category_name: 'Food' },
				{ transaction_journal_id: '11' },
				{
					date: '2026-01-31',
					amount: '2',
					description: 'Bag',
					source_id: '1',
					type: 'withdrawal',
				},
			],
		});
	});

	it('stops before any request when a new split lacks the account its type needs', async () => {
		server.setHandler(one);
		const run = await runNode(
			setup({
				operation: 'update',
				transactionId: picked('7'),
				inputMode: 'splits',
				groupTitle: 'Shopping',
				updateSplits: {
					split: [
						{ splitId: '10' },
						{ fields: { type: 'deposit', date: '2026-01-31', amount: 2, description: 'Refund' } },
					],
				},
			}),
		);
		expect(run.error?.message).toBe(
			"'Destination Account' is required in split 2, which is a new deposit",
		);
		expect(server.requests).toHaveLength(0);
	});
});

describe('Transaction: reading inside n8n', () => {
	it('Get Many reads the Filters of the chosen Filter By', async () => {
		server.setHandler(() => page([record('7', [split()])]));

		const dated = await runNode({
			...setup({
				operation: 'getAll',
				filters: { type: 'opening_balance', startDate: '={{ $today }}', endDate: '2026-12-31' },
			}),
			timezone: 'UTC',
		});
		expect(dated.error).toBeUndefined();
		expect(server.requests[0].path).toBe('/api/v1/transactions');
		expect(server.requests[0].query).toMatch(
			/^type=opening_balance&start=\d{4}-\d\d-\d\d&end=2026-12-31&limit=50&page=1$/,
		);

		const limit = await runNode(
			setup({
				operation: 'getAll',
				filterBy: 'budgetLimit',
				budgetId: picked('3'),
				budgetLimitId: '={{ 9 }}',
				filters: { type: 'withdrawal' },
				returnAll: true,
			}),
		);
		expect(limit.error).toBeUndefined();
		expect(server.requests[1].path).toBe('/api/v1/budgets/3/limits/9/transactions');
		expect(server.requests[1].query).toBe('type=withdrawal&limit=100&page=1');
	});

	it('Get Many of an account sends a full date range and the type both ways', async () => {
		server.setHandler(() => page([record('7', [split()])]));
		const run = await runNode({
			...setup({
				operation: 'getAll',
				filterBy: 'account',
				accountId: picked('1'),
				filters: { startDate: '={{ $today }}', endDate: '={{ $now }}' },
			}),
			timezone: 'UTC',
		});
		expect(run.error).toBeUndefined();
		expect(server.requests[0].path).toBe('/api/v1/accounts/1/transactions');
		const query = new URLSearchParams(server.requests[0].query);
		const start = query.get('start') ?? '';
		expect(start).toMatch(/^\d{4}-\d\d-\d\d$/);
		// One day: the end is its last second, or newer servers answer 422.
		expect(query.get('end')).toBe(`${start} 23:59:59`);
		expect(query.get('types')).toBe('default');
		expect(query.has('type')).toBe(false);
	});

	it('Get Many by tag encodes the name', async () => {
		server.setHandler(() => page([]));
		const run = await runNode({
			...setup({
				operation: 'getAll',
				filterBy: 'tag',
				tag: picked('={{ $json.tag }}', 'nameOrId'),
			}),
			items: [{ tag: '#vacation' }],
		});
		expect(run.error).toBeUndefined();
		expect(run.items).toEqual([]);
		expect(server.requests[0].path).toBe('/api/v1/tags/%23vacation/transactions');
	});

	it('Get pairs every split-out item with its input item', async () => {
		server.setHandler(() => ({
			body: { data: record('7', [split(), split({ transaction_journal_id: '11' })], 'Shopping') },
		}));
		const run = await runNode(
			setup({ operation: 'get', transactionId: picked('7'), options: { splitOut: true } }),
		);
		expect(run.error).toBeUndefined();
		expect(run.items).toEqual([
			{
				json: {
					transaction_id: '7',
					group_title: 'Shopping',
					transaction_journal_id: '10',
					type: 'withdrawal',
					date: '2026-01-31T09:30:00+01:00',
					amount: '12.50',
					description: 'Groceries',
				},
				pairedItem: { item: 0 },
				hasError: false,
			},
			{
				json: {
					transaction_id: '7',
					group_title: 'Shopping',
					transaction_journal_id: '11',
					type: 'withdrawal',
					date: '2026-01-31T09:30:00+01:00',
					amount: '12.50',
					description: 'Groceries',
				},
				pairedItem: { item: 0 },
				hasError: false,
			},
		]);
	});

	it('Search sends the query, and Delete reports what it did', async () => {
		server.setHandler((request) =>
			request.method === 'DELETE' ? { status: 204 } : page([record('7', [split()])]),
		);
		const found = await runNode(
			setup({ operation: 'search', query: 'category_is:"Food & Drink" amount_more:50' }),
		);
		expect(found.error).toBeUndefined();
		expect(server.requests[0].path).toBe('/api/v1/search/transactions');
		expect(server.requests[0].query).toBe(
			'query=category_is%3A%22Food%20%26%20Drink%22%20amount_more%3A50&limit=50&page=1',
		);

		const deleted = await runNode(setup({ operation: 'delete', transactionId: picked('7') }));
		expect(deleted.items).toEqual([
			{ json: { deleted: true }, pairedItem: { item: 0 }, hasError: false },
		]);
		expect(server.requests[1]).toMatchObject({ method: 'DELETE', path: '/api/v1/transactions/7' });
	});
});

describe('Transaction: account pickers inside n8n', () => {
	const accounts = () => ({ body: [{ id: '1', name: 'Checking', type: 'Asset account' }] });
	const typesOf = (index: number) => new URLSearchParams(server.requests[index].query).get('types');

	it('offer the accounts that fit the type chosen on create', async () => {
		server.setHandler(accounts);
		const parameters = { operation: 'create', type: 'deposit' };

		const source = await searchList(
			{ ...setup(parameters), pickerPath: 'parameters.source' },
			'searchSourceAccounts',
			'emp',
		);
		expect(source.error).toBeUndefined();
		expect(source.results).toEqual([{ name: 'Checking (Asset account)', value: '1' }]);
		expect(server.requests[0].path).toBe('/api/v1/autocomplete/accounts');
		expect(typesOf(0)).toBe('Revenue account,Cash account,Loan,Debt,Mortgage');

		// Inside the list of splits the type is still the one parameter above the list.
		await searchList(
			{
				...setup({ ...parameters, inputMode: 'splits' }),
				pickerPath: 'parameters.splits.split[1].destination',
			},
			'searchDestinationAccounts',
			'',
		);
		expect(typesOf(1)).toBe('Asset account,Loan,Debt,Mortgage');
	});

	it('follow the type next to them on update, and offer every account when there is none', async () => {
		server.setHandler(accounts);

		await searchList(
			{
				...setup({ operation: 'update', updateFields: { type: 'transfer' } }),
				pickerPath: 'parameters.updateFields.source',
			},
			'searchSourceAccounts',
			'',
		);
		expect(typesOf(0)).toBe('Asset account,Loan,Debt,Mortgage');

		await searchList(
			{
				...setup({
					operation: 'update',
					inputMode: 'splits',
					updateSplits: {
						split: [{ fields: { type: 'withdrawal' } }, { fields: { type: 'deposit' } }],
					},
				}),
				pickerPath: 'parameters.updateSplits.split[1].fields.destination',
			},
			'searchDestinationAccounts',
			'',
		);
		expect(typesOf(1)).toBe('Asset account,Loan,Debt,Mortgage');

		await searchList(
			{
				// The Type of Create, still held by a node that was switched to Update.
				...setup({ operation: 'update', type: 'deposit', updateFields: { description: 'x' } }),
				pickerPath: 'parameters.updateFields.source',
			},
			'searchSourceAccounts',
			'',
		);
		expect(typesOf(2)).toBeNull();
	});
});
