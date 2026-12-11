import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { startMockServer } from '../support/mock-server.mjs';
import type { MockReply } from '../support/mock-server.mjs';
import { runNode } from '../support/n8n-harness.mjs';

// The Available Budget resource inside n8n-core's real execution context: what
// the node sends when n8n has filled in the default of every parameter that is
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
	parameters: { resource: 'availableBudget', ...parameters },
});

const available = (id: string, amount: string) => ({
	type: 'available_budgets',
	id,
	attributes: { currency_code: 'EUR', amount, spent_outside_budgets: null },
});

const page = (...data: unknown[]): MockReply => ({
	body: { data, meta: { pagination: { current_page: 1, total_pages: 1 } } },
});

const sent = () => server.requests.map((request) => `${request.method} ${request.path}`);

describe('Available Budget inside n8n', () => {
	it('Get Many lists the available budgets when nothing was filled in', async () => {
		server.setHandler(() => page(available('5', '150.00'), available('6', '80.00')));
		const run = await runNode(setup({ operation: 'getAll' }));
		expect(run.error).toBeUndefined();
		expect(sent()).toEqual(['GET /api/v1/available-budgets']);
		// No dates of its own: both versions return everything without them.
		expect(server.requests[0].query).toBe('limit=50&page=1');
		expect(run.items).toEqual([
			{
				json: { id: '5', currency_code: 'EUR', amount: '150.00' },
				pairedItem: { item: 0 },
				hasError: false,
			},
			{
				json: { id: '6', currency_code: 'EUR', amount: '80.00' },
				pairedItem: { item: 0 },
				hasError: false,
			},
		]);
	});

	it('Get Many sends the dates of an expression as a range with both ends', async () => {
		server.setHandler(() => page());
		const both = await runNode({
			...setup({
				operation: 'getAll',
				filters: { startDate: '={{ $json.from }}', endDate: '={{ $json.until }}' },
			}),
			items: [{ from: '2026-07-01T00:00:00', until: '2026-07-31T00:00:00' }],
		});
		expect(both.error).toBeUndefined();
		expect(server.requests[0].query).toBe('start=2026-07-01&end=2026-07-31&limit=50&page=1');

		const one = await runNode({
			...setup({ operation: 'getAll', filters: { startDate: '={{ $json.from }}' } }),
			items: [{ from: '2026-07-01T00:00:00' }],
		});
		expect(one.error).toBeUndefined();
		expect(server.requests[1].query).toBe('start=2026-07-01&end=2038-01-16&limit=50&page=1');
	});

	it('Get reads one available budget per item, and none for an ID it refuses', async () => {
		server.setHandler(() => ({ body: { data: available('5', '150.00') } }));
		const run = await runNode({
			...setup({ operation: 'get', availableBudgetId: '={{ $json.id }}' }),
			items: [{ id: 5 }, { id: '5/..' }],
			onError: 'continueRegularOutput',
		});
		expect(run.error).toBeUndefined();
		expect(sent()).toEqual(['GET /api/v1/available-budgets/5']);
		expect(run.items?.map((item) => item.json)).toEqual([
			{ id: '5', currency_code: 'EUR', amount: '150.00' },
			{ error: '\'Available Budget ID\' must be a whole number, but got "5/.."' },
		]);
	});
});
