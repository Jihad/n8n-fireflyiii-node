import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { startMockServer } from '../support/mock-server.mjs';
import type { MockReply } from '../support/mock-server.mjs';
import { runNode } from '../support/n8n-harness.mjs';

// Report inside n8n-core's real execution context: how n8n stores the file of
// an export, and what the node sends when n8n has filled in the default of
// every parameter that is shown and dropped the ones that are not.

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
	parameters,
});

// Text with a character of two bytes, and a note of two lines.
const csv = 'user_id,name,notes\n1,"Café","first\nsecond"\n1,"Rent",\n';
const download = (text = csv): MockReply => ({
	body: Buffer.from(text, 'utf8'),
	headers: {
		'content-type': 'application/octet-stream',
		'content-disposition': 'attachment; filename=2026-12-11-14-14-31-export-accounts.csv',
	},
});
const loginPage: MockReply = {
	body: '<!DOCTYPE html><html><body><form>Sign in</form></body></html>',
	headers: { 'content-type': 'text/html; charset=UTF-8' },
};

describe('Report: Export Data inside n8n', () => {
	it('returns the export as a CSV file in the binary field "data"', async () => {
		server.setHandler(() => download());
		const run = await runNode(
			setup({ resource: 'report', operation: 'exportData', dataToExport: 'accounts' }),
		);

		expect(run.error).toBeUndefined();
		expect(server.requests).toHaveLength(1);
		expect(server.requests[0]).toMatchObject({
			method: 'GET',
			path: '/api/v1/data/export/accounts',
			query: '',
		});
		expect(server.requests[0].headers).toMatchObject({
			authorization: 'Bearer tok',
			accept: 'application/json',
		});

		expect(run.items).toHaveLength(1);
		const [item] = run.items ?? [];
		expect(item.json).toEqual({
			exported: 'accounts',
			fileName: '2026-12-11-14-14-31-export-accounts.csv',
			mimeType: 'text/csv',
			size: Buffer.byteLength(csv),
			rows: 2,
		});
		expect(item.pairedItem).toEqual({ item: 0 });
		// What n8n stored: a CSV file that the editor shows as a table to download.
		expect(Object.keys(item.files ?? {})).toEqual(['data']);
		expect(item.files?.data).toMatchObject({
			mimeType: 'text/csv',
			fileName: '2026-12-11-14-14-31-export-accounts.csv',
			fileExtension: 'csv',
		});
		expect(item.files?.data.content.toString('utf8')).toBe(csv);
	});

	it('exports the transactions of the range and the accounts of each item', async () => {
		server.setHandler(() => download('id\n'));
		const run = await runNode({
			...setup({
				resource: 'report',
				operation: 'exportData',
				// The default of Data to Export is Transactions.
				filters: {
					accountIds: '={{ $json.accounts }}',
					startDate: '={{ $json.from }}',
					endDate: '={{ $now }}',
				},
				options: { binaryPropertyName: '={{ $json.field }}' },
			}),
			items: [
				{ accounts: [1, 4], from: '2026-01-01', field: 'export' },
				{ accounts: '7', from: '2026-02-01', field: 'csv' },
			],
			timezone: 'UTC',
		});

		expect(run.error).toBeUndefined();
		expect(server.requests.map((request) => request.path)).toEqual([
			'/api/v1/data/export/transactions',
			'/api/v1/data/export/transactions',
		]);
		expect(server.requests[0].query).toMatch(
			/^start=2026-01-01&end=\d{4}-\d\d-\d\d&accounts=1%2C4$/,
		);
		expect(server.requests[1].query).toMatch(/^start=2026-02-01&end=\d{4}-\d\d-\d\d&accounts=7$/);
		expect(run.items?.map((item) => [Object.keys(item.files ?? {}), item.pairedItem])).toEqual([
			[['export'], { item: 0 }],
			[['csv'], { item: 1 }],
		]);
	});

	it('does not send the filters of transactions with another export', async () => {
		server.setHandler(() => download());
		const run = await runNode(
			setup({
				resource: 'report',
				operation: 'exportData',
				dataToExport: 'tags',
				filters: { accountIds: '1', startDate: '2026-01-01' },
			}),
		);
		expect(run.error).toBeUndefined();
		expect(server.requests[0]).toMatchObject({ path: '/api/v1/data/export/tags', query: '' });
	});

	it('fails on a login page instead of returning it as the export', async () => {
		server.setHandler(() => loginPage);
		const run = await runNode(
			setup({ resource: 'report', operation: 'exportData', dataToExport: 'accounts' }),
		);
		expect(run.items).toBeUndefined();
		expect(run.error).toMatchObject({
			name: 'NodeApiError',
			message: 'Firefly III did not answer with a file',
			httpCode: '200',
			itemIndex: 0,
		});
	});

	it.each(['continueRegularOutput', 'continueErrorOutput'] as const)(
		'returns an error item without a file and carries on with onError "%s"',
		async (onError) => {
			server.setHandler((request) =>
				request.headers['x-trace-id'] === '123e4567-e89b-12d3-a456-426614174000'
					? { status: 500, body: { message: 'Internal Firefly III Exception.' } }
					: download(),
			);
			const run = await runNode({
				...setup({
					resource: 'report',
					operation: 'exportData',
					dataToExport: 'accounts',
					options: { traceId: '={{ $json.trace }}' },
				}),
				items: [{ trace: '' }, { trace: '123e4567-e89b-12d3-a456-426614174000' }, { trace: 'x' }],
				onError,
			});
			expect(run.error).toBeUndefined();
			expect(run.items).toHaveLength(3);
			expect(run.items?.[0].json).toMatchObject({ exported: 'accounts', rows: 2 });
			expect(run.items?.[0].files?.data.fileName).toContain('export-accounts.csv');
			expect(run.items?.[1]).toEqual({
				json: { error: 'Internal Firefly III Exception.' },
				pairedItem: { item: 1 },
				hasError: false,
			});
			expect(run.items?.[2]).toEqual({
				json: { error: '\'Trace ID\' must be a UUID, but got "x"' },
				pairedItem: { item: 2 },
				hasError: false,
			});
		},
	);
});

