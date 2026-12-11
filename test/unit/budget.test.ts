import type { IDataObject, INodeProperties, INodePropertyOptions } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';

import { router } from '../../nodes/FireFlyIII/actions/router';
import { Fireflyiii } from '../../nodes/FireFlyIII/Fireflyiii.node';
import { failure } from '../support/expect-error';
import { fakeExecute } from '../support/fake-context';
import type { FakeSetup } from '../support/fake-context';
import { DateTime } from '../support/luxon.mjs';

const API = 'https://firefly.test/api/v1';

async function run(setup: FakeSetup) {
	const { context, requests } = fakeExecute(setup);
	const [output] = await router.call(context);
	return { json: output.map((item) => item.json), requests, options: requests[0]?.options };
}

/** The message of an operation that must fail, and what it sent before it did. */
async function failing(setup: FakeSetup) {
	const { context, requests } = fakeExecute(setup);
	const error = await failure(router.call(context));
	return { message: error.message, sent: requests.map((request) => request.options.method) };
}

/** The message of an operation that must fail before anything is sent. */
async function refusal(setup: FakeSetup): Promise<string> {
	const { message, sent } = await failing(setup);
	expect(sent).toEqual([]);
	return message;
}

const params = (operation: string, rest: IDataObject = {}): IDataObject => ({
	resource: 'budget',
	operation,
	...rest,
});

const picked = (value: string, mode = 'list') => ({ __rl: true, mode, value });

const record = (id: string, attributes: IDataObject) => ({
	type: 'budgets',
	id,
	attributes,
	links: { self: `${API}/budgets/${id}` },
});

const groceries = record('3', {
	name: 'Groceries',
	active: true,
	order: 1,
	notes: null,
	auto_budget_type: null,
	auto_budget_period: null,
	auto_budget_amount: null,
	currency_code: null,
	spent: null,
});
const simplifiedGroceries = { id: '3', name: 'Groceries', active: true, order: 1 };

/** A budget that has an auto-budget, as both servers return it. */
const rent = record('4', {
	name: 'Rent',
	active: true,
	auto_budget_type: 'reset',
	auto_budget_period: 'monthly',
	auto_budget_amount: '100',
	currency_code: 'USD',
});

const onePage = (...records: IDataObject[]) => ({
	body: { data: records, meta: { pagination: { current_page: 1, total_pages: 1 } } },
});

const currency = (code: string) => ({ type: 'currencies', id: code, attributes: { code } });

// The description, as the editor and the readers see it.

const properties = new Fireflyiii().description.properties;

/** The parameters of a Budget operation: its own, or those of one of its collections. */
function parameters(operation: string, collection?: string): INodeProperties[] {
	const own = properties.filter((property) => {
		const show = property.displayOptions?.show ?? {};
		return (show.resource ?? []).includes('budget') && (show.operation ?? []).includes(operation);
	});
	if (collection === undefined) return own;
	const found = own.find((property) => property.name === collection);
	expect(found?.type, `${operation}: ${collection}`).toBe('collection');
	return (found?.options ?? []) as INodeProperties[];
}

const namesOf = (list: INodeProperties[]) => list.map((property) => property.name);

/** The values an options parameter of a collection offers. */
function offered(operation: string, collection: string, name: string): string[] {
	const property = parameters(operation, collection).find((candidate) => candidate.name === name);
	expect(property?.type, `${operation}: ${name}`).toBe('options');
	const options = (property?.options ?? []) as INodePropertyOptions[];
	return options.map((option) => String(option.value));
}

const sorted = (list: string[]) => [...list].sort((a, b) => a.localeCompare(b));

// What Firefly III 6.4.0 and 6.7.17 take, on create and on update alike: every
// value was sent to both (test/live/budget.test.ts). The specification has no
// `adjusted` and spells the half year `half-year`, which both answer with 422.
const TYPES = ['adjusted', 'none', 'reset', 'rollover'];
const PERIODS = ['daily', 'half_year', 'monthly', 'quarterly', 'weekly', 'yearly'];

const OPERATIONS = ['create', 'delete', 'get', 'getAll', 'update'];

