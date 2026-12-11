import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { startMockServer } from '../support/mock-server.mjs';
import type { MockReply } from '../support/mock-server.mjs';
import { runNode } from '../support/n8n-harness.mjs';

// The Bill resource inside n8n-core's real execution context: what the node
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
	parameters: { resource: 'bill', ...parameters },
});

const picked = (value: unknown, mode = 'id') => ({ __rl: true, mode, value });

const bill = (): MockReply => ({
	body: { data: { type: 'bills', id: '3', attributes: { name: 'Rent' } } },
});
const page = (): MockReply => ({
	body: { data: [], meta: { pagination: { current_page: 1, total_pages: 1 } } },
});

const bodyOf = (index: number) =>
	JSON.parse(server.requests[index].body) as Record<string, unknown>;

describe('Bill inside n8n', () => {
	it('creates an active, monthly bill from what expressions give', async () => {
		server.setHandler(bill);
		const run = await runNode({
			...setup({
				operation: 'create',
				name: '={{ $json.name }}',
				amountMin: '={{ $json.amount }}',
				amountMax: '={{ $json.amount + 50 }}',
				date: '={{ $today }}',
			}),
			items: [{ name: 'Rent', amount: 900 }],
			timezone: 'UTC',
		});
		expect(run.error).toBeUndefined();
		expect(server.requests[0]).toMatchObject({ method: 'POST', path: '/api/v1/bills' });
		const body = bodyOf(0);
		expect(body).toEqual({
			name: 'Rent',
			amount_min: '900',
			amount_max: '950',
			date: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) as unknown,
			// The default of Repeats, and what the node adds so that the bill is in use.
			repeat_freq: 'monthly',
			active: true,
		});
		expect(run.items).toEqual([
			{ json: { id: '3', name: 'Rent' }, pairedItem: { item: 0 }, hasError: false },
		]);
	});

	it('updates only what was added, with a picker inside the collection', async () => {
		server.setHandler(bill);
		const run = await runNode({
			...setup({
				operation: 'update',
				billId: picked('={{ $json.id }}'),
				updateFields: { objectGroup: picked('Housing', 'name'), notes: '' },
			}),
			items: [{ id: 3 }],
		});
		expect(run.error).toBeUndefined();
		expect(server.requests[0]).toMatchObject({ method: 'PUT', path: '/api/v1/bills/3' });
		expect(bodyOf(0)).toEqual({ object_group_title: 'Housing', notes: null });
	});

	it('lists the bills of an object group with their payment dates', async () => {
		server.setHandler(page);
		const run = await runNode({
			...setup({
				operation: 'getAll',
				billFilterBy: 'objectGroup',
				objectGroupId: picked('4'),
				options: { startDate: '={{ $today }}', endDate: '={{ $now }}' },
			}),
			timezone: 'UTC',
		});
		expect(run.error).toBeUndefined();
		expect(server.requests[0].path).toBe('/api/v1/object-groups/4/bills');
		const query = new URLSearchParams(server.requests[0].query);
		expect(query.get('end')).toBe(`${query.get('start') ?? ''} 23:59:59`);

		// Left over from Transaction → Get Many: its Filter By has other values.
		const plain = await runNode(setup({ operation: 'getAll', filterBy: 'account' }));
		expect(plain.error).toBeUndefined();
		expect(server.requests[1].path).toBe('/api/v1/bills');
		expect(server.requests[1].query).toBe('limit=50&page=1');
	});
});
