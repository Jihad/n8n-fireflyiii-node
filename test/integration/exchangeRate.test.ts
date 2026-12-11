import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { startMockServer } from '../support/mock-server.mjs';
import type { MockReply } from '../support/mock-server.mjs';
import { runNode, searchList } from '../support/n8n-harness.mjs';

// The Exchange Rate resource inside n8n-core's real execution context: the
// defaults n8n fills in for the selectors, and the pickers inside the list of
// Set Many.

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
	parameters: { resource: 'exchangeRate', ...parameters },
});

const picked = (value: unknown, mode = 'code') => ({ __rl: true, mode, value });

const rate = (id: string, to: string) => ({
	type: 'currency_exchange_rates',
	id,
	attributes: { from_currency_code: 'EUR', to_currency_code: to, rate: '1.5' },
});

const page = (...data: unknown[]): MockReply => ({
	body: { data, meta: { pagination: { current_page: 1, total_pages: 1 } } },
});

const sent = () => server.requests.map((request) => `${request.method} ${request.path}`);

describe('Exchange Rate: the selectors inside n8n', () => {
	it('lists every rate when no filter was chosen', async () => {
		server.setHandler(() => page(rate('1', 'USD')));
		const run = await runNode(setup({ operation: 'getAll' }));
		expect(run.error).toBeUndefined();
		expect(sent()).toEqual(['GET /api/v1/exchange-rates']);
	});

	it('deletes one rate by its ID when no mode was chosen', async () => {
		server.setHandler(() => ({ status: 204 }));
		const run = await runNode({
			...setup({ operation: 'delete', exchangeRateId: '={{ $json.id }}' }),
			items: [{ id: 31 }],
		});
		expect(run.error).toBeUndefined();
		expect(sent()).toEqual(['DELETE /api/v1/exchange-rates/31']);
		expect(run.items?.map((item) => item.json)).toEqual([{ deleted: true }]);
	});
});

describe('Exchange Rate: Set Many inside n8n', () => {
	it('reads the pickers inside the list, with expressions, on one day', async () => {
		server.setHandler(() => page(rate('1', 'USD'), rate('2', 'GBP')));
		const run = await runNode({
			...setup({
				operation: 'setMany',
				fromCurrency: picked('EUR', 'list'),
				date: '={{ $json.day }}',
				ratesByCurrency: {
					rates: [
						{ currency: picked('={{ $json.first }}'), rate: '={{ $json.firstRate }}' },
						{ currency: picked('GBP', 'list'), rate: '0.85' },
					],
				},
			}),
			items: [{ day: '2026-03-01T10:00:00', first: 'USD', firstRate: 1.08 }],
		});
		expect(run.error).toBeUndefined();
		expect(sent()).toEqual(['POST /api/v1/exchange-rates/by-date/2026-03-01']);
		expect(JSON.parse(server.requests[0].body)).toEqual({
			from: 'EUR',
			rates: { USD: '1.08', GBP: '0.85' },
		});
		expect(run.items?.map((item) => item.json.id)).toEqual(['1', '2']);
	});

	it('searches currencies for a picker inside the list', async () => {
		server.setHandler(() => ({ body: [{ id: '8', name: 'US dollar', code: 'USD' }] }));
		const found = await searchList(
			{
				...setup({ operation: 'setMany', ratesByCurrency: { rates: [{}] } }),
				pickerPath: 'parameters.ratesByCurrency.rates[0].currency',
			},
			'searchCurrencies',
			'dollar',
		);
		expect(found.error).toBeUndefined();
		expect(found.results).toEqual([{ name: 'US dollar (USD)', value: 'USD' }]);
		expect(server.requests[0].path).toBe('/api/v1/autocomplete/currencies');
	});
});
