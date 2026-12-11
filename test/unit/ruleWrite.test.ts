import type { IDataObject, INodeProperties } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';

import { router } from '../../nodes/FireFlyIII/actions/router';
import {
	ACTION_TYPES,
	TRIGGERS_WITHOUT_VALUE,
	TRIGGER_TYPES,
} from '../../nodes/FireFlyIII/actions/rule/keywords';
import { Fireflyiii } from '../../nodes/FireFlyIII/Fireflyiii.node';
import { failure } from '../support/expect-error';
import { fakeExecute } from '../support/fake-context';
import type { FakeSetup } from '../support/fake-context';
import { DateTime } from '../support/luxon.mjs';

// Create, Update and Delete of Rule and Rule Group. Their Get, Get Many, Test
// and Trigger are in rule.test.ts.

const API = 'https://firefly.test/api/v1';

async function run(setup: FakeSetup) {
	const { context, requests } = fakeExecute(setup);
	const [output] = await router.call(context);
	return { json: output.map((item) => item.json), requests, options: requests[0]?.options };
}

/** The message of an operation that must fail before anything is sent. */
async function refusal(setup: FakeSetup): Promise<string> {
	const { context, requests } = fakeExecute(setup);
	const error = await failure(router.call(context));
	expect(requests).toHaveLength(0);
	return error.message;
}

const picked = (value: string, mode = 'list') => ({ __rl: true, mode, value });

const properties = new Fireflyiii().description.properties;

function parametersOf(resource: string, operation: string): INodeProperties[] {
	return properties.filter((property) => {
		const show = property.displayOptions?.show ?? {};
		return (show.resource ?? []).includes(resource) && (show.operation ?? []).includes(operation);
	});
}
const namesOf = (list: INodeProperties[]) => list.map((property) => property.name);
const membersOf = (resource: string, operation: string, collection: string) =>
	(parametersOf(resource, operation).find((property) => property.name === collection)?.options ??
		[]) as INodeProperties[];
const sorted = (list: string[]) => [...list].sort();

const stored = {
	type: 'rules',
	id: '7',
	attributes: {
		title: 'Groceries',
		description: null,
		rule_group_id: '2',
		active: true,
		strict: true,
		trigger: 'store-journal',
		triggers: [{ id: '1', type: 'description_contains', value: 'market' }],
		actions: [{ id: '1', type: 'set_category', value: 'Groceries' }],
	},
};
const simplified = {
	id: '7',
	title: 'Groceries',
	rule_group_id: '2',
	active: true,
	strict: true,
	trigger: 'store-journal',
	triggers: [{ id: '1', type: 'description_contains', value: 'market' }],
	actions: [{ id: '1', type: 'set_category', value: 'Groceries' }],
};

const triggers = (...entries: IDataObject[]) => ({ trigger: entries });
const actions = (...entries: IDataObject[]) => ({ action: entries });

describe('Rule: the triggers and actions it offers', () => {
	// The numbers are those of the servers' own configuration: 144 triggers that
	// are not another name for one of the others, and 23 actions.
	it('offers every trigger and action of Firefly III once, in alphabetical order', () => {
		expect(TRIGGER_TYPES).toHaveLength(144);
		expect(ACTION_TYPES).toHaveLength(23);
		for (const list of [TRIGGER_TYPES, ACTION_TYPES]) {
			const names = list.map((option) => option.name);
			expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
			expect(new Set(names).size).toBe(names.length);
			expect(new Set(list.map((option) => option.value)).size).toBe(list.length);
		}
	});

	it('says which triggers take no value, and which keywords 6.4.0 does not know', () => {
		const withoutValue = TRIGGER_TYPES.filter((option) =>
			option.description?.startsWith('Takes no value'),
		).map((option) => String(option.value));
		expect(withoutValue).toHaveLength(22);
		expect(sorted(withoutValue)).toEqual(sorted([...TRIGGERS_WITHOUT_VALUE]));

		const newer = [...TRIGGER_TYPES, ...ACTION_TYPES]
			.filter((option) => option.description?.includes('6.4.0'))
			.map((option) => option.value);
		expect(newer).toEqual(['has_foreign_amount', 'set_transaction_date']);
	});

	// `user_action` is how the server stores Fires On. The four actions are in
	// the specification, and both servers answer 422 to them.
	it('leaves out what the servers refuse or manage themselves', () => {
		const offered = [...TRIGGER_TYPES, ...ACTION_TYPES].map((option) => option.value);
		for (const keyword of [
			'user_action',
			'append_description',
			'prepend_notes',
			'move_descr_to_notes',
			'set_foreign_amount',
		]) {
			expect(offered).not.toContain(keyword);
		}
	});
});

