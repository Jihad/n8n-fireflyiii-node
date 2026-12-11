import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { startMockServer } from '../support/mock-server.mjs';
import type { MockReply } from '../support/mock-server.mjs';
import { runNode } from '../support/n8n-harness.mjs';

// Rule and Rule Group inside n8n-core's real execution context: what the node
// sends when n8n has filled in the default of every parameter that is shown,
// and what n8n makes of an empty reply.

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

const picked = (value: unknown, mode = 'id') => ({ __rl: true, mode, value });

const noContent = (): MockReply => ({ status: 204 });
const page = (...ids: string[]): MockReply => ({
	body: {
		data: ids.map((id) => ({
			type: 'transactions',
			id,
			attributes: { transactions: [{ transaction_journal_id: id, description: 'Market' }] },
		})),
		// What the real server reports here, whatever limit was asked for.
		meta: { pagination: { current_page: 1, per_page: 31337, total_pages: 1 } },
	},
});

describe('Rule inside n8n', () => {
	// Audit D1 and D8: the range goes in the query, and the empty reply becomes
	// an item that is paired with its input.
	it('triggers a rule group for the range and the accounts of each item', async () => {
		server.setHandler(noContent);
		const run = await runNode({
			...setup({
				resource: 'ruleGroup',
				operation: 'trigger',
				ruleGroupId: picked('={{ $json.group }}'),
				filters: {
					accountIds: '={{ $json.accounts }}',
					startDate: '={{ $json.from }}',
					endDate: '={{ $now }}',
				},
			}),
			items: [
				{ group: 2, accounts: [1, 4], from: '2026-01-01' },
				{ group: 3, accounts: '7', from: '2026-02-01' },
			],
			timezone: 'UTC',
		});
		expect(run.error).toBeUndefined();
		expect(run.items).toEqual([
			{ json: { success: true }, pairedItem: { item: 0 }, hasError: false },
			{ json: { success: true }, pairedItem: { item: 1 }, hasError: false },
		]);

		const [first, second] = server.requests;
		expect(first).toMatchObject({ method: 'POST', path: '/api/v1/rule-groups/2/trigger' });
		expect(first.body).toBe('');
		expect(first.query).toMatch(
			/^start=2026-01-01&end=\d{4}-\d\d-\d\d&accounts%5B%5D=1&accounts%5B%5D=4$/,
		);
		expect(second.path).toBe('/api/v1/rule-groups/3/trigger');
		expect(second.query).toMatch(/^start=2026-02-01&end=\d{4}-\d\d-\d\d&accounts%5B%5D=7$/);
	});

	it('tests a rule with the defaults n8n fills in, and cuts the list to the limit', async () => {
		server.setHandler(() => page('1', '2', '3'));
		const run = await runNode(
			setup({ resource: 'rule', operation: 'test', ruleId: picked('7'), limit: 2 }),
		);
		expect(run.error).toBeUndefined();
		expect(server.requests).toHaveLength(1);
		expect(server.requests[0]).toMatchObject({
			method: 'GET',
			path: '/api/v1/rules/7/test',
			query: 'limit=2&page=1',
		});
		expect(run.items?.map((item) => item.json.id)).toEqual(['1', '2']);
	});

	it('refuses a filter that is not a list of IDs, on the item that has it', async () => {
		server.setHandler(noContent);
		const run = await runNode({
			...setup({
				resource: 'rule',
				operation: 'trigger',
				ruleId: picked('7'),
				filters: { accountIds: '={{ $json.accounts }}' },
			}),
			items: [{ accounts: '1' }, { accounts: 'Checking' }],
			onError: 'continueRegularOutput',
		});
		expect(run.error).toBeUndefined();
		expect(run.items).toEqual([
			{ json: { success: true }, pairedItem: { item: 0 }, hasError: false },
			{
				json: {
					error: '\'Account IDs\' must be IDs separated by commas, such as 1,4, but got "Checking"',
				},
				pairedItem: { item: 1 },
				hasError: false,
			},
		]);
		expect(server.requests).toHaveLength(1);
	});

	it('lists the rules of a rule group after a Filter By left over from another resource', async () => {
		server.setHandler(() => ({
			body: { data: [], meta: { pagination: { current_page: 1, total_pages: 1 } } },
		}));
		const run = await runNode(
			setup({
				resource: 'rule',
				operation: 'getAll',
				// Left over from Transaction → Get Many and Bill → Get Many.
				filterBy: 'account',
				billFilterBy: 'objectGroup',
				ruleFilterBy: 'ruleGroup',
				ruleGroupId: picked('2'),
			}),
		);
		expect(run.error).toBeUndefined();
		expect(server.requests[0].path).toBe('/api/v1/rule-groups/2/rules');
	});
});
