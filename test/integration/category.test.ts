import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { startMockServer } from '../support/mock-server.mjs';
import type { MockReply } from '../support/mock-server.mjs';
import { runNode } from '../support/n8n-harness.mjs';

// The Category resource inside n8n-core's real execution context: what the node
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
	parameters: { resource: 'category', ...parameters },
});

const picked = (value: unknown, mode = 'id') => ({ __rl: true, mode, value });

const category: MockReply = {
	body: { data: { type: 'categories', id: '3', attributes: { name: 'Groceries', notes: null } } },
};

describe('Category inside n8n', () => {
	it('creates a category from a name alone', async () => {
		server.setHandler(() => category);
		const run = await runNode(setup({ operation: 'create', name: 'Groceries' }));
		expect(run.error).toBeUndefined();
		expect(server.requests[0]).toMatchObject({ method: 'POST', path: '/api/v1/categories' });
		expect(JSON.parse(server.requests[0].body)).toEqual({ name: 'Groceries' });
		expect(run.items).toEqual([
			{ json: { id: '3', name: 'Groceries' }, pairedItem: { item: 0 }, hasError: false },
		]);
	});

	it('reads a range given by expressions, $now among them', async () => {
		server.setHandler(() => category);
		const run = await runNode({
			...setup({
				operation: 'get',
				categoryId: picked('3'),
				options: { startDate: '={{ $json.from }}', endDate: '={{ $now }}' },
			}),
			items: [{ from: '2026-03-01' }],
			timezone: 'UTC',
		});
		expect(run.error).toBeUndefined();
		expect(server.requests[0].path).toBe('/api/v1/categories/3');
		expect(server.requests[0].query).toMatch(/^start=2026-03-01&end=\d{4}-\d{2}-\d{2}$/);
	});

	it('sends nothing but the paging on Get Many', async () => {
		server.setHandler(() => ({
			body: { data: [], meta: { pagination: { current_page: 1, total_pages: 1 } } },
		}));
		const run = await runNode(setup({ operation: 'getAll' }));
		expect(run.error).toBeUndefined();
		expect(server.requests[0].query).toBe('limit=50&page=1');
	});

	it('clears the notes that were added and left empty', async () => {
		server.setHandler(() => category);
		const run = await runNode(
			setup({ operation: 'update', categoryId: picked('3'), updateFields: { notes: '' } }),
		);
		expect(run.error).toBeUndefined();
		expect(server.requests[0]).toMatchObject({ method: 'PUT', path: '/api/v1/categories/3' });
		expect(JSON.parse(server.requests[0].body)).toEqual({ notes: null });
	});
});