describe('Report: Get Insight inside n8n', () => {
	const row = {
		id: '1',
		name: 'Groceries',
		difference: '-10.000000000000',
		difference_float: -10,
		currency_id: '1',
		currency_code: 'EUR',
	};

	it('asks for expenses per category by default, with dates from expressions', async () => {
		server.setHandler(() => ({ body: [row, { ...row, id: '2', name: 'Rent' }] }));
		const run = await runNode({
			...setup({
				resource: 'report',
				operation: 'getInsight',
				startDate: '={{ $today.startOf("year") }}',
				endDate: '={{ $now }}',
			}),
			timezone: 'UTC',
		});

		expect(run.error).toBeUndefined();
		expect(server.requests).toHaveLength(1);
		expect(server.requests[0].path).toBe('/api/v1/insight/expense/category');
		expect(server.requests[0].query).toMatch(/^start=\d{4}-01-01&end=\d{4}-\d\d-\d\d$/);
		expect(run.items).toEqual([
			{ json: row, pairedItem: { item: 0 }, hasError: false },
			{ json: { ...row, id: '2', name: 'Rent' }, pairedItem: { item: 0 }, hasError: false },
		]);
	});

	it('sends the filters of the chosen insight, and none left over from another', async () => {
		server.setHandler(() => ({ body: [] }));
		const run = await runNode({
			...setup({
				resource: 'report',
				operation: 'getInsight',
				insightScope: 'income',
				// Left over from an insight into expenses.
				expenseGroupBy: 'bill',
				incomeGroupBy: 'tag',
				startDate: '2026-02-01',
				endDate: '2026-02-28',
				filters: {
					accountIds: '={{ $json.accounts }}',
					billIds: '9',
					tagIds: '={{ $json.tags }}',
				},
			}),
			items: [
				{ accounts: [1, 4], tags: '2' },
				{ accounts: '', tags: [3, 5] },
			],
		});

		expect(run.error).toBeUndefined();
		expect(run.items).toEqual([]);
		expect(server.requests.map((request) => request.path)).toEqual([
			'/api/v1/insight/income/tag',
			'/api/v1/insight/income/tag',
		]);
		expect(server.requests[0].query).toBe(
			'start=2026-02-01&end=2026-02-28&accounts%5B%5D=1&accounts%5B%5D=4&tags%5B%5D=2',
		);
		expect(server.requests[1].query).toBe(
			'start=2026-02-01&end=2026-02-28&tags%5B%5D=3&tags%5B%5D=5',
		);
	});

	it('refuses a tag given by name, on the item that has it', async () => {
		server.setHandler(() => ({ body: [row] }));
		const run = await runNode({
			...setup({
				resource: 'report',
				operation: 'getInsight',
				expenseGroupBy: 'tag',
				startDate: '2026-02-01',
				endDate: '2026-02-28',
				filters: { tagIds: '={{ $json.tags }}' },
			}),
			items: [{ tags: '2' }, { tags: 'groceries' }],
			onError: 'continueRegularOutput',
		});
		expect(run.error).toBeUndefined();
		expect(run.items).toEqual([
			{ json: row, pairedItem: { item: 0 }, hasError: false },
			{
				json: {
					error: '\'Tag IDs\' must be IDs separated by commas, such as 1,4, but got "groceries"',
				},
				pairedItem: { item: 1 },
				hasError: false,
			},
		]);
		expect(server.requests).toHaveLength(1);
	});

	it('says which date is missing', async () => {
		const run = await runNode(
			setup({ resource: 'report', operation: 'getInsight', startDate: '2026-02-01' }),
		);
		expect(run.error).toMatchObject({
			name: 'NodeOperationError',
			message: "'End Date' is required",
			itemIndex: 0,
		});
		expect(server.requests).toHaveLength(0);
	});
});

