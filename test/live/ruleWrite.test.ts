import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
	ACTION_TYPES,
	TRIGGERS_WITHOUT_VALUE,
	TRIGGER_TYPES,
} from '../../nodes/FireFlyIII/actions/rule/keywords';
import { connect, picked, servers } from './support.mjs';

// Creating, changing and deleting rules and rule groups on real servers. Every
// expectation here was seen on Firefly III 6.4.0 and 6.7.17; where the two
// differ, the test says so.
//
// Other test files use the same servers, and a rule fires on the transactions
// they create. So every rule of this file is inactive, fires on manual
// activation only, or looks for a word that only this file writes. Every name
// starts with "RuleW".

type Json = Record<string, unknown>;

/** A value the server takes for a trigger or an action of this keyword. */
function sample(keyword: string): string {
	if (/date|created_at|updated_at/.test(keyword)) return '2026-01-01';
	if (/amount|balance/.test(keyword)) return '10';
	if (/(^|_)id$/.test(keyword)) return '1';
	if (/currency/.test(keyword)) return 'EUR';
	if (keyword === 'transaction_type') return 'withdrawal';
	return 'rulew-zz';
}

describe.each(servers)('Rule and Rule Group, written, on Firefly III $version', (server) => {
	const firefly = connect(server);
	const old = server.version.startsWith('6.4.');
	const node = (parameters: Json) => firefly.run(parameters);
	const refused = (parameters: Json) => firefly.fail(parameters);
	const stored = (id: unknown) => firefly.attributes(`rules/${String(id)}`);
	const storedGroup = (id: unknown) => firefly.attributes(`rule-groups/${String(id)}`);

	let group = '';
	let other = '';
	let counter = 0;

	beforeAll(async () => {
		group = await firefly.create('rule-groups', { title: 'RuleW group' });
		other = await firefly.create('rule-groups', { title: 'RuleW other group' });
	});

	// Deleting a group deletes its rules: nothing of this file is left to fire.
	afterAll(async () => {
		await firefly.api('DELETE', `rule-groups/${group}`);
		await firefly.api('DELETE', `rule-groups/${other}`);
	});

	const triggers = (...entries: Json[]) => ({ trigger: entries });
	const actions = (...entries: Json[]) => ({ action: entries });

	/** The parameters of Rule → Create for a rule that never fires by itself. */
	const rule = (more: Json = {}): Json => ({
		resource: 'rule',
		operation: 'create',
		title: `RuleW ${++counter}`,
		ruleGroup: picked(group),
		firesOn: 'manual-activation',
		triggers: triggers({ type: 'description_contains', value: 'rulew-zz' }),
		actions: actions({ type: 'add_tag', value: 'rulew-tag' }),
		additionalFields: { active: false },
		...more,
	});

	/** Creates a rule with the node and returns its ID. */
	async function created(more: Json = {}): Promise<string> {
		const [record] = await node(rule(more));
		expect(typeof record.id).toBe('string');
		return String(record.id);
	}

	const update = (id: string, more: Json) =>
		node({ resource: 'rule', operation: 'update', ruleId: picked(id), ...more });

	/** What the server stored of each trigger or action, without what it adds itself. */
	const entries = (list: unknown) =>
		(list as Json[]).map((entry) => {
			const rest = { ...entry };
			for (const key of ['id', 'created_at', 'updated_at']) delete rest[key];
			return rest;
		});

	describe('Rule → Create', () => {
		it('creates a strict rule, which the API on its own would not', async () => {
			const [record] = await node(
				rule({ title: 'RuleW first', firesOn: 'store-journal', additionalFields: {} }),
			);
			expect(record).toMatchObject({
				title: 'RuleW first',
				rule_group_id: group,
				trigger: 'store-journal',
				active: true,
				strict: true,
				stop_processing: false,
			});
			const now = await stored(record.id);
			expect(now).toMatchObject({ title: 'RuleW first', strict: true, active: true });
			expect(entries(now.triggers)).toEqual([
				{
					type: 'description_contains',
					value: 'rulew-zz',
					prohibited: false,
					order: 1,
					active: true,
					stop_processing: false,
				},
			]);
			expect(entries(now.actions)).toEqual([
				{ type: 'add_tag', value: 'rulew-tag', order: 1, active: true, stop_processing: false },
			]);

			// What the node guards against: the API alone creates a rule that fires
			// when any one of its triggers matches.
			const bare = await firefly.create('rules', {
				title: 'RuleW made without strict',
				rule_group_id: group,
				trigger: 'manual-activation',
				active: false,
				triggers: [{ type: 'description_contains', value: 'rulew-zz' }],
				actions: [{ type: 'add_tag', value: 'rulew-tag' }],
			});
			expect((await stored(bare)).strict).toBe(false);
		});

		it('stores every additional field, and each way a rule can fire', async () => {
			const id = await created({
				firesOn: 'update-journal',
				additionalFields: {
					active: false,
					description: 'RuleW description',
					order: 1,
					stopProcessing: true,
					strict: false,
				},
			});
			expect(await stored(id)).toMatchObject({
				trigger: 'update-journal',
				active: false,
				description: 'RuleW description',
				order: 1,
				stop_processing: true,
				strict: false,
			});

			// The specification does not list manual activation.
			const manual = await created();
			expect(await stored(manual)).toMatchObject({ trigger: 'manual-activation', active: false });
		});

		it('puts a new rule last in its group unless it is given a place', async () => {
			const last = await created();
			const lastOrder = Number((await stored(last)).order);
			expect(lastOrder).toBeGreaterThan(1);
			const next = await created();
			expect(Number((await stored(next)).order)).toBe(lastOrder + 1);
		});

		it('stores the entries in the order given, with their options', async () => {
			const id = await created({
				triggers: triggers(
					{
						type: 'amount_more',
						value: 5,
						options: { active: false, prohibited: true, stopProcessing: true },
					},
					{ type: 'has_no_category', value: 'ignored' },
					{ type: 'description_starts', value: 'rulew-zz' },
				),
				actions: actions(
					{ type: 'clear_notes' },
					{ type: 'add_tag', value: 'rulew-b', options: { active: false, stopProcessing: true } },
				),
			});
			const now = await stored(id);
			expect(entries(now.triggers)).toEqual([
				{
					type: 'amount_more',
					value: '5',
					prohibited: true,
					order: 1,
					active: false,
					stop_processing: true,
				},
				// A trigger that takes no value is stored with "true".
				{
					type: 'has_no_category',
					value: 'true',
					prohibited: false,
					order: 2,
					active: true,
					stop_processing: false,
				},
				{
					type: 'description_starts',
					value: 'rulew-zz',
					prohibited: false,
					order: 3,
					active: true,
					stop_processing: false,
				},
			]);
			expect(entries(now.actions)).toEqual([
				{ type: 'clear_notes', value: '', order: 1, active: true, stop_processing: false },
				{ type: 'add_tag', value: 'rulew-b', order: 2, active: false, stop_processing: true },
			]);
		});

		// The list of the node comes from the configuration of the servers. This
		// is the proof that each server takes every keyword of it.
		it('creates a rule with every trigger the node offers', async () => {
			const refusedTypes: string[] = [];
			for (const option of TRIGGER_TYPES) {
				const type = String(option.value);
				const result = await firefly.api('POST', 'rules', {
					title: `RuleW trigger ${type}`,
					rule_group_id: group,
					trigger: 'manual-activation',
					active: false,
					triggers: [{ type, value: TRIGGERS_WITHOUT_VALUE.has(type) ? 'true' : sample(type) }],
					actions: [{ type: 'add_tag', value: 'rulew-tag' }],
				});
				if (result.status !== 200) refusedTypes.push(`${type}: ${JSON.stringify(result.json)}`);
			}
			if (old) {
				expect(refusedTypes).toHaveLength(1);
				expect(refusedTypes[0]).toContain('has_foreign_amount: ');
				expect(refusedTypes[0]).toContain('The selected triggers.0.type is invalid');
			} else {
				expect(refusedTypes).toEqual([]);
			}
		});

		it('creates a rule with every action the node offers', async () => {
			const unknown: string[] = [];
			const needsRecord: string[] = [];
			for (const option of ACTION_TYPES) {
				const type = String(option.value);
				const result = await firefly.api('POST', 'rules', {
					title: `RuleW action ${type}`,
					rule_group_id: group,
					trigger: 'manual-activation',
					active: false,
					triggers: [{ type: 'description_contains', value: 'rulew-zz' }],
					actions: [{ type, value: sample(type) }],
				});
				if (result.status === 200) continue;
				const text = JSON.stringify(result.json);
				if (text.includes('This value is invalid for the selected action')) needsRecord.push(type);
				else unknown.push(type);
			}
			// These want the name of a budget, a bill, an account or a piggy bank that exists.
			expect(needsRecord.sort()).toEqual([
				'convert_transfer',
				'link_to_bill',
				'set_budget',
				'update_piggy',
			]);
			expect(unknown).toEqual(old ? ['set_transaction_date'] : []);
		});

		// The specification lists these as actions. `user_action` is how the
		// server stores Fires On.
		it('gets a 422 for the actions the node leaves out', async () => {
			for (const type of ['append_description', 'move_descr_to_notes', 'user_action']) {
				const error = await refused(rule({ actions: actions({ type, value: 'x' }) }));
				expect(error.httpCode).toBe('422');
				expect(`${error.message} ${error.description ?? ''}`).toContain(
					'The selected actions.0.type is invalid',
				);
			}
		});

		it('takes another name of a trigger, which only an expression can give', async () => {
			const id = await created({
				triggers: triggers({ type: 'from_account_is', value: 'rulew-zz' }),
			});
			const [trigger] = entries((await stored(id)).triggers);
			expect(trigger).toMatchObject({ type: 'from_account_is', value: 'rulew-zz' });
		});

		it('passes on why Firefly III refused, in its own words', async () => {
			const first = rule();
			await node(first);
			for (const [parameters, reason] of [
				[
					rule({ triggers: triggers({ type: 'description_contains', value: '' }) }),
					"'triggers.0.value': The triggers.0.value must be at least 1 characters.",
				],
				[
					rule({ actions: actions({ type: 'set_category' }) }),
					"'actions.0.value': The actions.0.value field is required when actions.0.type is set_category.",
				],
				[
					rule({ triggers: triggers({ type: 'amount_more', value: 'a lot' }) }),
					"'triggers.0.value': This value is invalid for the selected trigger.",
				],
				[
					rule({ ruleGroup: picked('99999') }),
					"'rule_group_id': The value of rule group id is unknown.",
				],
				[first, "'title': This name is already in use."],
			] as const) {
				const error = await refused(parameters);
				expect(error.httpCode).toBe('422');
				expect(error.message).toBe(`Firefly III rejected the data: ${reason}`);
			}
		});
	});

	describe('Rule → Update', () => {
		it('changes one field and keeps the triggers and the actions', async () => {
			const id = await created();
			const before = await stored(id);
			const [record] = await update(id, { updateFields: { title: 'RuleW renamed' } });
			expect(record).toMatchObject({ id, title: 'RuleW renamed' });
			const now = await stored(id);
			expect(now.triggers).toEqual(before.triggers);
			expect(now.actions).toEqual(before.actions);
			expect(now).toMatchObject({ title: 'RuleW renamed', strict: true, active: false });
		});

		it('sets every field, then clears the description when it is left empty', async () => {
			const id = await created();
			await update(id, {
				updateFields: {
					active: false,
					description: 'RuleW set',
					order: 1,
					ruleGroup: picked(other),
					stopProcessing: true,
					strict: false,
				},
			});
			expect(await stored(id)).toMatchObject({
				active: false,
				description: 'RuleW set',
				order: 1,
				rule_group_id: other,
				stop_processing: true,
				strict: false,
			});

			await update(id, { updateFields: { description: '' } });
			const now = await stored(id);
			expect(now.description).toBe('');
			expect(now).toMatchObject({ rule_group_id: other, strict: false });
		});

		it('replaces the triggers and keeps the actions, and the other way round', async () => {
			const id = await created({
				actions: actions({ type: 'add_tag', value: 'rulew-a' }, { type: 'clear_notes' }),
			});
			const before = await stored(id);

			await update(id, {
				triggers: triggers(
					{ type: 'has_no_budget' },
					{ type: 'description_ends', value: 'rulew-zz', options: { prohibited: true } },
				),
			});
			let now = await stored(id);
			expect(entries(now.triggers)).toEqual([
				{
					type: 'has_no_budget',
					value: 'true',
					prohibited: false,
					order: 1,
					active: true,
					stop_processing: false,
				},
				{
					type: 'description_ends',
					value: 'rulew-zz',
					prohibited: true,
					order: 2,
					active: true,
					stop_processing: false,
				},
			]);
			expect(now.actions).toEqual(before.actions);

			await update(id, { actions: actions({ type: 'set_notes', value: 'rulew-note' }) });
			now = await stored(id);
			expect(entries(now.actions)).toEqual([
				{ type: 'set_notes', value: 'rulew-note', order: 1, active: true, stop_processing: false },
			]);
			expect(entries(now.triggers).map((entry) => entry.type)).toEqual([
				'has_no_budget',
				'description_ends',
			]);
		});

		// What the node guards against by sending "true" for a trigger without a
		// value, and by saying of every entry whether it is active.
		it('by itself, the server fails on a trigger without the value key, and 6.4.0 turns new actions off', async () => {
			const id = await created();
			const direct = await firefly.api('PUT', `rules/${id}`, {
				triggers: [{ type: 'has_no_budget' }],
			});
			expect(direct.status).toBe(500);

			await firefly.api('PUT', `rules/${id}`, { actions: [{ type: 'clear_notes', value: null }] });
			const [action] = entries((await stored(id)).actions);
			expect(action).toMatchObject({ type: 'clear_notes', active: !old });
		});

		it('changes when a rule fires, which 6.4.0 cannot', async () => {
			const id = await created({ firesOn: 'store-journal' });
			for (const firesOn of ['update-journal', 'manual-activation', 'store-journal']) {
				const parameters = {
					resource: 'rule',
					operation: 'update',
					ruleId: picked(id),
					updateFields: { firesOn },
				};
				if (old && firesOn !== 'store-journal') {
					// 6.4.0 takes nothing but `store-journal` on update.
					const error = await refused(parameters);
					expect(error.httpCode).toBe('422');
					expect(error.message).toBe(
						"Firefly III rejected the data: 'trigger': The selected trigger is invalid.",
					);
				} else {
					await node(parameters);
					expect((await stored(id)).trigger).toBe(firesOn);
				}
			}

			// Not even the value the rule already has.
			const updating = await created({ firesOn: 'update-journal' });
			const same = await firefly.api('PUT', `rules/${updating}`, { trigger: 'update-journal' });
			expect(same.status).toBe(old ? 422 : 200);
		});

		it('refuses an empty title and an empty rule group before any request', async () => {
			const id = await created();
			const title = await refused({
				resource: 'rule',
				operation: 'update',
				ruleId: picked(id),
				updateFields: { title: '' },
			});
			expect(title.message).toBe("'Title' cannot be empty");
			expect(title.httpCode).toBeUndefined();

			// What the server would say.
			const direct = await firefly.api('PUT', `rules/${id}`, { title: '' });
			expect(direct.status).toBe(422);
		});
	});

	describe('Rule → Create and Update using JSON', () => {
		it('gives the triggers and actions of one rule to another', async () => {
			const source = await created({
				triggers: triggers(
					{ type: 'amount_less', value: '7.5', options: { prohibited: true } },
					{ type: 'has_any_tag' },
				),
				actions: actions(
					{ type: 'remove_tag', value: 'rulew-x', options: { stopProcessing: true } },
					{ type: 'clear_category' },
				),
			});
			const [read] = await node({
				resource: 'rule',
				operation: 'get',
				ruleId: picked(source),
				output: 'raw',
			});
			const attributes = read.attributes as Json;

			const copy = await created({
				ruleInputMode: 'json',
				triggersJson: attributes.triggers,
				actionsJson: JSON.stringify(attributes.actions),
			});
			// Without the order numbers: when a rule is added to a group, the server
			// numbers the triggers of every rule in it again and counts one of its
			// own (how the rule fires), so the numbers of the first rule have a gap.
			const unnumbered = (list: unknown) =>
				entries(list).map((entry) => {
					const rest = { ...entry };
					delete rest.order;
					return rest;
				});
			const [first, second] = [await stored(source), await stored(copy)];
			expect(unnumbered(second.triggers)).toEqual(unnumbered(first.triggers));
			expect(unnumbered(second.actions)).toEqual(unnumbered(first.actions));
			expect(unnumbered(second.triggers)).toEqual([
				{
					type: 'amount_less',
					value: '7.5',
					prohibited: true,
					active: true,
					stop_processing: false,
				},
				{
					type: 'has_any_tag',
					value: 'true',
					prohibited: false,
					active: true,
					stop_processing: false,
				},
			]);

			const target = await created();
			await update(target, { ruleInputMode: 'json', triggersJson: attributes.triggers });
			const now = await stored(target);
			expect(unnumbered(now.triggers)).toEqual(unnumbered(first.triggers));
			expect(entries(now.actions)).toEqual([
				{ type: 'add_tag', value: 'rulew-tag', order: 1, active: true, stop_processing: false },
			]);
		});
	});

	describe('Rule → triggers that take no value under another name', () => {
		it('stores them from JSON that leaves the value out', async () => {
			const id = await created({
				ruleInputMode: 'json',
				triggersJson: [{ type: 'has_no_subscription' }, { type: 'has_any_notes' }],
				actionsJson: [{ type: 'add_tag', value: 'rulew-tag' }],
			});
			expect(entries((await stored(id)).triggers)).toMatchObject([
				{ type: 'has_no_subscription', value: 'true' },
				{ type: 'has_any_notes', value: 'true' },
			]);

			// What the node guards against: the server wants a value for them.
			const direct = await firefly.api('POST', 'rules', {
				title: `RuleW ${++counter}`,
				rule_group_id: group,
				trigger: 'manual-activation',
				active: false,
				triggers: [{ type: 'has_no_subscription', value: '' }],
				actions: [{ type: 'add_tag', value: 'rulew-tag' }],
			});
			expect(direct.status).toBe(422);
			expect(direct.text).toContain('triggers.0.value');
		});
	});

	describe('Rule → Delete', () => {
		it('deletes a rule', async () => {
			const id = await created();
			expect(await node({ resource: 'rule', operation: 'delete', ruleId: picked(id) })).toEqual([
				{ deleted: true },
			]);
			expect((await firefly.api('GET', `rules/${id}`)).status).toBe(404);

			const again = await refused({ resource: 'rule', operation: 'delete', ruleId: picked(id) });
			expect(again.httpCode).toBe('404');
		});
	});

	describe('Rule Group', () => {
		const groupNode = (operation: string, more: Json) =>
			node({ resource: 'ruleGroup', operation, ...more });

		it('creates a group, with and without its additional fields', async () => {
			const [plain] = await groupNode('create', { title: 'RuleW plain group' });
			expect(plain).toMatchObject({ title: 'RuleW plain group', active: true });
			expect(Number(plain.order)).toBeGreaterThan(2);

			const [full] = await groupNode('create', {
				title: 'RuleW full group',
				additionalFields: { active: false, description: 'RuleW about', order: 1 },
			});
			expect(await storedGroup(full.id)).toMatchObject({
				title: 'RuleW full group',
				active: false,
				description: 'RuleW about',
				order: 1,
			});

			const duplicate = await refused({
				resource: 'ruleGroup',
				operation: 'create',
				title: 'RuleW full group',
			});
			expect(duplicate.httpCode).toBe('422');
			expect(`${duplicate.message} ${duplicate.description ?? ''}`).toContain(
				'This name is already in use',
			);

			await firefly.api('DELETE', `rule-groups/${String(plain.id)}`);
			await firefly.api('DELETE', `rule-groups/${String(full.id)}`);
		});

		it('updates each field, and clears the description when it is left empty', async () => {
			const [made] = await groupNode('create', {
				title: 'RuleW changing group',
				additionalFields: { description: 'RuleW before' },
			});
			const id = String(made.id);
			const change = (updateFields: Json) =>
				groupNode('update', { ruleGroupId: picked(id), updateFields });

			const [renamed] = await change({ title: 'RuleW changed group' });
			expect(renamed).toMatchObject({ id, title: 'RuleW changed group' });
			expect(await storedGroup(id)).toMatchObject({ description: 'RuleW before', active: true });

			await change({ active: false, order: 1 });
			expect(await storedGroup(id)).toMatchObject({
				title: 'RuleW changed group',
				active: false,
				order: 1,
				description: 'RuleW before',
			});

			await change({ description: '' });
			expect((await storedGroup(id)).description).toBe('');

			const empty = await refused({
				resource: 'ruleGroup',
				operation: 'update',
				ruleGroupId: picked(id),
				updateFields: { title: '' },
			});
			expect(empty.message).toBe("'Title' cannot be empty");

			await firefly.api('DELETE', `rule-groups/${id}`);
		});

		it('deletes a group together with its rules', async () => {
			const [made] = await groupNode('create', { title: 'RuleW doomed group' });
			const id = String(made.id);
			const inside = await created({ ruleGroup: picked(id) });

			expect(await groupNode('delete', { ruleGroupId: picked(id) })).toEqual([{ deleted: true }]);
			expect((await firefly.api('GET', `rule-groups/${id}`)).status).toBe(404);
			expect((await firefly.api('GET', `rules/${inside}`)).status).toBe(404);
		});
	});
});