describe('Rule: what the form offers', () => {
	it('asks for the title, the group and when the rule fires, then for triggers and actions', () => {
		const create = parametersOf('rule', 'create');
		expect(namesOf(create)).toEqual([
			'title',
			'ruleGroup',
			'firesOn',
			'ruleInputMode',
			'triggers',
			'actions',
			'triggersJson',
			'actionsJson',
			'additionalFields',
			'options',
		]);
		for (const name of ['title', 'ruleGroup', 'firesOn']) {
			expect(create.find((property) => property.name === name)?.required).toBe(true);
		}
		expect(namesOf(membersOf('rule', 'create', 'additionalFields'))).toEqual([
			'active',
			'description',
			'order',
			'stopProcessing',
			'strict',
		]);
	});

	it('shows the lists of fields or the JSON lists, never both', () => {
		for (const operation of ['create', 'update']) {
			const byName = new Map(
				parametersOf('rule', operation).map((property) => [property.name, property]),
			);
			expect(byName.get('ruleInputMode')).toMatchObject({ noDataExpression: true });
			for (const name of ['triggers', 'actions']) {
				expect(byName.get(name)?.displayOptions?.show?.ruleInputMode).toEqual(['fields']);
				expect(byName.get(`${name}Json`)?.displayOptions?.show?.ruleInputMode).toEqual(['json']);
			}
		}
	});

	it('hides the value of a trigger that takes none', () => {
		const list = parametersOf('rule', 'create').find((property) => property.name === 'triggers');
		const [row] = (list?.options ?? []) as Array<{ values: INodeProperties[] }>;
		expect(namesOf(row.values)).toEqual(['type', 'value', 'options']);
		const hidden = row.values[1].displayOptions?.hide?.type ?? [];
		expect(hidden).toContain('has_no_category');
		expect(hidden).toHaveLength(22);
	});

	it('offers every field on update, in alphabetical order', () => {
		expect(namesOf(membersOf('rule', 'update', 'updateFields'))).toEqual([
			'active',
			'description',
			'firesOn',
			'order',
			'ruleGroup',
			'stopProcessing',
			'strict',
			'title',
		]);
		expect(namesOf(membersOf('ruleGroup', 'create', 'additionalFields'))).toEqual([
			'active',
			'description',
			'order',
		]);
		expect(namesOf(membersOf('ruleGroup', 'update', 'updateFields'))).toEqual([
			'active',
			'description',
			'order',
			'title',
		]);
	});

	it('says on Rule Group → Delete that the rules go with it', () => {
		const [group] = parametersOf('ruleGroup', 'delete');
		expect(group.description).toContain('deletes the rules of the group');
	});
});

