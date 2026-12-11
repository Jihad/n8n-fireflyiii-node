import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { startMockServer } from '../support/mock-server.mjs';
import type { MockReply } from '../support/mock-server.mjs';
import { runNode } from '../support/n8n-harness.mjs';

// The Piggy Bank resource inside n8n-core's real execution context: what the
// node sends when n8n has filled in the default of every parameter that is
// shown, and what an expression inside the Accounts list resolves to.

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
	parameters: { resource: 'piggyBank', ...parameters },
});

const picked = (value: unknown, mode = 'id') => ({ __rl: true, mode, value });

const piggyBank = (): MockReply => ({
	body: {
		data: {
			type: 'piggy_banks',
			id: '5',
			attributes: {
				name: 'Bicycle',
				accounts: [
					{ account_id: '1', current_amount: '120.00' },
					{ account_id: '2', current_amount: '30.00' },
				],
				target_date: '2027-06-30T00:00:00+02:00',
			},
		},
	},
});
const account = (): MockReply => ({
	body: {
		data: {
			type: 'accounts',
			id: '1',
			attributes: { name: 'Savings', currency_id: '1', currency_code: 'EUR' },
		},
	},
});
const page = (): MockReply => ({
	body: { data: [], meta: { pagination: { current_page: 1, total_pages: 1 } } },
});

const calls = () => server.requests.map((request) => `${request.method} ${request.path}`);
const bodyOf = (index: number) =>
	JSON.parse(server.requests[index].body) as Record<string, unknown>;