describe('Budget: what the form offers', () => {
	it('registers the five operations', () => {
		const operation = properties.find(
			(property) =>
				property.name === 'operation' &&
				(property.displayOptions?.show?.resource ?? []).includes('budget'),
		);
		const options = (operation?.options ?? []) as INodePropertyOptions[];
		expect(options.map((option) => [option.name, option.value, option.action])).toEqual([
			['Create', 'create', 'Create budget'],
			['Delete', 'delete', 'Delete budget'],
			['Get', 'get', 'Get budget'],
			['Get Many', 'getAll', 'Get many budgets'],
			['Update', 'update', 'Update budget'],
		]);
	});

	it.each([
		['create', 'additionalFields'],
		['update', 'updateFields'],
	])('offers on %s the auto-budget types and periods the server takes', (operation, collection) => {
		expect(sorted(offered(operation, collection, 'autoBudgetType'))).toEqual(TYPES);
		expect(sorted(offered(operation, collection, 'autoBudgetPeriod'))).toEqual(PERIODS);
		expect(offered(operation, collection, 'autoBudgetPeriod')).not.toContain('half-year');
	});

	it('has the name as a parameter of its own on create and among the fields on update', () => {
		const name = parameters('create').find((property) => property.name === 'name');
		expect(name?.required).toBe(true);
		expect(namesOf(parameters('create', 'additionalFields'))).not.toContain('name');
		expect(namesOf(parameters('update', 'updateFields'))).toContain('name');
	});

	it('offers no Order, which the server ignores on create and on update', () => {
		expect(namesOf(parameters('create', 'additionalFields'))).not.toContain('order');
		expect(namesOf(parameters('update', 'updateFields'))).not.toContain('order');
	});

	it('picks the currency of an auto-budget by its code', () => {
		for (const [operation, collection] of [
			['create', 'additionalFields'],
			['update', 'updateFields'],
		]) {
			const currencyPicker = parameters(operation, collection).find(
				(property) => property.name === 'autoBudgetCurrency',
			);
			expect(currencyPicker?.type).toBe('resourceLocator');
			expect(currencyPicker?.required).toBe(false);
			expect(currencyPicker?.modes?.map((mode) => mode.name)).toEqual(['list', 'code']);
		}
	});

	it('takes the two dates as options of Get and Get Many, not as filters', () => {
		for (const operation of ['get', 'getAll']) {
			expect(namesOf(parameters(operation, 'options')), operation).toEqual([
				'endDate',
				'startDate',
				'traceId',
			]);
			expect(namesOf(parameters(operation)), operation).not.toContain('filters');
		}
		expect(namesOf(parameters('getAll'))).toEqual(
			expect.arrayContaining(['returnAll', 'limit', 'output', 'fields', 'options']),
		);
	});

	it('offers Output on the operations that read, and not on those that write', () => {
		for (const operation of ['get', 'getAll']) {
			expect(namesOf(parameters(operation)), operation).toContain('output');
		}
		for (const operation of ['create', 'update', 'delete']) {
			expect(namesOf(parameters(operation)), operation).not.toContain('output');
		}
	});

	it('lists the members of every collection in alphabetical order', () => {
		for (const operation of OPERATIONS) {
			for (const property of parameters(operation)) {
				if (property.type !== 'collection') continue;
				const names = ((property.options ?? []) as INodeProperties[]).map(
					(member) => member.displayName,
				);
				expect(names, `${operation}: ${property.name}`).toEqual(sorted(names));
			}
		}
	});

	it('offers a trace ID among the options of every operation', () => {
		for (const operation of OPERATIONS) {
			expect(namesOf(parameters(operation, 'options')), operation).toContain('traceId');
		}
	});
});