describe('Rule: Create', () => {
	const create = (rest: IDataObject = {}): IDataObject => ({
		resource: 'rule',
		operation: 'create',
		title: 'Groceries',
		ruleGroup: picked('2'),
		firesOn: 'store-journal',
		ruleInputMode: 'fields',
		triggers: triggers({ type: 'description_contains', value: 'market' }),
		actions: actions({ type: 'set_category', value: 'Groceries' }),
		...rest,
	});

	// The API on its own creates a rule that fires when one trigger matches.
	it('creates a strict rule from one trigger and one action', async () => {
		const { json, options } = await run({
			parameters: create(),
			reply: () => ({ body: { data: stored } }),
		});
		expect(options).toMatchObject({ method: 'POST', url: `${API}/rules` });
		expect(options.headers).toMatchObject({ 'Content-Type': 'application/json' });
		expect(options.body).toEqual({
			title: 'Groceries',
			rule_group_id: '2',
			trigger: 'store-journal',
			strict: true,
			triggers: [{ type: 'description_contains', value: 'market', active: true }],
			actions: [{ type: 'set_category', value: 'Groceries', active: true }],
		});
		expect(json).toEqual([simplified]);
	});

	it('sends every additional field under the key Firefly III takes', async () => {
		const { options } = await run({
			parameters: create({
				firesOn: 'manual-activation',
				additionalFields: {
					active: false,
					description: 'Weekly shopping',
					order: 3,
					stopProcessing: true,
					strict: false,
				},
			}),
		});
		expect(options.body).toMatchObject({
			trigger: 'manual-activation',
			active: false,
			description: 'Weekly shopping',
			order: 3,
			stop_processing: true,
			strict: false,
		});
	});

	// Whether an entry is active is always said: on update, 6.4.0 stores an
	// action without that key inactive.
	it('keeps the order of the entries, and sends their other options only when added', async () => {
		const { options } = await run({
			parameters: create({
				triggers: triggers(
					{
						type: 'amount_more',
						value: 5,
						options: { active: false, prohibited: true, stopProcessing: true },
					},
					{ type: 'description_starts', value: 'Market', options: {} },
					{ type: 'tag_is', value: 'food' },
				),
				actions: actions(
					{ type: 'add_tag', value: 'checked', options: { active: false, stopProcessing: true } },
					{ type: 'set_notes', value: true },
				),
			}),
		});
		expect(options.body).toMatchObject({ title: 'Groceries' });
		const body = options.body as IDataObject;
		expect(body.triggers).toEqual([
			{
				type: 'amount_more',
				value: '5',
				active: false,
				prohibited: true,
				stop_processing: true,
			},
			{ type: 'description_starts', value: 'Market', active: true },
			{ type: 'tag_is', value: 'food', active: true },
		]);
		expect(body.actions).toEqual([
			{ type: 'add_tag', value: 'checked', active: false, stop_processing: true },
			{ type: 'set_notes', value: 'true', active: true },
		]);
	});

	// Both servers store "true" for such a trigger and answer 422 to anything
	// else. Without the key, an update gives HTTP 500.
	it('sends true as the value of a trigger that takes none, whatever was entered', async () => {
		const { options } = await run({
			parameters: create({
				triggers: triggers(
					{ type: 'has_no_category' },
					{ type: 'has_attachments', value: 'left over from another type' },
				),
			}),
		});
		expect(options.body).toMatchObject({
			triggers: [
				{ type: 'has_no_category', value: 'true' },
				{ type: 'has_attachments', value: 'true' },
			],
		});
	});

	// An action without the key gives HTTP 500, also one that needs no value.
	it('always sends the value key: null for an action, empty text for a trigger', async () => {
		const { options } = await run({
			parameters: create({
				triggers: triggers({ type: 'description_contains', value: '' }),
				actions: actions({ type: 'clear_category' }, { type: 'remove_all_tags', value: ' ' }),
			}),
		});
		expect(options.body).toMatchObject({
			triggers: [{ type: 'description_contains', value: '' }],
			actions: [
				{ type: 'clear_category', value: null },
				{ type: 'remove_all_tags', value: null },
			],
		});
	});

	// The server knows about ninety other names for its triggers, and newer
	// versions may know more keywords.
	it('passes on a keyword that the list does not offer', async () => {
		const { options } = await run({
			parameters: create({
				triggers: triggers({ type: 'from_account_is', value: 'Checking' }),
				actions: actions({ type: 'some_new_action', value: 'x' }),
			}),
		});
		expect(options.body).toMatchObject({
			triggers: [{ type: 'from_account_is', value: 'Checking' }],
			actions: [{ type: 'some_new_action', value: 'x' }],
		});
	});

	it.each([
		[{ title: ' ' }, "'Title' is required"],
		[{ ruleGroup: picked('') }, "'Rule Group' is required"],
		[{ triggers: {} }, 'Add at least one trigger'],
		[{ actions: actions() }, 'Add at least one action'],
		[{ firesOn: 'sometimes' }, /^'Fires On' must be one of manual-activation, store-journal/],
		[{ triggers: triggers({ type: '', value: 'x' }) }, /^Trigger 1 needs a 'type'/],
		[
			{ actions: actions({ type: 'set_category' }, { type: 'Set Category', value: 'x' }) },
			'\'type\' of Action 2 must be a keyword such as set_category, but got "Set Category"',
		],
		[
			{ triggers: triggers({ type: 'tag_is', value: { name: 'food' } }) },
			"'value' of Trigger 1 must be text, but got an object",
		],
		[
			{ triggers: triggers({ type: 'tag_is', value: 'x', options: { active: 'maybe' } }) },
			'\'active\' of Trigger 1 must be true or false, but got "maybe"',
		],
		[{ ruleGroup: picked('Household', 'id') }, /^The ID in 'Rule Group' must be a whole number/],
	])('refuses %j before any request', async (changed, message) => {
		const text = await refusal({ parameters: create(changed) });
		if (typeof message === 'string') expect(text).toBe(message);
		else expect(text).toMatch(message);
	});

	// `{{ $today }}` is a date with a time in a form row, and a Luxon DateTime
	// in the JSON of an expression. Other text is for Firefly III to read.
	it('gives a trigger or an action that takes a day the day in the workflow timezone', async () => {
		const { options } = await run({
			timezone: 'America/New_York',
			parameters: create({
				triggers: triggers(
					{ type: 'date_after', value: '2026-03-02T02:00:00.000+00:00' },
					{ type: 'created_at_on', value: 'today' },
					{ type: 'description_contains', value: '2026-03-02T02:00:00.000+00:00' },
				),
				actions: actions({ type: 'set_transaction_date', value: '2026-03-05' }),
			}),
		});
		expect(options.body).toMatchObject({
			triggers: [
				{ type: 'date_after', value: '2026-03-01' },
				{ type: 'created_at_on', value: 'today' },
				{ type: 'description_contains', value: '2026-03-02T02:00:00.000+00:00' },
			],
			actions: [{ type: 'set_transaction_date', value: '2026-03-05' }],
		});

		const fromJson = await run({
			timezone: 'America/New_York',
			parameters: create({
				ruleInputMode: 'json',
				triggers: {},
				actions: {},
				triggersJson: [
					{ type: 'book_date_before', value: DateTime.fromISO('2026-03-02T02:00:00.000Z') },
				] as unknown as IDataObject[string],
				actionsJson: '{ "type": "clear_notes" }',
			}),
		});
		expect(fromJson.options.body).toMatchObject({
			triggers: [{ type: 'book_date_before', value: '2026-03-01' }],
		});

		expect(
			await refusal({
				parameters: create({ triggers: triggers({ type: 'date_on', value: { year: 2026 } }) }),
			}),
		).toBe("'value' of Trigger 1 must be a date, but got an object");
	});

	describe('using JSON', () => {
		const json = (triggersJson: unknown, actionsJson: unknown, rest: IDataObject = {}) =>
			create({
				ruleInputMode: 'json',
				triggers: {},
				actions: {},
				triggersJson: triggersJson as IDataObject[string],
				actionsJson: actionsJson as IDataObject[string],
				...rest,
			});

		it('takes the lists as text', async () => {
			const { options } = await run({
				parameters: json(
					'[{ "type": "description_contains", "value": "market", "prohibited": true }]',
					'{ "type": "clear_notes" }',
				),
			});
			expect(options.body).toMatchObject({
				triggers: [{ type: 'description_contains', value: 'market', prohibited: true }],
				actions: [{ type: 'clear_notes', value: null }],
			});
		});

		// So that the triggers of one rule can be given to another.
		it('takes what Get returns, without the keys the server works out', async () => {
			const { options } = await run({
				parameters: json(
					[
						{
							id: '619',
							created_at: '2026-12-11T14:38:28+00:00',
							updated_at: '2026-12-11T14:38:28+00:00',
							type: 'has_no_category',
							value: 'true',
							prohibited: false,
							order: 1,
							active: true,
							stop_processing: false,
						},
					],
					[{ id: '310', type: 'clear_notes', value: '', order: 2, active: true }],
				),
			});
			// Compared as a whole: a key that was left in must make this fail.
			const body = options.body as IDataObject;
			expect(body.triggers).toEqual([
				{
					type: 'has_no_category',
					value: 'true',
					prohibited: false,
					active: true,
					stop_processing: false,
				},
			]);
			expect(body.actions).toEqual([{ type: 'clear_notes', value: null, active: true }]);
		});

		// The server knows other names for some triggers. They are not offered,
		// but JSON or an expression can give one.
		it('gives "true" to another name of a trigger that takes no value', async () => {
			const { options } = await run({
				parameters: json(
					[{ type: 'has_no_subscription' }, { type: 'has_notes', value: 'anything' }],
					'{ "type": "clear_notes" }',
				),
			});
			expect((options.body as IDataObject).triggers).toEqual([
				{ type: 'has_no_subscription', value: 'true', active: true },
				{ type: 'has_notes', value: 'true', active: true },
			]);
		});

		it('says which entry of a list is not an object', async () => {
			expect(await refusal({ parameters: json('[{ "type": "exists" }, null]', '[]') })).toBe(
				"'Triggers (JSON)' must be a list of objects, but entry 2 is null",
			);
		});

		it('does not read the lists of fields', async () => {
			const { options } = await run({
				parameters: json('[{ "type": "tag_is", "value": "a" }]', '[{ "type": "clear_budget" }]', {
					triggers: triggers({ type: 'description_is', value: 'ignored' }),
				}),
			});
			expect(options.body).toMatchObject({ triggers: [{ type: 'tag_is', value: 'a' }] });
		});

		it.each([
			['[{ "type": ', '[]', "'Triggers (JSON)' is not valid JSON"],
			[
				'[]',
				'"clear_notes"',
				'\'Actions (JSON)\' must be a list of objects, but got "clear_notes"',
			],
			['[]', '[{ "type": "clear_notes" }]', 'Add at least one trigger'],
			['[{ "type": "tag_is", "value": "a" }]', '', 'Add at least one action'],
			[
				'[{ "type": "tag_is", "value": "a", "stop_procesing": true }]',
				'[{ "type": "clear_notes" }]',
				"Trigger 1 has the key 'stop_procesing', which Firefly III does not take",
			],
			[
				'[{ "type": "tag_is", "value": "a" }]',
				'[{ "type": "clear_notes" }, { "type": "add_tag", "value": "a", "prohibited": true }]',
				"Action 2 has the key 'prohibited', which Firefly III does not take",
			],
			[
				'[{ "value": "a" }]',
				'[{ "type": "clear_notes" }]',
				"Trigger 1 needs a 'type', such as description_contains",
			],
		])('refuses %j and %j', async (triggersJson, actionsJson, message) => {
			expect(await refusal({ parameters: json(triggersJson, actionsJson) })).toBe(message);
		});
	});
});

