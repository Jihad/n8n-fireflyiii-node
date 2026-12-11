import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { startMockServer } from '../support/mock-server.mjs';
import type { MockReply } from '../support/mock-server.mjs';
import { runNode } from '../support/n8n-harness.mjs';

// Attachment inside n8n-core's real execution context: what the node sends
// when n8n has filled in the default of every parameter that is shown and
// dropped the ones that are not, and how the pages of a list are read.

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
	parameters: { resource: 'attachment', ...parameters },
});

const picked = (value: unknown, mode = 'id') => ({ __rl: true, mode, value });

const record = (id: string) => ({
	type: 'attachments',
	id,
	attributes: { filename: `file-${id}.pdf`, title: null, size: 10, attachable_type: 'Bill' },
});
const page = (ids: string[], current = 1, total = 1): MockReply => ({
	body: {
		data: ids.map(record),
		meta: { pagination: { current_page: current, total_pages: total } },
	},
});
const sent = () => server.requests.map((request) => `${request.path}?${request.query}`);

describe('Attachment: Get Many inside n8n', () => {
	it('lists all attachments when nothing but the resource is set', async () => {
		server.setHandler(() => page(['1', '2']));
		// Get Many is the default operation, and Anything the default of Attached To.
		const run = await runNode(setup({}));

		expect(run.error).toBeUndefined();
		expect(sent()).toEqual(['/api/v1/attachments?limit=50&page=1']);
		expect(run.items).toEqual([
			{
				json: { id: '1', filename: 'file-1.pdf', size: 10, attachable_type: 'Bill' },
				pairedItem: { item: 0 },
				hasError: false,
			},
			{
				json: { id: '2', filename: 'file-2.pdf', size: 10, attachable_type: 'Bill' },
				pairedItem: { item: 0 },
				hasError: false,
			},
		]);
	});

	it('lists the attachments of the record each item names', async () => {
		server.setHandler((request) => page([request.path.split('/')[4]]));
		const run = await runNode({
			...setup({
				operation: 'getAll',
				attachedTo: 'transaction',
				transactionId: picked('={{ $json.transaction }}'),
				// Left over from another choice of Attached To: n8n does not hand them over.
				accountId: picked('1'),
				tag: picked('Holiday', 'nameOrId'),
			}),
			items: [{ transaction: 12 }, { transaction: '34' }],
		});

		expect(run.error).toBeUndefined();
		expect(sent()).toEqual([
			'/api/v1/transactions/12/attachments?limit=50&page=1',
			'/api/v1/transactions/34/attachments?limit=50&page=1',
		]);
		expect(run.items?.map((item) => [item.json.id, item.pairedItem])).toEqual([
			['12', { item: 0 }],
			['34', { item: 1 }],
		]);
	});

	it('reads every page, and stops at the Limit', async () => {
		server.setHandler((request) => {
			const current = Number(new URLSearchParams(request.query).get('page'));
			return page([`${current}a`, `${current}b`], current, 3);
		});
		const all = await runNode(
			setup({ attachedTo: 'piggyBank', piggyBankId: picked('5', 'list'), returnAll: true }),
		);
		expect(all.error).toBeUndefined();
		expect(sent()).toEqual([
			'/api/v1/piggy-banks/5/attachments?limit=100&page=1',
			'/api/v1/piggy-banks/5/attachments?limit=100&page=2',
			'/api/v1/piggy-banks/5/attachments?limit=100&page=3',
		]);
		expect(all.items?.map((item) => item.json.id)).toEqual(['1a', '1b', '2a', '2b', '3a', '3b']);

		server.reset();
		server.setHandler(() => page(['1', '2', '3'], 1, 3));
		const some = await runNode(
			setup({ attachedTo: 'piggyBank', piggyBankId: picked('5'), limit: 3 }),
		);
		expect(sent()).toEqual(['/api/v1/piggy-banks/5/attachments?limit=3&page=1']);
		expect(some.items?.map((item) => item.json.id)).toEqual(['1', '2', '3']);
	});

	it('addresses a tag by its name, and one with a slash by its ID', async () => {
		server.setHandler((request) => {
			if (request.path.includes('/autocomplete/')) {
				return { body: [{ id: '8', name: 'trips/2026', tag: 'trips/2026' }] };
			}
			// The node asks which tag the ID reaches, before it uses the ID.
			if (request.path.endsWith('/tags/8')) return { body: { data: { id: '8' } } };
			return page(['1']);
		});
		const run = await runNode({
			...setup({ attachedTo: 'tag', tag: picked('={{ $json.tag }}', 'nameOrId') }),
			items: [{ tag: 'Café & bar' }, { tag: 'trips/2026' }],
		});

		expect(run.error).toBeUndefined();
		expect(sent()).toEqual([
			'/api/v1/tags/Caf%C3%A9%20%26%20bar/attachments?limit=50&page=1',
			'/api/v1/autocomplete/tags?query=trips%2F2026&limit=50',
			'/api/v1/tags/8?',
			'/api/v1/tags/8/attachments?limit=50&page=1',
		]);
	});

	it('fails on a record picker that is left empty, before anything is sent', async () => {
		const run = await runNode(setup({ attachedTo: 'budget' }));
		expect(run.items).toBeUndefined();
		expect(run.error).toMatchObject({
			name: 'NodeOperationError',
			message: 'Budget is required',
			itemIndex: 0,
		});
		expect(server.requests).toHaveLength(0);
	});

	it('returns the selected fields, with the ID', async () => {
		server.setHandler(() => page(['4']));
		const run = await runNode(
			setup({
				attachedTo: 'category',
				categoryId: picked('2'),
				output: 'selectedFields',
				fields: 'filename,title',
			}),
		);
		expect(sent()).toEqual(['/api/v1/categories/2/attachments?limit=50&page=1']);
		expect(run.items?.map((item) => item.json)).toEqual([
			{ id: '4', filename: 'file-4.pdf', title: null },
		]);
	});

	it.each(['continueRegularOutput', 'continueErrorOutput'] as const)(
		'returns an error item for a record that does not exist with onError "%s"',
		async (onError) => {
			server.setHandler((request) =>
				request.path.includes('/bills/404/')
					? { status: 404, body: { message: 'Resource not found' } }
					: page(['1']),
			);
			const run = await runNode({
				...setup({ attachedTo: 'bill', billId: picked('={{ $json.bill }}') }),
				items: [{ bill: 404 }, { bill: 3 }],
				onError,
			});
			expect(run.error).toBeUndefined();
			expect(run.items).toHaveLength(2);
			expect(run.items?.[0]).toMatchObject({ pairedItem: { item: 0 }, hasError: false });
			expect(Object.keys(run.items?.[0].json ?? {})).toEqual(['error']);
			expect(String(run.items?.[0].json.error)).not.toContain(server.url);
			expect(run.items?.[1]).toMatchObject({ json: { id: '1' }, pairedItem: { item: 1 } });
		},
	);
});
