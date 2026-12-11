import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { startMockServer } from '../support/mock-server.mjs';
import type { MockReply } from '../support/mock-server.mjs';
import { runNode } from '../support/n8n-harness.mjs';

// Creating and changing rules inside n8n-core's real execution context: what
// the node sends when n8n has filled in the default of every parameter that is
// shown, and when the triggers come from an expression.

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

const rule = (): MockReply => ({
	body: { data: { type: 'rules', id: '7', attributes: { title: 'Groceries', strict: true } } },
});
const sent = (index = 0) => JSON.parse(server.requests[index].body) as Record<string, unknown>;

describe('Rule → Create and Update inside n8n', () => {
	it('creates a rule from rows that hold only what the user entered', async () => {
		server.setHandler(rule);
		const run = await runNode(
			setup({
				resource: 'rule',
				operation: 'create',
				title: 'Groceries',
				ruleGroup: picked('2'),
				// Fires On and Define Triggers and Actions are left at their defaults.
				triggers: {
					trigger: [
						{ type: 'description_contains', value: 'market' },
						// A row as the editor adds it: the default type and no value.
						{},
						{ type: 'has_no_category', options: { prohibited: true } },
					],
				},
				actions: { action: [{ value: 'Groceries' }, { type: 'clear_notes' }] },
			}),
		);
		expect(run.error).toBeUndefined();
		expect(run.items).toEqual([
			{
				json: { id: '7', title: 'Groceries', strict: true },
				pairedItem: { item: 0 },
				hasError: false,
			},
		]);
		expect(server.requests[0]).toMatchObject({ method: 'POST', path: '/api/v1/rules' });
		expect(sent()).toEqual({
			title: 'Groceries',
			rule_group_id: '2',
			trigger: 'store-journal',
			strict: true,
			triggers: [
				{ type: 'description_contains', value: 'market', active: true },
				{ type: 'description_contains', value: '', active: true },
				{ type: 'has_no_category', value: 'true', prohibited: true, active: true },
			],
			actions: [
				{ type: 'set_category', value: 'Groceries', active: true },
				{ type: 'clear_notes', value: null, active: true },
			],
		});
	});

	// What Rule → Get returns can be given to another rule as it is.
	it('takes triggers and actions from an expression, one rule per item', async () => {
		server.setHandler(rule);
		const run = await runNode({
			...setup({
				resource: 'rule',
				operation: 'update',
				ruleId: picked('={{ $json.rule }}'),
				ruleInputMode: 'json',
				triggersJson: '={{ $json.triggers }}',
				actionsJson: '=[{ "type": "add_tag", "value": "{{ $json.tag }}" }]',
			}),
			items: [
				{
					rule: 7,
					tag: 'food',
					triggers: [
						{ id: '1', order: 1, type: 'tag_is', value: 'a', active: true },
						{ id: '2', order: 2, type: 'has_any_bill', value: 'true', stop_processing: false },
					],
				},
				{ rule: 8, tag: 'rent', triggers: '[{ "type": "amount_more", "value": 500 }]' },
			],
		});
		expect(run.error).toBeUndefined();
		expect(server.requests.map((request) => `${request.method} ${request.path}`)).toEqual([
			'PUT /api/v1/rules/7',
			'PUT /api/v1/rules/8',
		]);
		expect(sent(0)).toEqual({
			triggers: [
				{ type: 'tag_is', value: 'a', active: true },
				{ type: 'has_any_bill', value: 'true', stop_processing: false, active: true },
			],
			actions: [{ type: 'add_tag', value: 'food', active: true }],
		});
		expect(sent(1)).toEqual({
			triggers: [{ type: 'amount_more', value: '500', active: true }],
			actions: [{ type: 'add_tag', value: 'rent', active: true }],
		});
	});

	it('changes one field and leaves the lists alone when they are empty', async () => {
		server.setHandler(rule);
		const run = await runNode(
			setup({
				resource: 'rule',
				operation: 'update',
				ruleId: picked('7'),
				updateFields: { active: false },
			}),
		);
		expect(run.error).toBeUndefined();
		expect(sent()).toEqual({ active: false });
	});

	it('refuses a rule without triggers on the item that has none', async () => {
		server.setHandler(rule);
		const run = await runNode({
			...setup({
				resource: 'rule',
				operation: 'create',
				title: '={{ $json.title }}',
				ruleGroup: picked('2'),
				ruleInputMode: 'json',
				triggersJson: '={{ $json.triggers }}',
				actionsJson: '[{ "type": "clear_notes" }]',
			}),
			items: [
				{ title: 'With', triggers: [{ type: 'has_no_tag' }] },
				{ title: 'Without', triggers: [] },
			],
			onError: 'continueRegularOutput',
		});
		expect(run.error).toBeUndefined();
		expect(run.items?.map((item) => item.json)).toEqual([
			{ id: '7', title: 'Groceries', strict: true },
			{ error: 'Add at least one trigger' },
		]);
		expect(server.requests).toHaveLength(1);
	});
});

describe('Rule Group → Create inside n8n', () => {
	it('creates a group with the defaults n8n fills in', async () => {
		server.setHandler(() => ({
			body: { data: { type: 'rule_groups', id: '2', attributes: { title: 'Household' } } },
		}));
		const run = await runNode(
			setup({ resource: 'ruleGroup', operation: 'create', title: 'Household' }),
		);
		expect(run.error).toBeUndefined();
		expect(server.requests[0]).toMatchObject({ method: 'POST', path: '/api/v1/rule-groups' });
		expect(sent()).toEqual({ title: 'Household' });
		expect(run.items?.[0].json).toEqual({ id: '2', title: 'Household' });
	});
});