describe('Budget: Create', () => {
	it('creates a budget from its name and returns it simplified', async () => {
		const { json, requests, options } = await run({
			parameters: params('create', { name: 'Groceries' }),
			reply: () => ({ body: { data: groceries } }),
		});
		expect(requests).toHaveLength(1);
		expect(options).toMatchObject({ method: 'POST', url: `${API}/budgets` });
		expect(options.headers).toMatchObject({ 'Content-Type': 'application/json' });
		expect(options.body).toEqual({ name: 'Groceries' });
		expect(json).toEqual([simplifiedGroceries]);
	});

	const everyAdditionalField = {
		active: false,
		autoBudgetAmount: 250.5,
		autoBudgetCurrency: picked('USD', 'code'),
		autoBudgetPeriod: 'half_year',
		autoBudgetType: 'rollover',
		notes: 'Food and drinks',
	};

	it('sends every additional field under the key Firefly III takes', async () => {
		expect(sorted(namesOf(parameters('create', 'additionalFields')))).toEqual(
			sorted(Object.keys(everyAdditionalField)),
		);
		const { requests } = await run({
			parameters: params('create', { name: 'Groceries', additionalFields: everyAdditionalField }),
			reply: (_request, index) =>
				index === 0 ? onePage(currency('EUR'), currency('USD')) : { body: { data: groceries } },
		});
		// The currency is looked up first: see the next test.
		expect(requests.map((request) => [request.options.method, request.options.url])).toEqual([
			['GET', `${API}/currencies?limit=100&page=1`],
			['POST', `${API}/budgets`],
		]);
		expect(requests[1].options.body).toEqual({
			name: 'Groceries',
			active: false,
			auto_budget_amount: '250.5',
			auto_budget_currency_code: 'USD',
			auto_budget_period: 'half_year',
			auto_budget_type: 'rollover',
			notes: 'Food and drinks',
		});
	});

	it.each(['usd', 'XXQ'])(
		'creates nothing with the currency %s, which the server would replace without a word',
		async (code) => {
			// Seen on 6.4.0 and 6.7.17: the budget is created in the primary currency.
			const { message, sent } = await failing({
				parameters: params('create', {
					name: 'Groceries',
					additionalFields: {
						autoBudgetType: 'reset',
						autoBudgetAmount: '50',
						autoBudgetPeriod: 'monthly',
						autoBudgetCurrency: picked(code, 'code'),
					},
				}),
				reply: () => onePage(currency('EUR'), currency('USD')),
			});
			expect(message).toBe(`Firefly III has no currency with the code "${code}"`);
			expect(sent).toEqual(['GET']);
		},
	);

	it('looks no currency up when none is given', async () => {
		const { requests, options } = await run({
			parameters: params('create', {
				name: 'Groceries',
				additionalFields: {
					autoBudgetType: 'reset',
					autoBudgetAmount: '50',
					autoBudgetPeriod: 'monthly',
				},
			}),
		});
		expect(requests).toHaveLength(1);
		expect(options.body).toEqual({
			name: 'Groceries',
			auto_budget_type: 'reset',
			auto_budget_amount: '50',
			auto_budget_period: 'monthly',
		});
	});

	it.each(TYPES.filter((type) => type !== 'none'))(
		'sends the auto-budget type %s',
		async (autoBudgetType) => {
			const { options } = await run({
				parameters: params('create', {
					name: 'Groceries',
					additionalFields: { autoBudgetType, autoBudgetAmount: '50', autoBudgetPeriod: 'weekly' },
				}),
			});
			expect(options.body).toMatchObject({ auto_budget_type: autoBudgetType });
		},
	);

	it.each(PERIODS)('sends the auto-budget period %s', async (autoBudgetPeriod) => {
		const { options } = await run({
			parameters: params('create', {
				name: 'Groceries',
				additionalFields: { autoBudgetType: 'reset', autoBudgetAmount: '50', autoBudgetPeriod },
			}),
		});
		expect(options.body).toMatchObject({ auto_budget_period: autoBudgetPeriod });
	});

	it('sends nothing for the type None: a new budget has no auto-budget', async () => {
		// Both servers answer 422 to `none` without an amount.
		const { options } = await run({
			parameters: params('create', {
				name: 'Groceries',
				additionalFields: { autoBudgetType: 'none' },
			}),
		});
		expect(options.body).toEqual({ name: 'Groceries' });
	});

	it('leaves out an additional field that was added and left empty', async () => {
		const { requests, options } = await run({
			parameters: params('create', {
				name: 'Groceries',
				additionalFields: {
					notes: '  ',
					autoBudgetAmount: '',
					autoBudgetCurrency: picked(''),
					active: '',
				},
			}),
		});
		expect(requests).toHaveLength(1);
		expect(options.body).toEqual({ name: 'Groceries' });
	});

	// Without a type both servers drop the rest and answer 200; with one they
	// answer 422 unless they get the amount and the period.
	it.each([
		[{ name: '  ' }, "'Name' is required"],
		[
			{ name: 'A', additionalFields: { autoBudgetAmount: '50' } },
			"'Auto-Budget Type' is required with 'Auto-Budget Amount'",
		],
		[
			{
				name: 'A',
				additionalFields: {
					autoBudgetAmount: '50',
					autoBudgetPeriod: 'monthly',
					autoBudgetCurrency: picked('EUR', 'code'),
				},
			},
			"'Auto-Budget Type' is required with 'Auto-Budget Amount', 'Auto-Budget Currency' and 'Auto-Budget Period'",
		],
		[
			{ name: 'A', additionalFields: { autoBudgetType: 'reset' } },
			"'Auto-Budget Amount' and 'Auto-Budget Period' must be set with 'Auto-Budget Type'",
		],
		[
			{ name: 'A', additionalFields: { autoBudgetType: 'reset', autoBudgetAmount: '50' } },
			"'Auto-Budget Period' must be set with 'Auto-Budget Type'",
		],
		[
			{ name: 'A', additionalFields: { autoBudgetType: 'adjusted', autoBudgetPeriod: 'daily' } },
			"'Auto-Budget Amount' must be set with 'Auto-Budget Type'",
		],
		[
			{ name: 'A', additionalFields: { autoBudgetType: 'none', autoBudgetAmount: '50' } },
			"'Auto-Budget Amount' cannot be set when 'Auto-Budget Type' is None",
		],
		[
			{ name: 'A', additionalFields: { autoBudgetType: 'bogus' } },
			'\'Auto-Budget Type\' must be one of adjusted, none, reset, rollover, but got "bogus"',
		],
		[
			{ name: 'A', additionalFields: { autoBudgetPeriod: 'half-year' } },
			'\'Auto-Budget Period\' must be one of daily, half_year, monthly, quarterly, weekly, yearly, but got "half-year"',
		],
		[
			{ name: 'A', additionalFields: { autoBudgetAmount: 'a lot' } },
			'\'Auto-Budget Amount\' must be a number such as 12.50, but got "a lot"',
		],
	])('refuses %j before anything is sent', async (given, message) => {
		expect(await refusal({ parameters: params('create', given) })).toBe(message);
	});
});

