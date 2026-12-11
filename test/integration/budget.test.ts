import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { startMockServer } from '../support/mock-server.mjs';
import type { MockReply } from '../support/mock-server.mjs';
import { runNode } from '../support/n8n-harness.mjs';

// The Budget resource inside n8n-core's real execution context: what the node
// sends when n8n has filled in the default of every parameter that is shown,
// and evaluated the expressions.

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
	parameters: { resource: 'budget', ...parameters },
});

const picked = (value: unknown, mode = 'id') => ({ __rl: true, mode, value });

const budget = (attributes: Record<string, unknown> = {}): MockReply => ({
	body: { data: { type: 'budgets', id: '3', attributes: { name: 'Groceries', ...attributes } } },
});

const page = (...data: unknown[]): MockReply => ({
	body: { data, meta: { pagination: { current_page: 1, total_pages: 1 } } },
});

const bodyOf = (index: number) =>
	JSON.parse(server.requests[index].body) as Record<string, unknown>;

const sent = () => server.requests.map((request) => `${request.method} ${request.path}`);

describe('Budget: Create inside n8n', () => {
	it('creates a budget from a name alone', async () => {
		server.setHandler(() => budget());
		const run = await runNode(setup({ operation: 'create', name: 'Groceries' }));
		expect(run.error).toBeUndefined();
		expect(sent()).toEqual(['POST /api/v1/budgets']);
		expect(bodyOf(0)).toEqual({ name: 'Groceries' });
		expect(run.items).toEqual([
			{ json: { id: '3', name: 'Groceries' }, pairedItem: { item: 0 }, hasError: false },
		]);
	});

	it('creates an auto-budget from expressions, after it found the currency', async () => {
		server.setHandler((request) =>
			request.path.endsWith('/currencies')
				? page({ type: 'currencies', id: '8', attributes: { code: 'USD' } })
				: budget(),
		);
		const run = await runNode({
			...setup({
				operation: 'create',
				name: '={{ $json.name }}',
				additionalFields: {
					autoBudgetType: 'rollover',
					autoBudgetAmount: '={{ $json.amount }}',
					autoBudgetPeriod: 'half_year',
					autoBudgetCurrency: picked('={{ $json.currency }}', 'code'),
				},
			}),
			items: [{ name: 'Travel', amount: 250.5, currency: 'USD' }],
		});
		expect(run.error).toBeUndefined();
		expect(sent()).toEqual(['GET /api/v1/currencies', 'POST /api/v1/budgets']);
		expect(bodyOf(1)).toEqual({
			name: 'Travel',
			auto_budget_type: 'rollover',
			auto_budget_amount: '250.5',
			auto_budget_period: 'half_year',
			auto_budget_currency_code: 'USD',
		});
	});

	it('creates one budget per item, and none for an item it refuses', async () => {
		server.setHandler(() => budget());
		const run = await runNode({
			...setup({
				operation: 'create',
				name: '={{ $json.name }}',
				additionalFields: { autoBudgetAmount: '={{ $json.amount }}' },
			}),
			items: [{ name: 'Plain' }, { name: 'Partial', amount: 10 }],
			onError: 'continueRegularOutput',
		});
		expect(run.error).toBeUndefined();
		// The first item has no amount, so its budget has no auto-budget part at all.
		expect(sent()).toEqual(['POST /api/v1/budgets']);
		expect(bodyOf(0)).toEqual({ name: 'Plain' });
		expect(run.items?.map((item) => item.json)).toEqual([
			{ id: '3', name: 'Groceries' },
			{ error: "'Auto-Budget Type' is required with 'Auto-Budget Amount'" },
		]);
	});
});

describe('Budget: reading and updating inside n8n', () => {
	it('Get and Get Many send the two dates of an expression as plain dates', async () => {
		server.setHandler((request) => (request.path.endsWith('/budgets') ? page() : budget()));
		const dates = { startDate: '={{ $json.from }}', endDate: '={{ $json.until }}' };
		const items = [{ from: '2026-03-01T00:00:00', until: '2026-03-31T00:00:00' }];

		const one = await runNode({
			...setup({ operation: 'get', budgetId: picked('3'), options: dates }),
			items,
		});
		expect(one.error).toBeUndefined();
		expect(server.requests[0].path).toBe('/api/v1/budgets/3');
		expect(server.requests[0].query).toBe('start=2026-03-01&end=2026-03-31');

		const many = await runNode({ ...setup({ operation: 'getAll', options: dates }), items });
		expect(many.error).toBeUndefined();
		expect(server.requests[1].query).toBe('start=2026-03-01&end=2026-03-31&limit=50&page=1');

		const plain = await runNode(setup({ operation: 'getAll' }));
		expect(plain.error).toBeUndefined();
		expect(server.requests[2].query).toBe('limit=50&page=1');
	});

	it('Update sends only what was added', async () => {
		server.setHandler(() => budget());
		const run = await runNode(
			setup({
				operation: 'update',
				budgetId: picked('3'),
				updateFields: { notes: '', active: false },
			}),
		);
		expect(run.error).toBeUndefined();
		expect(sent()).toEqual(['PUT /api/v1/budgets/3']);
		expect(bodyOf(0)).toEqual({ notes: null, active: false });
	});

	it('Update reads the auto-budget when only a part of it changes', async () => {
		server.setHandler(() =>
			budget({
				auto_budget_type: 'reset',
				auto_budget_amount: '100',
				auto_budget_period: 'monthly',
			}),
		);
		// The period was added and not touched: n8n hands its default over.
		const run = await runNode(
			setup({
				operation: 'update',
				budgetId: picked('3'),
				updateFields: { autoBudgetPeriod: 'monthly' },
			}),
		);
		expect(run.error).toBeUndefined();
		expect(sent()).toEqual(['GET /api/v1/budgets/3', 'PUT /api/v1/budgets/3']);
		expect(bodyOf(1)).toEqual({
			auto_budget_type: 'reset',
			auto_budget_amount: '100',
			auto_budget_period: 'monthly',
		});
	});

	it('Update removes an auto-budget without reading it', async () => {
		server.setHandler(() => budget());
		const run = await runNode(
			setup({
				operation: 'update',
				budgetId: picked('3'),
				updateFields: { autoBudgetType: 'none' },
			}),
		);
		expect(run.error).toBeUndefined();
		expect(sent()).toEqual(['PUT /api/v1/budgets/3']);
		expect(bodyOf(0)).toEqual({ auto_budget_type: 'none', auto_budget_amount: '1' });
	});
});
