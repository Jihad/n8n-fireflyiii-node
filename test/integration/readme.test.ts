import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { startMockServer } from '../support/mock-server.mjs';
import { runNode } from '../support/n8n-harness.mjs';
import { readmeWorkflows } from '../support/readme.mjs';

// The README gives a workflow to paste into n8n. It is run here as it is
// printed, so that a parameter that is renamed cannot leave it behind.

let server: Awaited<ReturnType<typeof startMockServer>>;

beforeAll(async () => {
	server = await startMockServer();
});
afterAll(async () => {
	await server.close();
});

describe('the example workflow of the README', () => {
	const workflows = readmeWorkflows();
	const nodes = workflows.flatMap((workflow) => workflow.nodes);
	const firefly = nodes.filter((node) => node.type === 'n8n-nodes-fireflyiii.fireflyiii');

	it('is there, with a Firefly III node of version 2', () => {
		expect(workflows).toHaveLength(1);
		expect(firefly).toHaveLength(1);
		expect(firefly[0].typeVersion).toBe(2);
	});

	it('connects nodes that exist', () => {
		const names = nodes.map((node) => node.name);
		const [workflow] = workflows;
		for (const [from, outputs] of Object.entries(workflow.connections)) {
			expect(names).toContain(from);
			expect(JSON.stringify(outputs)).toContain(`"node":"${firefly[0].name}"`);
		}
	});

	it('creates the withdrawal it describes', async () => {
		server.reset();
		server.setHandler(() => ({
			body: {
				data: {
					type: 'transactions',
					id: '7',
					attributes: { transactions: [{ transaction_journal_id: '9', amount: '12.50' }] },
				},
			},
		}));

		const run = await runNode({
			credentials: { baseUrl: server.url, accessToken: 'tok' },
			parameters: firefly[0].parameters,
		});

		expect(run.error).toBeUndefined();
		expect(run.items?.[0].json).toMatchObject({ id: '7', transactions: [{ amount: '12.50' }] });
		expect(server.requests).toHaveLength(1);
		expect(server.requests[0]).toMatchObject({ method: 'POST', path: '/api/v1/transactions' });
		const body = JSON.parse(String(server.requests[0].body)) as {
			transactions: Array<Record<string, unknown>>;
		};
		expect(body.transactions).toHaveLength(1);
		expect(body.transactions[0]).toMatchObject({
			type: 'withdrawal',
			amount: '12.50',
			description: 'Groceries',
			source_name: 'Checking Account',
			destination_name: 'Supermarket',
			category_name: 'Food',
		});
		expect(String(body.transactions[0].date)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
	});
});