describe('Piggy Bank inside n8n', () => {
	it('creates a piggy bank from a name and an account that expressions give', async () => {
		server.setHandler((request) => (request.method === 'GET' ? account() : piggyBank()));
		const run = await runNode({
			...setup({
				operation: 'create',
				name: '={{ $json.name }}',
				accounts: {
					account: [
						{ accountId: picked('={{ $json.account }}'), savedAmount: '={{ $json.saved }}' },
					],
				},
			}),
			items: [{ name: 'Bicycle', account: 1, saved: 12.5 }],
			timezone: 'UTC',
		});
		expect(run.error).toBeUndefined();
		// The piggy bank gets the currency of its account, which the node looks up.
		expect(calls()).toEqual(['GET /api/v1/accounts/1', 'POST /api/v1/piggy-banks']);
		expect(bodyOf(1)).toEqual({
			name: 'Bicycle',
			accounts: [{ account_id: '1', current_amount: '12.5' }],
			// Target Amount is shown and empty: no target.
			target_amount: '0',
			start_date: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) as unknown,
			transaction_currency_id: '1',
		});
		expect(run.items).toMatchObject([
			{ json: { id: '5', name: 'Bicycle' }, pairedItem: { item: 0 }, hasError: false },
		]);
	});

	it('sends an entry of Accounts without the amount its default leaves empty', async () => {
		server.setHandler((request) => (request.method === 'GET' ? account() : piggyBank()));
		const run = await runNode(
			setup({
				operation: 'create',
				name: 'Bicycle',
				// As the editor saves an entry whose Saved Amount nobody touched.
				accounts: { account: [{ accountId: picked('1', 'list') }, { accountId: picked('2') }] },
				targetAmount: '1500',
			}),
		);
		expect(run.error).toBeUndefined();
		// Only the first account is read.
		expect(calls()).toEqual(['GET /api/v1/accounts/1', 'POST /api/v1/piggy-banks']);
		expect(bodyOf(1)).toMatchObject({
			accounts: [{ account_id: '1' }, { account_id: '2' }],
			target_amount: '1500',
			transaction_currency_id: '1',
		});
	});

	it('creates nothing when the account cannot be read', async () => {
		// Without a handler the server answers 404, as Firefly III does.
		const items = [{ account: 404 }];
		const parameters = {
			operation: 'create',
			name: 'Bicycle',
			accounts: { account: [{ accountId: picked('={{ $json.account }}') }] },
		};
		const stopped = await runNode({ ...setup(parameters), items });
		expect(stopped.error).toMatchObject({ httpCode: '404', itemIndex: 0 });
		expect(calls()).toEqual(['GET /api/v1/accounts/404']);

		const carriedOn = await runNode({
			...setup(parameters),
			items,
			onError: 'continueRegularOutput',
		});
		expect(carriedOn.error).toBeUndefined();
		expect(carriedOn.items).toEqual([
			{ json: { error: 'Resource not found' }, pairedItem: { item: 0 }, hasError: false },
		]);
		expect(server.requests.map((request) => request.method)).toEqual(['GET', 'GET']);
	});

	it('updates with the accounts of the piggy bank when none are listed', async () => {
		server.setHandler(piggyBank);
		const run = await runNode({
			...setup({
				operation: 'update',
				piggyBankId: picked('={{ $json.id }}'),
				updateFields: { startDate: '={{ $json.start }}', notes: '' },
			}),
			items: [{ id: 5, start: '2026-02-01' }],
		});
		expect(run.error).toBeUndefined();
		expect(calls()).toEqual(['GET /api/v1/piggy-banks/5', 'PUT /api/v1/piggy-banks/5']);
		// Order has a default, which is not sent because nobody added the field.
		expect(bodyOf(1)).toEqual({
			notes: null,
			start_date: '2026-02-01',
			// What the piggy bank has, in the form older versions take.
			target_date: '2027-06-30',
			accounts: [{ account_id: '1' }, { account_id: '2' }],
		});
	});

	it('updates with the Accounts list of Update Fields, pickers and expressions resolved', async () => {
		server.setHandler(piggyBank);
		const run = await runNode({
			...setup({
				operation: 'update',
				piggyBankId: picked('5', 'list'),
				updateFields: {
					objectGroup: picked(''),
					accounts: {
						account: [
							{ accountId: picked('={{ $json.account }}'), savedAmount: '={{ $json.saved }}' },
							{ accountId: picked('2', 'list'), savedAmount: '' },
						],
					},
				},
			}),
			items: [{ account: '1', saved: '200' }],
		});
		expect(run.error).toBeUndefined();
		expect(calls()).toEqual(['PUT /api/v1/piggy-banks/5']);
		// null must reach the server as null, not as a missing key.
		expect(server.requests[0].body).toBe(
			'{"object_group_title":null,"accounts":[{"account_id":"1","current_amount":"200"},{"account_id":"2"}]}',
		);
	});

	it('lists piggy banks, all of them or those of an account', async () => {
		server.setHandler(page);
		// Get Many is the default operation. The Filter By of another resource,
		// left over in the node, is not a parameter here.
		const plain = await runNode(setup({ filterBy: 'account', billFilterBy: 'objectGroup' }));
		expect(plain.error).toBeUndefined();
		expect(server.requests[0]).toMatchObject({
			method: 'GET',
			path: '/api/v1/piggy-banks',
			query: 'limit=50&page=1',
		});

		const ofAccount = await runNode({
			...setup({
				operation: 'getAll',
				piggyBankFilterBy: 'account',
				accountId: picked('={{ $json.account }}'),
				returnAll: true,
			}),
			items: [{ account: 1 }],
		});
		expect(ofAccount.error).toBeUndefined();
		expect(server.requests[1]).toMatchObject({
			path: '/api/v1/accounts/1/piggy-banks',
			query: 'limit=100&page=1',
		});
	});

	it('lists the events of a piggy bank by default, or those of a transaction', async () => {
		server.setHandler(page);
		const ofPiggyBank = await runNode(setup({ operation: 'getEvents', piggyBankId: picked('5') }));
		expect(ofPiggyBank.error).toBeUndefined();
		expect(server.requests[0].path).toBe('/api/v1/piggy-banks/5/events');

		const ofTransaction = await runNode(
			setup({
				operation: 'getEvents',
				eventsOf: 'transaction',
				transactionId: picked('45', 'list'),
			}),
		);
		expect(ofTransaction.error).toBeUndefined();
		expect(server.requests[1].path).toBe('/api/v1/transactions/45/piggy-bank-events');
	});
});
