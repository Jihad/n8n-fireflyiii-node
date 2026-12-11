import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { startMockServer } from '../support/mock-server.mjs';
import type { MockReply, RecordedRequest } from '../support/mock-server.mjs';
import { runNode, searchList } from '../support/n8n-harness.mjs';

// The Transaction Link resource inside n8n-core's real execution context: the
// default n8n fills in for the selector, the link type search behind a picker
// in Update Fields, and an item that fails while the node is set to continue.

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
	parameters: { resource: 'transactionLink', ...parameters },
});

const picked = (value: unknown, mode = 'list') => ({ __rl: true, mode, value });

const page = (...data: unknown[]): MockReply => ({
	body: { data, meta: { pagination: { current_page: 1, total_pages: 1 } } },
});

const transaction = (id: string, journal: string): MockReply => ({
	body: {
		data: { id, attributes: { transactions: [{ transaction_journal_id: journal }] } },
	},
});

const link = { id: '5', attributes: { inward_id: '11', outward_id: '21', link_type_id: '2' } };

/** Transactions 1 and 2 with the journals 11 and 21; every write gets the link back. */
function handler(request: RecordedRequest): MockReply {
	if (request.path === '/api/v1/transactions/1') return transaction('1', '11');
	if (request.path === '/api/v1/transactions/2') return transaction('2', '21');
	if (request.path === '/api/v1/transactions/3') {
		return { status: 404, body: { message: 'Resource not found' } };
	}
	return { body: { data: link } };
}

const sent = () => server.requests.map((request) => `${request.method} ${request.path}`);

describe('Transaction Link inside n8n', () => {
	it('lists every link when no filter was chosen', async () => {
		server.setHandler(() => page(link));
		const run = await runNode(setup({ operation: 'getAll' }));
		expect(run.error).toBeUndefined();
		expect(sent()).toEqual(['GET /api/v1/transaction-links']);
		expect(server.requests[0].query).toBe('limit=50&page=1');
	});

	it('links per item, with expressions, and leaves an error item for one that fails', async () => {
		server.setHandler(handler);
		const run = await runNode({
			...setup({
				operation: 'create',
				linkType: picked('2'),
				inwardTransaction: picked('={{ $json.inward }}', 'id'),
				outwardTransaction: picked('2'),
				additionalFields: { notes: '={{ $json.note }}' },
			}),
			items: [
				{ inward: 1, note: 'first' },
				{ inward: 3, note: 'gone' },
			],
			onError: 'continueRegularOutput',
		});
		expect(run.error).toBeUndefined();
		expect(sent()).toEqual([
			'GET /api/v1/transactions/1',
			'GET /api/v1/transactions/2',
			'POST /api/v1/transaction-links',
			'GET /api/v1/transactions/3',
		]);
		expect(JSON.parse(server.requests[2].body)).toEqual({
			link_type_id: '2',
			inward_id: '11',
			outward_id: '21',
			notes: 'first',
		});
		const output = run.items?.map((item) => item.json);
		expect(output?.[0]).toMatchObject({ id: '5', inward_id: '11' });
		expect(Object.keys(output?.[1] ?? {})).toEqual(['error']);
	});

	it('searches the link types for the picker in Update Fields', async () => {
		server.setHandler(() =>
			page(
				{ id: '3', attributes: { name: 'Paid', outward: '(partially) pays for' } },
				{ id: '2', attributes: { name: 'Refund', outward: '(partially) refunds' } },
			),
		);
		const found = await searchList(
			{
				...setup({ operation: 'update', updateFields: { linkType: picked('') } }),
				pickerPath: 'parameters.updateFields.linkType',
			},
			'searchLinkTypes',
			'refund',
		);
		expect(found.error).toBeUndefined();
		expect(found.results).toEqual([
			{ name: 'Refund: inward (partially) refunds outward', value: '2' },
		]);
		expect(sent()).toEqual(['GET /api/v1/link-types']);
	});
});
