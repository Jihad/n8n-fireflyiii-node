import { beforeAll, describe, expect, it } from 'vitest';

import { connect, picked, servers } from './support.mjs';

// Rule and Rule Group against real servers. Every expectation here was seen on
// Firefly III 6.4.0 and 6.7.17; where the two differ, the test says so.

type Json = Record<string, unknown>;

describe.each(servers)('Rule and Rule Group on Firefly III $version', (server) => {
	const firefly = connect(server);
	const node = (parameters: Json) => firefly.run(parameters);
	const refused = (parameters: Json) => firefly.fail(parameters);

	// Other test files use the same servers. Every name here starts with "Rule",
	// and every rule looks for a word that only this file writes, so a rule that
	// runs on every transaction of the server changes none of another file.
	let group = '';
	let rule = '';
	let first = '';
	let second = '';
	let january = '';
	let march = '';
	let other = '';
	let counter = 0;

	/** A rule that adds a tag of its own to every transaction with the word in its description. */
	async function makeRule(word: string, more: Json = {}): Promise<{ id: string; tag: string }> {
		const tag = `rule-live-${++counter}`;
		const id = await firefly.create('rules', {
			title: `Rule ${word} ${counter}`,
			rule_group_id: group,
			trigger: 'store-journal',
			active: true,
			strict: true,
			triggers: [{ type: 'description_contains', value: word }],
			actions: [{ type: 'add_tag', value: tag }],
			...more,
		});
		return { id, tag };
	}

	const spend = (description: string, date: string, source: string) =>
		firefly.create('transactions', {
			apply_rules: false,
			transactions: [
				{
					type: 'withdrawal',
					date,
					amount: '5',
					description,
					source_id: source,
					destination_name: 'Rule shop',
				},
			],
		});

	/** Which of the given transactions carry the tag. */
	async function tagged(tag: string, ...ids: string[]): Promise<string[]> {
		const found: string[] = [];
		for (const id of ids) {
			const [split] = await firefly.splits(id);
			if (Array.isArray(split.tags) && split.tags.includes(tag)) found.push(id);
		}
		return found;
	}

	const ids = (items: Json[]) => items.map((item) => String(item.id)).sort();

	beforeAll(async () => {
		group = await firefly.create('rule-groups', { title: 'Rule group for tests' });
		rule = (await makeRule('Rulelive')).id;
		first = await firefly.create('accounts', {
			name: 'Rule asset one',
			type: 'asset',
			account_role: 'defaultAsset',
		});
		second = await firefly.create('accounts', {
			name: 'Rule asset two',
			type: 'asset',
			account_role: 'defaultAsset',
		});
		january = await spend('Rulelive january', '2026-01-10', first);
		march = await spend('Rulelive march', '2026-03-10', first);
		other = await spend('Rulelive other account', '2026-03-12', second);
	});

	const both = () => `${first},${second}`;

	describe('Rule: Get and Get Many', () => {
		it('reads a rule with its triggers and actions', async () => {
			const [record] = await node({ resource: 'rule', operation: 'get', ruleId: picked(rule) });
			expect(record).toMatchObject({
				id: rule,
				rule_group_id: group,
				active: true,
				trigger: 'store-journal',
			});
			expect(record.triggers).toMatchObject([{ type: 'description_contains', value: 'Rulelive' }]);
			expect(record.actions).toMatchObject([{ type: 'add_tag' }]);
		});

		it('answers 404 for a rule that does not exist', async () => {
			const error = await refused({ resource: 'rule', operation: 'get', ruleId: picked('999999') });
			expect(error.httpCode).toBe('404');
		});

		it('lists all rules, and those of one group, page by page', async () => {
			const extra = await makeRule('Rulelive-list');
			const all = await node({ resource: 'rule', operation: 'getAll', returnAll: true });
			expect(ids(all)).toEqual(expect.arrayContaining([rule, extra.id]));

			const ofGroup = await node({
				resource: 'rule',
				operation: 'getAll',
				ruleFilterBy: 'ruleGroup',
				ruleGroupId: picked(group),
				returnAll: true,
			});
			expect(ids(ofGroup)).toEqual(expect.arrayContaining([rule, extra.id]));
			expect(ofGroup.every((item) => item.rule_group_id === group)).toBe(true);

			const one = await node({
				resource: 'rule',
				operation: 'getAll',
				ruleFilterBy: 'ruleGroup',
				ruleGroupId: picked(group),
				limit: 1,
			});
			expect(one).toHaveLength(1);
			await firefly.api('DELETE', `rules/${extra.id}`);
		});

		it('lists the rules that link transactions to a bill', async () => {
			const bill = await firefly.create('bills', {
				name: 'Rule bill',
				amount_min: '1',
				amount_max: '2',
				date: '2026-01-15',
				repeat_freq: 'monthly',
				active: true,
			});
			const linking = await firefly.create('rules', {
				title: 'Rule that links to the bill',
				rule_group_id: group,
				trigger: 'store-journal',
				active: true,
				triggers: [{ type: 'description_contains', value: 'Rulelive-bill' }],
				actions: [{ type: 'link_to_bill', value: 'Rule bill' }],
			});
			const found = await node({
				resource: 'rule',
				operation: 'getAll',
				ruleFilterBy: 'bill',
				billId: picked(bill),
			});
			expect(ids(found)).toEqual([linking]);
			await firefly.api('DELETE', `rules/${linking}`);
		});

		it('offers rules and rule groups in their pickers', async () => {
			expect(await firefly.search('searchRules', 'Rule Rulelive')).toContainEqual({
				name: 'Rule Rulelive 1',
				value: rule,
			});
			expect(await firefly.search('searchRuleGroups', 'Rule group')).toContainEqual({
				name: 'Rule group for tests',
				value: group,
			});
		});
	});

	describe('Rule Group: Get and Get Many', () => {
		it('reads a rule group', async () => {
			const [record] = await node({
				resource: 'ruleGroup',
				operation: 'get',
				ruleGroupId: picked(group),
			});
			expect(record).toMatchObject({ id: group, title: 'Rule group for tests', active: true });
		});

		it('lists the rule groups', async () => {
			const all = await node({ resource: 'ruleGroup', operation: 'getAll', returnAll: true });
			expect(ids(all)).toContain(group);
		});
	});

	// The same checks for a rule and for its group: the group holds that one rule
	// while they run.
	describe.each([
		{ resource: 'rule', label: 'Rule' },
		{ resource: 'ruleGroup', label: 'Rule Group' },
	])('$label: Test', ({ resource }) => {
		const test = (filters: Json, more: Json = {}) =>
			node({
				resource,
				operation: 'test',
				...(resource === 'rule' ? { ruleId: picked(rule) } : { ruleGroupId: picked(group) }),
				returnAll: true,
				filters,
				...more,
			});

		it('finds the transactions of the given accounts that the rule would change', async () => {
			expect(ids(await test({ accountIds: both() }))).toEqual([january, march, other].sort());
			expect(ids(await test({ accountIds: second }))).toEqual([other]);
		});

		it('changes nothing', async () => {
			await test({ accountIds: both() });
			const [split] = await firefly.splits(january);
			expect(split.tags).not.toContain('rule-live-1');
		});

		it('narrows by a range, by one end of it, and by a single day', async () => {
			const accountIds = both();
			expect(
				ids(await test({ accountIds, startDate: '2026-01-01', endDate: '2026-01-31' })),
			).toEqual([january]);
			expect(ids(await test({ accountIds, startDate: '2026-03-01' }))).toEqual(
				[march, other].sort(),
			);
			expect(ids(await test({ accountIds, endDate: '2026-01-31' }))).toEqual([january]);
			expect(
				ids(await test({ accountIds, startDate: '2026-03-10', endDate: '2026-03-10' })),
			).toEqual([march]);
		});

		// The server ignores `limit` and `page` here: the node cuts the list.
		it('returns no more than the limit', async () => {
			const limited = await test({ accountIds: both() }, { returnAll: false, limit: 2 });
			expect(limited).toHaveLength(2);
		});

		it('returns one item per split when asked to', async () => {
			const [item] = await test({ accountIds: second }, { options: { splitOut: true } });
			expect(item).toMatchObject({ transaction_id: other, description: 'Rulelive other account' });
		});

		// Where the versions differ: 6.4.0 finds nothing without accounts.
		it('without accounts, tests every account on newer versions and nothing on 6.4.0', async () => {
			const found = ids(await test({}));
			if (server.version.startsWith('6.4.')) {
				expect(found).toEqual([]);
			} else {
				expect(found).toEqual([january, march, other].sort());
			}
		});

		it('passes on the refusal of an account that does not exist', async () => {
			const error = await refused({
				resource,
				operation: 'test',
				...(resource === 'rule' ? { ruleId: picked(rule) } : { ruleGroupId: picked(group) }),
				filters: { accountIds: '999999' },
			});
			expect(error.httpCode).toBe('422');
			expect(error.message).toContain('Firefly III rejected the data');
		});
	});

	describe('Rule: Trigger', () => {
		const trigger = (id: string, filters: Json = {}) =>
			node({ resource: 'rule', operation: 'trigger', ruleId: picked(id), filters });

		it('changes only the transactions in the range', async () => {
			const { id, tag } = await makeRule('Rulelive');
			expect(await trigger(id, { startDate: '2026-01-01', endDate: '2026-01-31' })).toEqual([
				{ success: true },
			]);
			expect(await tagged(tag, january, march, other)).toEqual([january]);
			await firefly.api('DELETE', `rules/${id}`);
		});

		it('changes only the transactions of the given accounts', async () => {
			const { id, tag } = await makeRule('Rulelive');
			await trigger(id, { accountIds: second });
			expect(await tagged(tag, january, march, other)).toEqual([other]);
			await firefly.api('DELETE', `rules/${id}`);
		});

		it('takes one end of the range, and accounts with a range', async () => {
			const late = await makeRule('Rulelive');
			await trigger(late.id, { startDate: '2026-03-11' });
			expect(await tagged(late.tag, january, march, other)).toEqual([other]);
			await firefly.api('DELETE', `rules/${late.id}`);

			const narrow = await makeRule('Rulelive');
			await trigger(narrow.id, {
				accountIds: first,
				startDate: '2026-03-01',
				endDate: '2026-03-31',
			});
			expect(await tagged(narrow.tag, january, march, other)).toEqual([march]);
			await firefly.api('DELETE', `rules/${narrow.id}`);
		});

		it('runs on every transaction without filters', async () => {
			const { id, tag } = await makeRule('Rulelive');
			await trigger(id);
			expect(await tagged(tag, january, march, other)).toEqual([january, march, other]);
			await firefly.api('DELETE', `rules/${id}`);
		});

		it('changes nothing when the rule is switched off', async () => {
			const { id, tag } = await makeRule('Rulelive', { active: false });
			expect(await trigger(id)).toEqual([{ success: true }]);
			expect(await tagged(tag, january, march, other)).toEqual([]);
			await firefly.api('DELETE', `rules/${id}`);
		});

		it('answers 404 for a rule that does not exist', async () => {
			const error = await refused({
				resource: 'rule',
				operation: 'trigger',
				ruleId: picked('999999'),
			});
			expect(error.httpCode).toBe('404');
		});
	});

	describe('Rule Group: Trigger', () => {
		const trigger = (id: string, filters: Json = {}) =>
			node({ resource: 'ruleGroup', operation: 'trigger', ruleGroupId: picked(id), filters });

		/** A group of its own with one rule, so that nothing else runs with it. */
		async function ownGroup(): Promise<{ id: string; tag: string }> {
			const id = await firefly.create('rule-groups', { title: `Rule group ${++counter}` });
			const tag = `rule-live-${counter}`;
			await firefly.create('rules', {
				title: `Rule of group ${counter}`,
				rule_group_id: id,
				trigger: 'store-journal',
				active: true,
				triggers: [{ type: 'description_contains', value: 'Rulelive' }],
				actions: [{ type: 'add_tag', value: tag }],
			});
			return { id, tag };
		}

		// Audit D1: version 1 sent the range in the body, and the rules of the
		// group ran on every transaction.
		it('changes only the transactions in the range', async () => {
			const { id, tag } = await ownGroup();
			expect(await trigger(id, { startDate: '2026-01-01', endDate: '2026-01-31' })).toEqual([
				{ success: true },
			]);
			expect(await tagged(tag, january, march, other)).toEqual([january]);
		});

		it('changes only the transactions of the given accounts', async () => {
			const { id, tag } = await ownGroup();
			await trigger(id, { accountIds: first, startDate: '2026-03-01', endDate: '2026-03-31' });
			expect(await tagged(tag, january, march, other)).toEqual([march]);
		});

		it('runs on every transaction without filters', async () => {
			const { id, tag } = await ownGroup();
			await trigger(id);
			expect(await tagged(tag, january, march, other)).toEqual([january, march, other]);
		});

		it('passes on the error of a group that has no rules', async () => {
			const empty = await firefly.create('rule-groups', { title: 'Rule group without rules' });
			for (const operation of ['test', 'trigger']) {
				const error = await refused({
					resource: 'ruleGroup',
					operation,
					ruleGroupId: picked(empty),
				});
				expect(error.httpCode).toBe('500');
				expect(`${error.message} ${error.description ?? ''}`).toContain(
					'No rules in this rule group',
				);
			}
		});
	});
});