describe('Rule: Update', () => {
	const update = (rest: IDataObject = {}): IDataObject => ({
		resource: 'rule',
		operation: 'update',
		ruleId: picked('7'),
		...rest,
	});

	it('sends only the fields that were added, and keeps triggers and actions', async () => {
		const { json, options } = await run({
			parameters: update({ updateFields: { title: 'Food' } }),
			reply: () => ({ body: { data: stored } }),
		});
		expect(options).toMatchObject({ method: 'PUT', url: `${API}/rules/7` });
		expect(options.headers).toMatchObject({ 'Content-Type': 'application/json' });
		expect(options.body).toEqual({ title: 'Food' });
		expect(json).toEqual([simplified]);
	});

	// An expression that finds nothing leaves a list as it is, as an empty field does.
	it('keeps a list whose JSON comes from an expression without a result', async () => {
		const { options } = await run({
			parameters: update({
				ruleInputMode: 'json',
				triggersJson: undefined,
				actionsJson: null,
				updateFields: { title: 'Food' },
			}),
		});
		expect(options.body).toEqual({ title: 'Food' });
	});

	it('refuses a list of rows that an expression replaced with something else', async () => {
		expect(
			await refusal({
				parameters: update({
					updateFields: { title: 'Food' },
					triggers: [{ type: 'exists' }] as unknown as IDataObject,
				}),
			}),
		).toBe("'Triggers' must be the list the form builds, but got a list");
	});

	it('sends every field under the key Firefly III takes', async () => {
		const everyField = {
			active: false,
			description: 'Weekly shopping',
			firesOn: 'update-journal',
			order: 2,
			ruleGroup: picked('5'),
			stopProcessing: true,
			strict: false,
			title: 'Food',
		};
		expect(sorted(namesOf(membersOf('rule', 'update', 'updateFields')))).toEqual(
			sorted(Object.keys(everyField)),
		);
		const { options } = await run({ parameters: update({ updateFields: everyField }) });
		expect(options.body).toEqual({
			active: false,
			description: 'Weekly shopping',
			trigger: 'update-journal',
			order: 2,
			rule_group_id: '5',
			stop_processing: true,
			strict: false,
			title: 'Food',
		});
	});

	// Firefly III replaces all triggers when it gets any, and keeps a list that
	// is not sent.
	it('replaces the triggers alone, the actions alone, or both', async () => {
		const onlyTriggers = await run({
			parameters: update({ triggers: triggers({ type: 'has_no_budget' }), actions: {} }),
		});
		expect(onlyTriggers.options.body).toEqual({
			triggers: [{ type: 'has_no_budget', value: 'true', active: true }],
		});

		const onlyActions = await run({
			parameters: update({ actions: actions({ type: 'set_budget', value: 'Food' }) }),
		});
		expect(onlyActions.options.body).toEqual({
			actions: [{ type: 'set_budget', value: 'Food', active: true }],
		});

		const both = await run({
			parameters: update({
				ruleInputMode: 'json',
				triggersJson: [{ type: 'tag_is', value: 'a' }],
				actionsJson: '[{ "type": "clear_notes" }]',
				updateFields: { strict: true },
			}),
		});
		expect(both.options.body).toEqual({
			strict: true,
			triggers: [{ type: 'tag_is', value: 'a', active: true }],
			actions: [{ type: 'clear_notes', value: null, active: true }],
		});
	});

	// Checked on 6.4.0 and 6.7.17: null clears the description.
	it('clears the description when it is left empty', async () => {
		const { options } = await run({ parameters: update({ updateFields: { description: '' } }) });
		expect(options.body).toEqual({ description: null });
	});

	it.each([
		[{ updateFields: { title: '' } }, "'Title' cannot be empty"],
		[{ updateFields: { ruleGroup: picked('') } }, "'Rule Group' cannot be empty"],
		[{}, "Add at least one field to 'Update Fields', a trigger or an action"],
		[
			{ ruleInputMode: 'json', triggersJson: '[]', actionsJson: '' },
			"Add at least one field to 'Update Fields', a trigger or an action",
		],
		[
			{ triggers: triggers({ value: 'x' }) },
			"Trigger 1 needs a 'type', such as description_contains",
		],
	])('refuses %j before any request', async (changed, message) => {
		expect(await refusal({ parameters: update(changed) })).toBe(message);
	});

	it('does not send the strictness it gives a new rule', async () => {
		const { options } = await run({ parameters: update({ updateFields: { active: true } }) });
		expect(options.body).toEqual({ active: true });
	});
});

