import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { startMockServer } from '../support/mock-server.mjs';
import type { MockReply } from '../support/mock-server.mjs';
import { runNode } from '../support/n8n-harness.mjs';

// The Object Group resource inside n8n-core's real execution context: what the
// node sends when n8n has filled in the default of every parameter that is shown.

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
	parameters: { resource: 'objectGroup', ...parameters },
});

const picked = (value: unknown, mode = 'id') => ({ __rl: true, mode, value });

const group = (): MockReply => ({
	body: { data: { type: 'object_groups', id: '4', attributes: { title: 'Housing', order: 1 } } },
});
const page = (...ids: string[]): MockReply => ({
	body: {
		data: ids.map((id) => ({ type: 'bills', id, attributes: { name: `Bill ${id}` } })),
		meta: { pagination: { current_page: 1, total_pages: 1 } },
	},
});

const bodyOf = (index: number) =>
	JSON.parse(server.requests[index].body) as Record<string, unknown>;

describe('Object Group inside n8n', () => {
	it('lists object groups when nothing but the resource is chosen', async () => {
		server.setHandler(() => page());
		// Get Many is the default operation. A Filter By left over from another
		// resource is not a parameter here.
		const run = await runNode(setup({ filterBy: 'account', billFilterBy: 'objectGroup' }));
		expect(run.error).toBeUndefined();
		expect(server.requests).toHaveLength(1);
		expect(server.requests[0]).toMatchObject({
			method: 'GET',
			path: '/api/v1/object-groups',
			query: 'limit=50&page=1',
		});
	});

	it('updates only the title, from an expression', async () => {
		server.setHandler(group);
		const run = await runNode({
			...setup({
				operation: 'update',
				objectGroupId: picked('={{ $json.group }}'),
				updateFields: { title: '={{ $json.title }}' },
			}),
			items: [{ group: 4, title: 'Housing' }],
		});
		expect(run.error).toBeUndefined();
		expect(server.requests[0]).toMatchObject({ method: 'PUT', path: '/api/v1/object-groups/4' });
		// Order has a default, which is not sent because nobody added the field.
		expect(bodyOf(0)).toEqual({ title: 'Housing' });
		expect(run.items).toEqual([
			{ json: { id: '4', title: 'Housing', order: 1 }, pairedItem: { item: 0 }, hasError: false },
		]);
	});

	it('takes each bill out of the group before it deletes the group', async () => {
		server.setHandler((request) => {
			if (request.method === 'GET') return page('7', '9');
			if (request.method === 'DELETE') return { status: 204 };
			return { body: { data: { type: 'bills', id: '7', attributes: {} } } };
		});
		const run = await runNode(setup({ operation: 'delete', objectGroupId: picked('4') }));
		expect(run.error).toBeUndefined();
		expect(server.requests.map((request) => `${request.method} ${request.path}`)).toEqual([
			'GET /api/v1/object-groups/4/bills',
			'PUT /api/v1/bills/7',
			'PUT /api/v1/bills/9',
			'DELETE /api/v1/object-groups/4',
		]);
		// null must reach the server as null, not as a missing key.
		expect(server.requests[1].body).toBe('{"object_group_id":null}');
		expect(run.items).toEqual([
			{ json: { deleted: true }, pairedItem: { item: 0 }, hasError: false },
		]);
	});

	it('reports a group that does not exist, and deletes nothing', async () => {
		const run = await runNode(setup({ operation: 'delete', objectGroupId: picked('99') }));
		expect(run.error).toMatchObject({ httpCode: '404' });
		expect(server.requests.map((request) => request.method)).toEqual(['GET']);
	});
});
