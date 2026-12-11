import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { startMockServer } from '../support/mock-server.mjs';
import type { MockReply } from '../support/mock-server.mjs';
import { runNode } from '../support/n8n-harness.mjs';

// The Tag resource inside n8n-core's real execution context: what the node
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
	parameters: { resource: 'tag', ...parameters },
});

const picked = (value: unknown, mode = 'nameOrId') => ({ __rl: true, mode, value });

const tag: MockReply = {
	body: {
		data: {
			type: 'tags',
			id: '5',
			attributes: { tag: '#vacation', latitude: 51.98, longitude: 5.9, zoom_level: 6 },
		},
	},
};

const bodyOf = (index: number) =>
	JSON.parse(server.requests[index].body) as Record<string, unknown>;

describe('Tag inside n8n', () => {
	it('creates a tag from its name alone', async () => {
		server.setHandler(() => tag);
		const run = await runNode(setup({ operation: 'create', tagName: '#vacation' }));
		expect(run.error).toBeUndefined();
		expect(server.requests[0]).toMatchObject({ method: 'POST', path: '/api/v1/tags' });
		expect(bodyOf(0)).toEqual({ tag: '#vacation' });
	});

	it('reaches a tag whose name needs encoding', async () => {
		server.setHandler(() => tag);
		const run = await runNode(setup({ operation: 'get', tag: picked('#vacation 2026?') }));
		expect(run.error).toBeUndefined();
		expect(server.requests[0].path).toBe('/api/v1/tags/%23vacation%202026%3F');
		expect(server.requests[0].query).toBe('');
	});

	it('keeps the place of a tag on an update that does not change it', async () => {
		server.setHandler(() => tag);
		const run = await runNode(
			setup({
				operation: 'update',
				tag: picked('#vacation'),
				updateFields: { description: '={{ $json.text }}' },
			}),
		);
		expect(run.error).toBeUndefined();
		expect(server.requests.map((request) => `${request.method} ${request.path}`)).toEqual([
			'GET /api/v1/tags/%23vacation',
			'PUT /api/v1/tags/%23vacation',
		]);
		// The expression found no `text`, so the description is cleared.
		expect(bodyOf(1)).toEqual({
			description: null,
			latitude: 51.98,
			longitude: 5.9,
			zoom_level: 6,
		});
	});

	it('sends nothing but the paging on Get Many', async () => {
		server.setHandler(() => ({
			body: { data: [], meta: { pagination: { current_page: 1, total_pages: 1 } } },
		}));
		const run = await runNode(setup({ operation: 'getAll' }));
		expect(run.error).toBeUndefined();
		expect(server.requests[0].query).toBe('limit=50&page=1');
	});
});
