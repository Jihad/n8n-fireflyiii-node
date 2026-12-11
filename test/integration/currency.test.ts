import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { startMockServer } from '../support/mock-server.mjs';
import type { MockReply } from '../support/mock-server.mjs';
import { runNode } from '../support/n8n-harness.mjs';

// The Currency resource inside n8n-core's real execution context: what the
// node sends when n8n has filled in the default of every parameter that is
// shown, and how a refusal without a message reaches the user.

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
	parameters: { resource: 'currency', ...parameters },
});

const picked = (value: unknown, mode = 'code') => ({ __rl: true, mode, value });

const currency = (code: string): MockReply => ({
	body: {
		data: { type: 'currencies', id: '1', attributes: { code, name: 'Euro', primary: true } },
	},
});

const sent = () => server.requests.map((request) => `${request.method} ${request.path}`);

describe('Currency: Get inside n8n', () => {
	it('gets the currency an expression names, when nothing else was chosen', async () => {
		server.setHandler(() => currency('EUR'));
		const run = await runNode({
			...setup({ operation: 'get', currencyCode: picked('={{ $json.code }}') }),
			items: [{ code: 'EUR' }],
		});
		expect(run.error).toBeUndefined();
		expect(sent()).toEqual(['GET /api/v1/currencies/EUR']);
		expect(run.items?.map((item) => item.json)).toEqual([
			{ id: '1', code: 'EUR', name: 'Euro', primary: true },
		]);
	});

	it('gets the primary currency without reading the picker it hides', async () => {
		server.setHandler(() => currency('EUR'));
		const run = await runNode(setup({ operation: 'get', currencyChoice: 'primary' }));
		expect(run.error).toBeUndefined();
		expect(sent()).toEqual(['GET /api/v1/currencies/primary']);
	});
});

describe('Currency: Update inside n8n', () => {
	it('explains the empty 409 Firefly III answers to a currency it will not disable', async () => {
		server.setHandler(() => ({ status: 409, body: [] }));
		const run = await runNode(
			setup({
				operation: 'update',
				currencyCode: picked('EUR'),
				updateFields: { enabled: false },
			}),
		);
		expect(sent()).toEqual(['PUT /api/v1/currencies/EUR']);
		expect(JSON.parse(server.requests[0].body)).toEqual({ enabled: false });
		expect(run.error).toMatchObject({
			message: 'Firefly III refused to disable the currency (HTTP 409)',
			httpCode: '409',
			itemIndex: 0,
		});
	});

	it('hands the refusal to the error output when the node is set to continue', async () => {
		server.setHandler(() => ({ status: 409, body: [] }));
		const run = await runNode({
			...setup({
				operation: 'update',
				currencyCode: picked('={{ $json.code }}'),
				updateFields: { enabled: false },
			}),
			items: [{ code: 'EUR' }],
			onError: 'continueErrorOutput',
		});
		expect(run.error).toBeUndefined();
		expect(run.items?.map((item) => item.json)).toEqual([
			{ error: 'Firefly III refused to disable the currency (HTTP 409)' },
		]);
	});
});

describe('Currency: Delete inside n8n', () => {
	it('looks for exchange rates of the currency before it deletes it', async () => {
		server.setHandler((request) =>
			request.method === 'GET'
				? { body: { data: [], meta: { pagination: { current_page: 1, total_pages: 1 } } } }
				: { status: 204 },
		);
		const run = await runNode(setup({ operation: 'delete', currencyCode: picked('T4A') }));
		expect(run.error).toBeUndefined();
		expect(sent()).toEqual([
			'GET /api/v1/currencies/T4A',
			'GET /api/v1/exchange-rates',
			'DELETE /api/v1/currencies/T4A',
		]);
		expect(run.items?.map((item) => item.json)).toEqual([{ deleted: true }]);
	});
});