describe('Budget: Get', () => {
	it('gets one budget, simplified by default', async () => {
		const { json, options } = await run({
			parameters: params('get', { budgetId: picked('3') }),
			reply: () => ({ body: { data: groceries } }),
		});
		expect(options).toMatchObject({ method: 'GET', url: `${API}/budgets/3` });
		expect(options.body).toBeUndefined();
		expect(json).toEqual([simplifiedGroceries]);
	});

	it('can return the raw record or selected fields', async () => {
		const raw = await run({
			parameters: params('get', { budgetId: picked('3'), output: 'raw' }),
			reply: () => ({ body: { data: groceries } }),
		});
		expect(raw.json).toEqual([groceries]);

		const selected = await run({
			parameters: params('get', {
				budgetId: picked('3'),
				output: 'selectedFields',
				fields: 'name, spent',
			}),
			reply: () => ({ body: { data: groceries } }),
		});
		// A field that was asked for stays, even when it is null.
		expect(selected.json).toEqual([{ id: '3', name: 'Groceries', spent: null }]);
	});

	it.each([
		['date-time strings', '2026-03-01T02:00:00.000Z', '2026-04-01T02:00:00.000Z'],
		[
			'Luxon DateTimes',
			DateTime.fromISO('2026-03-01T02:00:00.000Z'),
			DateTime.fromISO('2026-04-01T02:00:00.000Z'),
		],
	])('asks what was spent between two dates given as %s', async (_label, startDate, endDate) => {
		// 02:00 UTC on the 1st is still the day before in New York.
		const { options } = await run({
			timezone: 'America/New_York',
			parameters: params('get', { budgetId: picked('3', 'id'), options: { startDate, endDate } }),
		});
		expect(options.url).toBe(`${API}/budgets/3?start=2026-02-28&end=2026-03-31`);
	});

	it('accepts a bare ID, as an expression or an AI agent gives it', async () => {
		const { options } = await run({ parameters: params('get', { budgetId: 3 }) });
		expect(options.url).toBe(`${API}/budgets/3`);
	});

	// With one date both servers report nothing and answer 200.
	it.each([
		[{ startDate: '2026-03-01' }, "'Start Date' and 'End Date' must be set together"],
		[{ endDate: '2026-03-31' }, "'Start Date' and 'End Date' must be set together"],
		[
			{ startDate: '2026-03-31', endDate: '2026-03-01' },
			"'Start Date' must not be after 'End Date'",
		],
		[{ startDate: 5, endDate: '2026-03-31' }, '\'Start Date\' must be a date, but got "5"'],
		// Sent as it is, both servers answer 200 and report nothing spent.
		[
			{ startDate: 'last month', endDate: '2026-03-31' },
			'\'Start Date\' must be a date, but got "last month"',
		],
	])('refuses the dates %j', async (options, message) => {
		for (const operation of ['get', 'getAll']) {
			const parameters = params(operation, { budgetId: picked('3'), options });
			expect(await refusal({ parameters }), operation).toBe(message);
		}
	});
});