describe('Rule: the Strict field', () => {
	const strictOf = (operation: string, collection: string) =>
		membersOf('rule', operation, collection).find((property) => property.name === 'strict');

	it('says what the node does on Create only where a rule is created', () => {
		expect(strictOf('create', 'additionalFields')?.description).toContain('The node creates');
		expect(strictOf('update', 'updateFields')?.description).toBe(
			'Whether a transaction must match every trigger. When off, one trigger is enough.',
		);
		const order = membersOf('rule', 'update', 'updateFields').find(
			(property) => property.name === 'order',
		);
		expect(order?.description).not.toContain('new rule');
	});
});

describe('Rule: Delete', () => {
	it('deletes the rule and says so', async () => {
		const { json, options } = await run({
			parameters: { resource: 'rule', operation: 'delete', ruleId: picked('7') },
			reply: () => ({ statusCode: 204, headers: {}, body: '' }),
		});
		expect(options).toMatchObject({ method: 'DELETE', url: `${API}/rules/7` });
		expect(json).toEqual([{ deleted: true }]);
	});
});

describe('Rule Group: Create, Update and Delete', () => {
	const group = {
		type: 'rule_groups',
		id: '2',
		attributes: { title: 'Household', description: null, order: 1, active: true },
	};
	const simplifiedGroup = { id: '2', title: 'Household', order: 1, active: true };
	const params = (operation: string, rest: IDataObject = {}): IDataObject => ({
		resource: 'ruleGroup',
		operation,
		...rest,
	});

	it('creates a group from its title', async () => {
		const { json, options } = await run({
			parameters: params('create', { title: 'Household' }),
			reply: () => ({ body: { data: group } }),
		});
		expect(options).toMatchObject({ method: 'POST', url: `${API}/rule-groups` });
		expect(options.body).toEqual({ title: 'Household' });
		expect(json).toEqual([simplifiedGroup]);
	});

	it('sends the additional fields of a new group', async () => {
		const { options } = await run({
			parameters: params('create', {
				title: 'Household',
				additionalFields: { active: false, description: 'Bills and food', order: 2 },
			}),
		});
		expect(options.body).toEqual({
			title: 'Household',
			active: false,
			description: 'Bills and food',
			order: 2,
		});
	});

	it('refuses a group without a title', async () => {
		expect(await refusal({ parameters: params('create', { title: '' }) })).toBe(
			"'Title' is required",
		);
	});

	it('updates only the fields that were added', async () => {
		const update = (updateFields: IDataObject) =>
			params('update', { ruleGroupId: picked('2'), updateFields });
		const { json, options } = await run({
			parameters: update({ order: 3 }),
			reply: () => ({ body: { data: group } }),
		});
		expect(options).toMatchObject({ method: 'PUT', url: `${API}/rule-groups/2` });
		expect(options.body).toEqual({ order: 3 });
		expect(json).toEqual([simplifiedGroup]);

		const all = await run({
			parameters: update({ active: false, description: '', order: 1, title: 'Home' }),
		});
		expect(all.options.body).toEqual({ active: false, description: null, order: 1, title: 'Home' });

		expect(await refusal({ parameters: update({ title: ' ' }) })).toBe("'Title' cannot be empty");
		expect(await refusal({ parameters: update({}) })).toBe(
			"Add at least one field to 'Update Fields'",
		);
	});

	it('deletes the group and says so', async () => {
		const { json, options } = await run({
			parameters: params('delete', { ruleGroupId: picked('2') }),
			reply: () => ({ statusCode: 204, headers: {}, body: '' }),
		});
		expect(options).toMatchObject({ method: 'DELETE', url: `${API}/rule-groups/2` });
		expect(json).toEqual([{ deleted: true }]);
	});
});
