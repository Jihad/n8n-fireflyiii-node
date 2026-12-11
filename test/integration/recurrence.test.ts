import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { startMockServer } from '../support/mock-server.mjs';
import type { MockReply, RecordedRequest } from '../support/mock-server.mjs';
import { runNode } from '../support/n8n-harness.mjs';

// The Recurrence resource inside n8n-core's real execution context: what the
// node sends when n8n has filled in the default of every parameter that is
// shown, in the lists of repetitions and transactions too.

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
	parameters: { resource: 'recurrence', ...parameters },
});

const picked = (value: unknown, mode = 'id') => ({ __rl: true, mode, value });

const recurrence = (): MockReply => ({
	body: {
		data: {
			type: 'recurrences',
			id: '5',
			attributes: {
				title: 'Rent',
				repetitions: [{ id: '3', type: 'monthly', moment: '1', skip: 0, weekend: 1 }],
				transactions: [{ id: '7', amount: '10', description: 'Rent' }],
			},
		},
	},
});

const bodyOf = (index: number) =>
	JSON.parse(server.requests[index].body) as Record<string, unknown>;

const DAY = /^\d{4}-\d\d-\d\d$/;

describe('Recurrence inside n8n', () => {
	it('creates a recurrence from what expressions give, with the defaults of each list entry', async () => {
		server.setHandler(recurrence);
		const run = await runNode({
			...setup({
				operation: 'create',
				title: '={{ $json.title }}',
				firstDate: '={{ $today }}',
				repetitions: {
					repetition: [
						{ repetitionType: 'weekly', weekday: '3' },
						// Only the field of the chosen type counts.
						{ repetitionType: 'yearly', dayOfYear: '={{ $now }}', dayOfMonth: 9 },
					],
				},
				transactions: {
					transaction: [
						{
							amount: '={{ $json.amount }}',
							description: 'Rent',
							source: picked('1'),
							destination: picked('={{ $json.landlord }}'),
						},
					],
				},
			}),
			items: [{ title: 'Rent', amount: 900, landlord: 3 }],
			timezone: 'UTC',
		});
		expect(run.error).toBeUndefined();
		expect(server.requests[0]).toMatchObject({ method: 'POST', path: '/api/v1/recurrences' });
		expect(bodyOf(0)).toEqual({
			// The default of Type.
			type: 'withdrawal',
			title: 'Rent',
			first_date: expect.stringMatching(DAY) as unknown,
			repeat_until: null,
			repetitions: [
				{ type: 'weekly', moment: '3', skip: 0, weekend: 1 },
				{ type: 'yearly', moment: expect.stringMatching(DAY) as unknown, skip: 0, weekend: 1 },
			],
			transactions: [{ amount: '900', description: 'Rent', source_id: '1', destination_id: '3' }],
		});
		expect(run.items?.[0].json).toMatchObject({ id: '5', title: 'Rent' });
	});

	it('reads the recurrence first and sends its transaction back on an update of the title', async () => {
		server.setHandler(recurrence);
		const run = await runNode({
			...setup({
				operation: 'update',
				recurrenceId: picked('={{ $json.id }}'),
				updateFields: { title: 'Rent 2027' },
			}),
			items: [{ id: 5 }],
		});
		expect(run.error).toBeUndefined();
		expect(server.requests.map((request: RecordedRequest) => request.method)).toEqual([
			'GET',
			'PUT',
		]);
		expect(bodyOf(1)).toEqual({ title: 'Rent 2027', transactions: [{ id: '7' }] });
	});

	it('changes one field of a transaction listed by its ID, with Remove at its default', async () => {
		server.setHandler(recurrence);
		const run = await runNode(
			setup({
				operation: 'update',
				recurrenceId: picked('5'),
				updateTransactions: { transaction: [{ transactionId: '7', fields: { amount: '11' } }] },
			}),
		);
		expect(run.error).toBeUndefined();
		expect(bodyOf(1)).toEqual({ transactions: [{ id: '7', amount: '11' }] });
	});

	it('triggers a recurrence for the day an expression gives', async () => {
		server.setHandler(() => ({ body: { data: [] } }));
		const run = await runNode({
			...setup({ operation: 'trigger', recurrenceId: picked('5'), date: '={{ $today }}' }),
			timezone: 'UTC',
		});
		expect(run.error).toBeUndefined();
		expect(server.requests[0]).toMatchObject({
			method: 'POST',
			path: '/api/v1/recurrences/5/trigger',
		});
		expect(server.requests[0].query).toMatch(/^date=\d{4}-\d\d-\d\d$/);
		expect(run.items).toEqual([]);
	});
});