describe('Budget: Get Many', () => {
	it('asks for one page of 50 by default and returns one item per budget', async () => {
		const { json, requests } = await run({
			parameters: params('getAll'),
			reply: () => onePage(groceries, rent),
		});
		expect(requests).toHaveLength(1);
		expect(requests[0].options).toMatchObject({
			method: 'GET',
			url: `${API}/budgets?limit=50&page=1`,
		});
		expect(json).toEqual([simplifiedGroceries, { id: '4', ...rent.attributes }]);
	});

	it('asks what was spent in each budget between two dates', async () => {
		const { options } = await run({
			parameters: params('getAll', {
				options: { startDate: '2026-03-01T00:00:00', endDate: '2026-03-01T00:00:00' },
			}),
			reply: () => onePage(),
		});
		// One day is a range both servers take here.
		expect(options.url).toBe(`${API}/budgets?start=2026-03-01&end=2026-03-01&limit=50&page=1`);
	});

	it('stops at the limit', async () => {
		const { json, options } = await run({
			parameters: params('getAll', { limit: 1 }),
			reply: () => onePage(groceries, rent),
		});
		expect(options.url).toBe(`${API}/budgets?limit=1&page=1`);
		expect(json).toHaveLength(1);
	});

	it('reads every page when Return All is on', async () => {
		const { json, requests } = await run({
			parameters: params('getAll', { returnAll: true, output: 'selectedFields', fields: 'name' }),
			reply: (_request, index) => ({
				body: {
					data: [index === 0 ? groceries : rent],
					meta: { pagination: { current_page: index + 1, total_pages: 2 } },
				},
			}),
		});
		expect(requests.map((request) => request.options.url)).toEqual([
			`${API}/budgets?limit=100&page=1`,
			`${API}/budgets?limit=100&page=2`,
		]);
		expect(json).toEqual([
			{ id: '3', name: 'Groceries' },
			{ id: '4', name: 'Rent' },
		]);
	});
});

