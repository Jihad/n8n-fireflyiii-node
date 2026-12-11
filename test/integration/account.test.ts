import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { startMockServer } from '../support/mock-server.mjs';
import type { MockReply } from '../support/mock-server.mjs';
import { runNode } from '../support/n8n-harness.mjs';

// The Account resource inside n8n-core's real execution context: what the node
// sends when n8n has filled in the default of every parameter that is shown.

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
	parameters: { resource: 'account', ...parameters },
});

const picked = (value: unknown, mode = 'id') => ({ __rl: true, mode, value });

const account = (attributes: Record<string, unknown> = {}): MockReply => ({
	body: { data: { type: 'accounts', id: '7', attributes: { name: 'Checking', ...attributes } } },
});

const bodyOf = (index: number) =>
	JSON.parse(server.requests[index].body) as Record<string, unknown>;

describe('Account: Create inside n8n', () => {
	it('creates an asset account from a name alone', async () => {
		server.setHandler(() => account());
		const run = await runNode(setup({ operation: 'create', name: 'Checking' }));
		expect(run.error).toBeUndefined();
		expect(server.requests[0]).toMatchObject({ method: 'POST', path: '/api/v1/accounts' });
		expect(bodyOf(0)).toEqual({ name: 'Checking', type: 'asset', account_role: 'defaultAsset' });
		expect(run.items).toEqual([
			{ json: { id: '7', name: 'Checking' }, pairedItem: { item: 0 }, hasError: false },
		]);
	});

	it('sends no interest period for a liability without interest', async () => {
		server.setHandler(() => account());
		// The period has a default, which n8n hands over although nobody chose it.
		const plain = await runNode(
			setup({ operation: 'create', name: 'Owed by Sam', accountType: 'liability' }),
		);
		expect(plain.error).toBeUndefined();
		expect(bodyOf(0)).toEqual({
			name: 'Owed by Sam',
			type: 'liability',
			liability_type: 'loan',
			liability_direction: 'debit',
		});

		const withInterest = await runNode({
			...setup({
				operation: 'create',
				name: 'Car loan',
				accountType: 'liability',
				interest: '={{ $json.rate }}',
			}),
			items: [{ rate: 5.3 }],
		});
		expect(withInterest.error).toBeUndefined();
		expect(bodyOf(1)).toMatchObject({ interest: '5.3', interest_period: 'monthly' });
	});

	it('is not misled by the Type a node held as a transaction node', async () => {
		server.setHandler(() => account());
		// n8n keeps the value of a parameter that the new resource does not have.
		const run = await runNode(setup({ operation: 'create', name: 'Checking', type: 'withdrawal' }));
		expect(run.error).toBeUndefined();
		expect(bodyOf(0)).toMatchObject({ type: 'asset' });
	});
});

describe('Account: reading and updating inside n8n', () => {
	it('Get Many and Search send their defaults and their own type filter', async () => {
		server.setHandler(() => ({
			body: { data: [], meta: { pagination: { current_page: 1, total_pages: 1 } } },
		}));
		const many = await runNode({
			...setup({
				operation: 'getAll',
				filters: { typeFilter: 'liabilities', balanceDate: '={{ $json.day }}' },
			}),
			items: [{ day: '2026-12-31' }],
		});
		expect(many.error).toBeUndefined();
		expect(server.requests[0].query).toBe('type=liabilities&date=2026-12-31&limit=50&page=1');

		const found = await runNode(setup({ operation: 'search', query: 'check' }));
		expect(found.error).toBeUndefined();
		expect(server.requests[1].path).toBe('/api/v1/search/accounts');
		expect(server.requests[1].query).toBe('query=check&field=all&type=all');
	});

	it('Update sends only what was added, and the direction a liability needs', async () => {
		server.setHandler(() => account({ liability_direction: 'credit' }));
		const cleared = await runNode(
			setup({
				operation: 'update',
				accountId: picked('7'),
				updateFields: { notes: '', currency: picked('EUR', 'code') },
			}),
		);
		expect(cleared.error).toBeUndefined();
		expect(server.requests.map((request) => request.method)).toEqual(['PUT']);
		expect(bodyOf(0)).toEqual({ notes: null, currency_code: 'EUR' });

		server.reset();
		server.setHandler(() => account({ liability_direction: 'credit' }));
		const balance = await runNode(
			setup({
				operation: 'update',
				accountId: picked('7'),
				updateFields: { openingBalance: 500, openingBalanceDate: '2026-01-01T00:00:00' },
			}),
		);
		expect(balance.error).toBeUndefined();
		expect(server.requests.map((request) => request.method)).toEqual(['GET', 'PUT']);
		expect(bodyOf(1)).toEqual({
			opening_balance: '500',
			opening_balance_date: '2026-01-01',
			liability_direction: 'credit',
		});
	});
});