describe('Report: Get Summary inside n8n', () => {
	const figure = (key: string, code: string) => ({
		key,
		title: key,
		monetary_value: '-3.000000000000',
		currency_id: code === 'EUR' ? '1' : '12',
		currency_code: code,
		value_parsed: '-3.00',
	});
	const figures = {
		'balance-in-EUR': figure('balance-in-EUR', 'EUR'),
		'net-worth-in-EUR': figure('net-worth-in-EUR', 'EUR'),
		'balance-in-USD': figure('balance-in-USD', 'USD'),
	};

	it('returns the figures as one item, with dates from expressions', async () => {
		server.setHandler(() => ({ body: figures }));
		const run = await runNode({
			...setup({
				resource: 'report',
				operation: 'getSummary',
				startDate: '={{ $today.startOf("year") }}',
				endDate: '={{ $now }}',
			}),
			timezone: 'UTC',
		});

		expect(run.error).toBeUndefined();
		expect(server.requests).toHaveLength(1);
		expect(server.requests[0].path).toBe('/api/v1/summary/basic');
		expect(server.requests[0].query).toMatch(/^start=\d{4}-01-01&end=\d{4}-\d\d-\d\d/);
		expect(run.items).toEqual([{ json: figures, pairedItem: { item: 0 }, hasError: false }]);
	});

	it('narrows the figures to the currency of each item', async () => {
		server.setHandler(() => ({ body: figures }));
		const run = await runNode({
			...setup({
				resource: 'report',
				operation: 'getSummary',
				startDate: '2026-02-01',
				endDate: '2026-02-01',
				options: { currency: { __rl: true, mode: 'code', value: '={{ $json.code }}' } },
			}),
			items: [{ code: 'USD' }, { code: '' }],
		});

		expect(run.error).toBeUndefined();
		expect(server.requests.map((request) => request.query)).toEqual([
			'start=2026-02-01&end=2026-02-01%2023%3A59%3A59&currency_code=USD',
			'start=2026-02-01&end=2026-02-01%2023%3A59%3A59',
		]);
		expect(run.items).toEqual([
			{
				json: { 'balance-in-USD': figures['balance-in-USD'] },
				pairedItem: { item: 0 },
				hasError: false,
			},
			{ json: figures, pairedItem: { item: 1 }, hasError: false },
		]);
	});
});

describe('Report: Get Chart inside n8n', () => {
	const set = {
		label: 'Checking',
		currency_code: 'EUR',
		type: 'line',
		period: '1W',
		entries: { '2026-02-01T00:00:00+00:00': '10.00', '2026-02-08T00:00:00+00:00': '12.50' },
	};

	it('asks for the account balances by default, and returns one item per set', async () => {
		server.setHandler(() => ({ body: [set, { ...set, label: 'Savings' }] }));
		const run = await runNode(
			setup({
				resource: 'report',
				operation: 'getChart',
				startDate: '2026-02-01',
				endDate: '2026-02-28',
				options: { accountIds: '={{ [1, 4] }}', chartPeriod: '1W' },
			}),
		);

		expect(run.error).toBeUndefined();
		expect(server.requests).toHaveLength(1);
		expect(server.requests[0].path).toBe('/api/v1/chart/account/overview');
		expect(server.requests[0].query).toBe(
			'start=2026-02-01&end=2026-02-28&accounts%5B%5D=1&accounts%5B%5D=4&period=1W',
		);
		expect(run.items).toEqual([
			{ json: set, pairedItem: { item: 0 }, hasError: false },
			{ json: { ...set, label: 'Savings' }, pairedItem: { item: 0 }, hasError: false },
		]);
	});

	it('sends a chart of categories nothing that is left over from a chart of accounts', async () => {
		server.setHandler(() => ({ body: [] }));
		const run = await runNode(
			setup({
				resource: 'report',
				operation: 'getChart',
				chart: 'categories',
				startDate: '2026-02-01',
				endDate: '2026-02-28',
				options: { accountIds: '1', preselectedAccounts: 'assets', chartPeriod: '1W' },
			}),
		);

		expect(run.error).toBeUndefined();
		expect(run.items).toEqual([]);
		expect(server.requests[0].path).toBe('/api/v1/chart/category/overview');
		expect(server.requests[0].query).toBe('start=2026-02-01&end=2026-02-28');
	});

	it('refuses accounts given in two ways, on the item that has both', async () => {
		server.setHandler(() => ({ body: [set] }));
		const run = await runNode({
			...setup({
				resource: 'report',
				operation: 'getChart',
				chart: 'earnedAndSpent',
				startDate: '2026-02-01',
				endDate: '2026-02-28',
				options: { accountIds: '={{ $json.accounts }}', preselectedAccounts: 'assets' },
			}),
			items: [{ accounts: '' }, { accounts: '3' }],
			onError: 'continueRegularOutput',
		});

		expect(run.error).toBeUndefined();
		expect(run.items).toEqual([
			{ json: set, pairedItem: { item: 0 }, hasError: false },
			{
				json: { error: "'Account IDs' and 'Accounts to Include' cannot be used together" },
				pairedItem: { item: 1 },
				hasError: false,
			},
		]);
		expect(server.requests.map((request) => `${request.path}?${request.query}`)).toEqual([
			'/api/v1/chart/balance/balance?start=2026-02-01&end=2026-02-28&preselected=assets',
		]);
	});
});