describe('Budget: Update', () => {
	const update = (updateFields: IDataObject) =>
		params('update', { budgetId: picked('4'), updateFields });

	it('sends only the fields that were added and returns the budget simplified', async () => {
		const { json, requests, options } = await run({
			parameters: update({ notes: 'Shared with Sam', active: false }),
			reply: () => ({ body: { data: groceries } }),
		});
		expect(requests).toHaveLength(1);
		expect(options).toMatchObject({ method: 'PUT', url: `${API}/budgets/4` });
		expect(options.headers).toMatchObject({ 'Content-Type': 'application/json' });
		// No name, although the specification calls it required: the server does not.
		expect(options.body).toEqual({ notes: 'Shared with Sam', active: false });
		expect(json).toEqual([simplifiedGroceries]);
	});

	it('clears the notes when they were added and left empty', async () => {
		const { options } = await run({ parameters: update({ notes: '  ' }) });
		expect(options.body).toEqual({ notes: null });
	});

	it('does not send a switch or an option that an expression left empty', async () => {
		const { requests, options } = await run({
			parameters: update({
				name: 'Renamed',
				active: '',
				autoBudgetType: '',
				autoBudgetPeriod: null,
			}),
		});
		expect(requests).toHaveLength(1);
		expect(options.body).toEqual({ name: 'Renamed' });
	});

	// Seen on 6.4.0 and 6.7.17: an empty name and an empty currency are answered
	// with 422, and an empty amount is ignored.
	it.each([
		['name', 'Name'],
		['autoBudgetAmount', 'Auto-Budget Amount'],
		['autoBudgetCurrency', 'Auto-Budget Currency'],
	])('refuses an empty %s, which Firefly III cannot clear', async (name, label) => {
		const empty = name === 'autoBudgetCurrency' ? picked('') : '';
		const parameters = update({ notes: 'x', [name]: empty });
		expect(await refusal({ parameters })).toBe(`'${label}' cannot be empty`);
	});

	it('sends a whole auto-budget as it is, without reading the budget', async () => {
		const { requests, options } = await run({
			parameters: update({
				autoBudgetType: 'adjusted',
				autoBudgetAmount: 75,
				autoBudgetPeriod: 'quarterly',
				autoBudgetCurrency: picked('EUR', 'code'),
			}),
		});
		expect(requests).toHaveLength(1);
		expect(options.body).toEqual({
			auto_budget_type: 'adjusted',
			auto_budget_amount: '75',
			auto_budget_period: 'quarterly',
			auto_budget_currency_code: 'EUR',
		});
	});

	// Without a type both servers ignore the rest and answer 200. With a type
	// they answer 422 without an amount.
	it.each([
		[{ autoBudgetAmount: '250' }, { auto_budget_type: 'reset', auto_budget_amount: '250' }],
		[
			{ autoBudgetPeriod: 'weekly' },
			{ auto_budget_type: 'reset', auto_budget_amount: '100', auto_budget_period: 'weekly' },
		],
		[
			{ autoBudgetCurrency: picked('EUR', 'code') },
			{ auto_budget_type: 'reset', auto_budget_amount: '100', auto_budget_currency_code: 'EUR' },
		],
		[{ autoBudgetType: 'rollover' }, { auto_budget_type: 'rollover', auto_budget_amount: '100' }],
		[
			{ autoBudgetType: 'rollover', autoBudgetAmount: '7' },
			{ auto_budget_type: 'rollover', auto_budget_amount: '7' },
		],
	])(
		'changes one part of an auto-budget (%j) with the type and the amount the budget has',
		async (updateFields, body) => {
			const { requests } = await run({
				parameters: update({ ...updateFields, notes: 'x' }),
				reply: () => ({ body: { data: rent } }),
			});
			expect(requests.map((request) => [request.options.method, request.options.url])).toEqual([
				['GET', `${API}/budgets/4`],
				['PUT', `${API}/budgets/4`],
			]);
			expect(requests[1].options.body).toEqual({ ...body, notes: 'x' });
		},
	);

	// A type and an amount without a period are answered with 500 when the
	// budget has no auto-budget.
	it.each([
		{ autoBudgetAmount: '250' },
		{ autoBudgetPeriod: 'weekly' },
		{ autoBudgetType: 'reset' },
		{ autoBudgetType: 'reset', autoBudgetAmount: '5' },
		{ autoBudgetType: 'reset', autoBudgetPeriod: 'monthly' },
	])('refuses a part (%j) for a budget that has no auto-budget', async (updateFields) => {
		const { message, sent } = await failing({
			parameters: update(updateFields),
			reply: () => ({ body: { data: groceries } }),
		});
		expect(message).toBe(
			"'Auto-Budget Type', 'Auto-Budget Amount' and 'Auto-Budget Period' must be set together",
		);
		expect(sent).toEqual(['GET']);
	});

	it('removes an auto-budget with the type None and the amount the server insists on', async () => {
		// Both servers answer 422 to `none` alone, and remove the auto-budget when
		// an amount above zero comes with it.
		const { requests, options } = await run({ parameters: update({ autoBudgetType: 'none' }) });
		expect(requests).toHaveLength(1);
		expect(options.body).toEqual({ auto_budget_type: 'none', auto_budget_amount: '1' });
	});

	it('sends the trace ID with the lookup as well', async () => {
		const traceId = '123e4567-e89b-12d3-a456-426614174000';
		const { requests } = await run({
			parameters: { ...update({ autoBudgetAmount: '250' }), options: { traceId } },
			reply: () => ({ body: { data: rent } }),
		});
		expect(requests).toHaveLength(2);
		for (const request of requests) {
			expect(request.options.headers).toMatchObject({ 'X-Trace-Id': traceId });
		}
	});

	it.each([
		[{}, "Add at least one field to 'Update Fields'"],
		[{ updateFields: {} }, "Add at least one field to 'Update Fields'"],
		[{ updateFields: { order: 2 } }, "Add at least one field to 'Update Fields'"],
		[
			{ updateFields: { autoBudgetType: 'none', autoBudgetPeriod: 'monthly' } },
			"'Auto-Budget Period' cannot be set when 'Auto-Budget Type' is None",
		],
		[
			{
				updateFields: {
					autoBudgetType: 'none',
					autoBudgetAmount: '5',
					autoBudgetCurrency: picked('EUR', 'code'),
				},
			},
			"'Auto-Budget Amount' and 'Auto-Budget Currency' cannot be set when 'Auto-Budget Type' is None",
		],
		[
			{ updateFields: { autoBudgetPeriod: 'half-year' } },
			'\'Auto-Budget Period\' must be one of daily, half_year, monthly, quarterly, weekly, yearly, but got "half-year"',
		],
		[
			{ updateFields: { autoBudgetAmount: 'a lot' } },
			'\'Auto-Budget Amount\' must be a number such as 12.50, but got "a lot"',
		],
	])('refuses %j before anything is sent', async (given, message) => {
		const parameters = params('update', { budgetId: picked('4'), ...given });
		expect(await refusal({ parameters })).toBe(message);
	});
});

