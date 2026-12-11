import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { startMockServer } from '../support/mock-server.mjs';
import type { MockReply } from '../support/mock-server.mjs';
import { runNode } from '../support/n8n-harness.mjs';

// The Budget Limit resource inside n8n-core's real execution context: what the
// node sends when n8n has filled in the default of every parameter that is
// shown, and evaluated the expressions.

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
	parameters: { resource: 'budgetLimit', ...parameters },
});

const picked = (value: unknown, mode = 'id') => ({ __rl: true, mode, value });

const limit = (attributes: Record<string, unknown> = {}): MockReply => ({
	body: {
		data: {
			type: 'budget_limits',
			id: '9',
			attributes: {
				start: '2026-03-01T00:00:00+00:00',
				end: '2026-03-31T23:59:59+00:00',
				amount: '250',
				...attributes,
			},
		},
	},
});

const page = (...data: unknown[]): MockReply => ({
	body: { data, meta: { pagination: { current_page: 1, total_pages: 1 } } },
});

const bodyOf = (index: number) =>
	JSON.parse(server.requests[index].body) as Record<string, unknown>;

const sent = () => server.requests.map((request) => `${request.method} ${request.path}`);

describe('Budget Limit: Create inside n8n', () => {
	it('creates a limit from expressions, with its dates as plain dates', async () => {
		server.setHandler(() => limit());
		const run = await runNode({
			...setup({
				operation: 'create',
				budgetId: picked('={{ $json.budget }}'),
				amount: '={{ $json.amount }}',
				startDate: '={{ $json.from }}',
				endDate: '={{ $json.until }}',
			}),
			items: [{ budget: 3, amount: 250.5, from: '2026-03-01T00:00:00', until: '2026-03-31' }],
		});
		expect(run.error).toBeUndefined();
		expect(sent()).toEqual(['POST /api/v1/budgets/3/limits']);
		expect(bodyOf(0)).toEqual({ amount: '250.5', start: '2026-03-01', end: '2026-03-31' });
		expect(run.items).toEqual([
			{
				json: {
					id: '9',
					start: '2026-03-01T00:00:00+00:00',
					end: '2026-03-31T23:59:59+00:00',
					amount: '250',
				},
				pairedItem: { item: 0 },
				hasError: false,
			},
		]);
	});

	it('creates one limit per item, and none for an item it refuses', async () => {
		server.setHandler(() => limit());
		const run = await runNode({
			...setup({
				operation: 'create',
				budgetId: picked('3'),
				amount: '={{ $json.amount }}',
				startDate: '2026-03-01',
				endDate: '2026-03-31',
				additionalFields: { currency: picked('USD', 'code') },
			}),
			items: [{ amount: 10 }, { amount: 'a lot' }],
			onError: 'continueRegularOutput',
		});
		expect(run.error).toBeUndefined();
		expect(sent()).toEqual(['POST /api/v1/budgets/3/limits']);
		expect(bodyOf(0)).toEqual({
			amount: '10',
			start: '2026-03-01',
			end: '2026-03-31',
			currency_code: 'USD',
		});
		expect(run.items?.map((item) => item.json)).toEqual([
			{
				id: '9',
				start: '2026-03-01T00:00:00+00:00',
				end: '2026-03-31T23:59:59+00:00',
				amount: '250',
			},
			{ error: 'Amount must be a number such as 12.50, but got "a lot"' },
		]);
	});
});

describe('Budget Limit: Get Many inside n8n', () => {
	it('lists the limits of every budget when nothing was chosen', async () => {
		// n8n hands over the default of Filter By, and no budget: it is not shown.
		server.setHandler(() => page());
		const run = await runNode(setup({ operation: 'getAll' }));
		expect(run.error).toBeUndefined();
		expect(sent()).toEqual(['GET /api/v1/budget-limits']);
		expect(server.requests[0].query).toBe('start=1970-01-03&end=2038-01-16&limit=50&page=1');
	});

	it('lists the limits of one budget, with and without dates', async () => {
		server.setHandler(() => page());
		const ofBudget = { operation: 'getAll', budgetLimitFilterBy: 'budget', budgetId: picked('3') };

		const plain = await runNode(setup(ofBudget));
		expect(plain.error).toBeUndefined();
		expect(server.requests[0].path).toBe('/api/v1/budgets/3/limits');
		expect(server.requests[0].query).toBe('limit=50&page=1');

		const dated = await runNode({
			...setup({ ...ofBudget, filters: { startDate: '={{ $json.from }}' } }),
			items: [{ from: '2026-03-01T00:00:00' }],
		});
		expect(dated.error).toBeUndefined();
		expect(server.requests[1].path).toBe('/api/v1/budgets/3/limits');
		expect(server.requests[1].query).toBe('start=2026-03-01&end=2038-01-16&limit=50&page=1');
	});

	it('requires the budget once the limits of one budget are asked for', async () => {
		const run = await runNode(setup({ operation: 'getAll', budgetLimitFilterBy: 'budget' }));
		expect(run.error?.message).toBe('Budget is required');
		expect(server.requests).toEqual([]);
	});
});

describe('Budget Limit: Update and Delete inside n8n', () => {
	it('Update sends only what was added', async () => {
		server.setHandler(() => limit());
		const run = await runNode(
			setup({
				operation: 'update',
				budgetId: picked('3'),
				budgetLimitId: '9',
				updateFields: { amount: 300, notes: '' },
			}),
		);
		expect(run.error).toBeUndefined();
		expect(sent()).toEqual(['PUT /api/v1/budgets/3/limits/9']);
		expect(bodyOf(0)).toEqual({ amount: '300', notes: null });
	});

	it('Update reads the limit before it moves one of its dates', async () => {
		server.setHandler(() => limit());
		const moved = await runNode({
			...setup({
				operation: 'update',
				budgetId: picked('3'),
				budgetLimitId: '={{ $json.limit }}',
				updateFields: { endDate: '={{ $json.until }}' },
			}),
			items: [{ limit: 9, until: '2026-03-15T00:00:00' }],
		});
		expect(moved.error).toBeUndefined();
		expect(sent()).toEqual(['GET /api/v1/budgets/3/limits/9', 'PUT /api/v1/budgets/3/limits/9']);
		expect(bodyOf(1)).toEqual({ end: '2026-03-15' });
	});

	it('Update changes nothing when the new date crosses the stored one', async () => {
		server.setHandler(() => limit());
		const run = await runNode(
			setup({
				operation: 'update',
				budgetId: picked('3'),
				budgetLimitId: '9',
				updateFields: { endDate: '2026-02-01' },
			}),
		);
		expect(run.error?.message).toBe('Start Date must not be after End Date');
		expect(run.error?.description).toBe(
			'The limit would start on 2026-03-01 and end on 2026-02-01. Nothing was changed.',
		);
		expect(sent()).toEqual(['GET /api/v1/budgets/3/limits/9']);
	});

	it('Delete reports a limit that is gone', async () => {
		server.setHandler(() => ({ statusCode: 204, body: '' }));
		const run = await runNode(
			setup({ operation: 'delete', budgetId: picked('3'), budgetLimitId: '9' }),
		);
		expect(run.error).toBeUndefined();
		expect(sent()).toEqual(['DELETE /api/v1/budgets/3/limits/9']);
		expect(run.items?.map((item) => item.json)).toEqual([{ deleted: true }]);
	});
});