describe('Budget: Delete', () => {
	it('deletes the budget and says so', async () => {
		const { json, options } = await run({
			parameters: params('delete', { budgetId: picked('3') }),
			reply: () => ({ statusCode: 204, headers: {}, body: '' }),
		});
		expect(options).toMatchObject({ method: 'DELETE', url: `${API}/budgets/3` });
		expect(options.body).toBeUndefined();
		expect(json).toEqual([{ deleted: true }]);
	});
});

describe('Budget: every operation', () => {
	const budget = { budgetId: picked('3') };
	const minimal: Array<[string, IDataObject]> = [
		['create', { name: 'Groceries' }],
		['delete', budget],
		['get', budget],
		['getAll', {}],
		['update', { ...budget, updateFields: { name: 'Renamed' } }],
	];

	it.each(minimal)('%s sends the trace ID', async (operation, given) => {
		const traceId = '123e4567-e89b-12d3-a456-426614174000';
		const { options } = await run({
			parameters: params(operation, { ...given, options: { traceId } }),
		});
		expect(options.headers).toMatchObject({ 'X-Trace-Id': traceId });
	});

	it.each(minimal)('%s sends no trace ID unless one is given', async (operation, given) => {
		const { options } = await run({ parameters: params(operation, given) });
		expect(options.headers).not.toHaveProperty('X-Trace-Id');
	});

	it.each(minimal)('%s refuses a trace ID that is not a UUID', async (operation, given) => {
		const message = await refusal({
			parameters: params(operation, { ...given, options: { traceId: 'abc' } }),
		});
		expect(message).toBe('\'Trace ID\' must be a UUID, but got "abc"');
	});

	const withBudget = minimal.filter(([, given]) => 'budgetId' in given);

	it('covers the three operations that take a budget', () => {
		expect(withBudget.map(([operation]) => operation)).toEqual(['delete', 'get', 'update']);
	});

	it.each(withBudget)('%s refuses an ID that is a path', async (operation, given) => {
		for (const budgetId of [
			picked('../accounts/1', 'id'),
			picked('../accounts/1'),
			'../accounts/1',
		]) {
			const message = await refusal({ parameters: params(operation, { ...given, budgetId }) });
			expect(message).toBe('The ID in \'Budget\' must be a whole number, but got "../accounts/1"');
		}
	});

	it.each(withBudget)('%s requires the budget', async (operation, given) => {
		const message = await refusal({
			parameters: params(operation, { ...given, budgetId: picked('') }),
		});
		expect(message).toBe("'Budget' is required");
	});
});
