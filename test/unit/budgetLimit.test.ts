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
	return {
		message: error.message,
		description: error.description,
		sent: requests.map((request) => request.options.method),
	};
}

/** The message of an operation that must fail before anything is sent. */
async function refusal(setup: FakeSetup): Promise<string> {
	const { message, sent } = await failing(setup);
	expect(sent).toEqual([]);
	return message;
}

const params = (operation: string, rest: IDataObject = {}): IDataObject => ({
	resource: 'budgetLimit',
	operation,
	...rest,
});

const picked = (value: string, mode = 'list') => ({ __rl: true, mode, value });

/** The limit 9 of the budget 3. */
const limit = { budgetId: picked('3'), budgetLimitId: '9' };
const LIMIT_URL = `${API}/budgets/3/limits/9`;

const record = (id: string, attributes: IDataObject) => ({
	type: 'budget_limits',
	id,
	attributes,
	links: { self: `${API}/budgets/3/limits/${id}` },
});

const march = record('9', {
	start: '2026-03-01T00:00:00+00:00',
	end: '2026-03-31T23:59:59+00:00',
	budget_id: '3',
	amount: '250',
	currency_code: 'EUR',
	period: null,
	spent: [],
	notes: null,
});
const simplifiedMarch = {
	id: '9',
	start: '2026-03-01T00:00:00+00:00',
	end: '2026-03-31T23:59:59+00:00',
	budget_id: '3',
	amount: '250',
	currency_code: 'EUR',
	spent: [],
};
const april = record('10', {
	start: '2026-04-01T00:00:00+00:00',
	end: '2026-04-30T23:59:59+00:00',
	budget_id: '4',
	amount: '300',
});

const onePage = (...records: IDataObject[]) => ({
	body: { data: records, meta: { pagination: { current_page: 1, total_pages: 1 } } },
});

// The description, as the editor and the readers see it.

const properties = new Fireflyiii().description.properties;

/** The parameters of a Budget Limit operation: its own, or those of one of its collections. */
function parameters(operation: string, collection?: string): INodeProperties[] {
	const own = properties.filter((property) => {
		const show = property.displayOptions?.show ?? {};
		return (
			(show.resource ?? []).includes('budgetLimit') && (show.operation ?? []).includes(operation)
		);
	});
	if (collection === undefined) return own;
	const found = own.find((property) => property.name === collection);
	expect(found?.type, `${operation}: ${collection}`).toBe('collection');
	return (found?.options ?? []) as INodeProperties[];
}

const namesOf = (list: INodeProperties[]) => list.map((property) => property.name);
const sorted = (list: string[]) => [...list].sort((a, b) => a.localeCompare(b));

const OPERATIONS = ['create', 'delete', 'get', 'getAll', 'update'];

describe('Budget Limit: what the form offers', () => {
	it('registers the five operations', () => {
		const operation = properties.find(
			(property) =>
				property.name === 'operation' &&
				(property.displayOptions?.show?.resource ?? []).includes('budgetLimit'),
		);
		const options = (operation?.options ?? []) as INodePropertyOptions[];
		expect(options.map((option) => [option.name, option.value, option.action])).toEqual([
			['Create', 'create', 'Create budget limit'],
			['Delete', 'delete', 'Delete budget limit'],
			['Get', 'get', 'Get budget limit'],
			['Get Many', 'getAll', 'Get many budget limits'],
			['Update', 'update', 'Update budget limit'],
		]);
	});

	it('asks for the budget, the amount and the two dates on create', () => {
		expect(namesOf(parameters('create'))).toEqual([
			'budgetId',
			'amount',
			'startDate',
			'endDate',
			'additionalFields',
			'options',
		]);
		for (const property of parameters('create').slice(0, 4)) {
			expect(property.required, property.name).toBe(true);
		}
		expect(namesOf(parameters('create', 'additionalFields'))).toEqual(['currency', 'notes']);
	});

	it('names a limit by its budget and its ID on Get, Update and Delete', () => {
		for (const operation of ['get', 'update', 'delete']) {
			const [budget, limitId] = parameters(operation);
			expect([budget.name, budget.type], operation).toEqual(['budgetId', 'resourceLocator']);
			expect(budget.required, operation).toBe(true);
			// A plain ID: Firefly III has no list of limits to pick from.
			expect([limitId.name, limitId.type], operation).toEqual(['budgetLimitId', 'string']);
			expect(limitId.required, operation).toBe(true);
		}
		expect(namesOf(parameters('create'))).not.toContain('budgetLimitId');
		expect(namesOf(parameters('getAll'))).not.toContain('budgetLimitId');
	});

	it('offers the fields an update can change, and not the budget', () => {
		expect(namesOf(parameters('update', 'updateFields'))).toEqual([
			'amount',
			'currency',
			'endDate',
			'notes',
			'startDate',
		]);
	});

	it('chooses the list with a parameter of its own name that takes no expression', () => {
		const names = namesOf(parameters('getAll'));
		// `filterBy` is the filter of a transaction list, which has other values.
		expect(names).not.toContain('filterBy');
		const filterBy = parameters('getAll').find(
			(property) => property.name === 'budgetLimitFilterBy',
		);
		expect(filterBy?.type).toBe('options');
		expect(filterBy?.noDataExpression).toBe(true);
		expect(filterBy?.default).toBe('none');
		const options = (filterBy?.options ?? []) as INodePropertyOptions[];
		expect(options.map((option) => [option.name, option.value])).toEqual([
			['Budget', 'budget'],
			['None', 'none'],
		]);
	});

	it('shows the budget of Get Many only for the limits of one budget', () => {
		const budget = parameters('getAll').find((property) => property.name === 'budgetId');
		expect(budget?.displayOptions?.show).toEqual({
			resource: ['budgetLimit'],
			operation: ['getAll'],
			budgetLimitFilterBy: ['budget'],
		});
		expect(namesOf(parameters('getAll', 'filters'))).toEqual(['endDate', 'startDate']);
		expect(namesOf(parameters('getAll'))).toEqual(
			expect.arrayContaining(['returnAll', 'limit', 'output', 'fields', 'filters', 'options']),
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

describe('Budget Limit: Create', () => {
	const create = (rest: IDataObject = {}) =>
		params('create', {
			budgetId: picked('3'),
			amount: '250',
			startDate: '2026-03-01',
			endDate: '2026-03-31',
			...rest,
		});

	it('creates a limit under its budget and returns it simplified', async () => {
		const { json, requests, options } = await run({
			parameters: create(),
			reply: () => ({ body: { data: march } }),
		});
		expect(requests).toHaveLength(1);
		expect(options).toMatchObject({ method: 'POST', url: `${API}/budgets/3/limits` });
		expect(options.headers).toMatchObject({ 'Content-Type': 'application/json' });
		// No currency: the server takes the primary one.
		expect(options.body).toEqual({ amount: '250', start: '2026-03-01', end: '2026-03-31' });
		expect(json).toEqual([simplifiedMarch]);
	});

	it.each([
		[
			'Luxon DateTimes, as {{ $now }} gives',
			DateTime.fromISO('2026-03-01T02:00:00.000Z'),
			DateTime.fromISO('2026-04-01T02:00:00.000Z'),
		],
		[
			'JavaScript Dates',
			new Date('2026-03-01T02:00:00.000Z'),
			new Date('2026-04-01T02:00:00.000Z'),
		],
		['date-time strings with an offset', '2026-03-01T02:00:00.000Z', '2026-04-01T02:00:00.000Z'],
		['date-time strings without an offset', '2026-02-28T21:00:00', '2026-03-31T21:00:00'],
	])('sends the two dates as plain dates from %s', async (_label, startDate, endDate) => {
		// A date-time with an offset would be stored as that instant by 6.7.17,
		// and as its date part by 6.4.0. A plain date means the same to both.
		const { options } = await run({
			timezone: 'America/New_York',
			parameters: create({ amount: 250.5, startDate, endDate }),
		});
		expect(options.body).toEqual({ amount: '250.5', start: '2026-02-28', end: '2026-03-31' });
	});

	it('sends the currency and the notes under the keys Firefly III takes', async () => {
		const { options } = await run({
			parameters: create({
				additionalFields: { currency: picked('USD', 'code'), notes: 'Spring break' },
			}),
		});
		expect(options.body).toEqual({
			amount: '250',
			start: '2026-03-01',
			end: '2026-03-31',
			currency_code: 'USD',
			notes: 'Spring break',
		});
	});

	it('leaves out an additional field that was added and left empty', async () => {
		const { options } = await run({
			parameters: create({ additionalFields: { currency: picked(''), notes: '  ' } }),
		});
		expect(options.body).toEqual({ amount: '250', start: '2026-03-01', end: '2026-03-31' });
	});

	it('leaves a period that ends before it starts to the server', async () => {
		// Both versions answer 422 to that on create, and to one day as well.
		const { options } = await run({
			parameters: create({ startDate: '2026-03-31', endDate: '2026-03-01' }),
		});
		expect(options.body).toMatchObject({ start: '2026-03-31', end: '2026-03-01' });
	});

	it.each([
		[{ budgetId: picked('') }, "'Budget' is required"],
		[{ amount: '' }, "'Amount' is required"],
		[{ startDate: '' }, "'Start Date' is required"],
		[{ endDate: '  ' }, "'End Date' is required"],
		[{ amount: 'a lot' }, '\'Amount\' must be a number such as 12.50, but got "a lot"'],
		[{ startDate: 5 }, '\'Start Date\' must be a date, but got "5"'],
	])('refuses %j before anything is sent', async (given, message) => {
		expect(await refusal({ parameters: create(given) })).toBe(message);
	});
});

describe('Budget Limit: Get', () => {
	it('gets one limit of a budget, simplified by default', async () => {
		const { json, options } = await run({
			parameters: params('get', limit),
			reply: () => ({ body: { data: march } }),
		});
		expect(options).toMatchObject({ method: 'GET', url: LIMIT_URL });
		expect(options.body).toBeUndefined();
		expect(json).toEqual([simplifiedMarch]);
	});

	it('can return the raw record or selected fields', async () => {
		const raw = await run({
			parameters: params('get', { ...limit, output: 'raw' }),
			reply: () => ({ body: { data: march } }),
		});
		expect(raw.json).toEqual([march]);

		const selected = await run({
			parameters: params('get', { ...limit, output: 'selectedFields', fields: 'amount, notes' }),
			reply: () => ({ body: { data: march } }),
		});
		// A field that was asked for stays, even when it is null.
		expect(selected.json).toEqual([{ id: '9', amount: '250', notes: null }]);
	});

	it('accepts bare IDs, as an expression or an AI agent gives them', async () => {
		const { options } = await run({ parameters: params('get', { budgetId: 3, budgetLimitId: 9 }) });
		expect(options.url).toBe(LIMIT_URL);
	});
});

describe('Budget Limit: Get Many', () => {
	const many = (rest: IDataObject = {}) => params('getAll', rest);
	const ofBudget = (rest: IDataObject = {}) =>
		many({ budgetLimitFilterBy: 'budget', budgetId: picked('3'), ...rest });
	const urlOf = async (parameters: IDataObject) =>
		(await run({ parameters, reply: () => onePage() })).options.url;

	it('lists the limits of every budget, one item per limit', async () => {
		const { json, requests } = await run({
			parameters: many(),
			reply: () => onePage(march, april),
		});
		expect(requests).toHaveLength(1);
		// 6.4.0 answers 422 without the two dates, so the widest range is asked for.
		expect(requests[0].options).toMatchObject({
			method: 'GET',
			url: `${API}/budget-limits?start=1970-01-03&end=2038-01-16&limit=50&page=1`,
		});
		expect(json).toEqual([simplifiedMarch, { id: '10', ...april.attributes }]);
	});

	it('lists the limits of one budget, and sends no dates that were not given', async () => {
		expect(await urlOf(ofBudget())).toBe(`${API}/budgets/3/limits?limit=50&page=1`);
	});

	// A range with both ends is the one thing both lists and both versions read alike.
	it.each([
		[{ startDate: '2026-03-01', endDate: '2026-03-31' }, 'start=2026-03-01&end=2026-03-31'],
		[{ startDate: '2026-03-01' }, 'start=2026-03-01&end=2038-01-16'],
		[{ endDate: '2026-03-31' }, 'start=1970-01-03&end=2026-03-31'],
		// 6.7.17 answers 422 to one day at both ends of `/budget-limits`.
		[
			{ startDate: '2026-03-01', endDate: '2026-03-01T15:00:00' },
			'start=2026-03-01&end=2026-03-01%2023%3A59%3A59',
		],
	])('sends the dates %j as a range with both ends on both lists', async (filters, query) => {
		expect(await urlOf(many({ filters }))).toBe(`${API}/budget-limits?${query}&limit=50&page=1`);
		expect(await urlOf(ofBudget({ filters }))).toBe(
			`${API}/budgets/3/limits?${query}&limit=50&page=1`,
		);
	});

	it('reads the dates in the timezone of the workflow', async () => {
		// 02:00 UTC on the 1st is still the day before in New York.
		const { options } = await run({
			timezone: 'America/New_York',
			parameters: many({
				filters: { startDate: DateTime.fromISO('2026-03-01T02:00:00.000Z'), endDate: '2026-03-31' },
			}),
			reply: () => onePage(),
		});
		expect(options.url).toBe(
			`${API}/budget-limits?start=2026-02-28&end=2026-03-31&limit=50&page=1`,
		);
	});

	it('ignores the budget a node still holds when every limit is asked for', async () => {
		expect(await urlOf(many({ budgetLimitFilterBy: 'none', budgetId: picked('3') }))).toBe(
			`${API}/budget-limits?start=1970-01-03&end=2038-01-16&limit=50&page=1`,
		);
		// Nor is one required.
		expect(await urlOf(many({ budgetId: picked('') }))).toContain('/budget-limits?');
	});

	it('stops at the limit', async () => {
		const { json, options } = await run({
			parameters: ofBudget({ limit: 1 }),
			reply: () => onePage(march, april),
		});
		expect(options.url).toBe(`${API}/budgets/3/limits?limit=1&page=1`);
		expect(json).toHaveLength(1);
	});

	it('reads every page when Return All is on', async () => {
		const { json, requests } = await run({
			parameters: many({ returnAll: true, output: 'selectedFields', fields: 'amount' }),
			reply: (_request, index) => ({
				body: {
					data: [index === 0 ? march : april],
					meta: { pagination: { current_page: index + 1, total_pages: 2 } },
				},
			}),
		});
		expect(requests.map((request) => request.options.url)).toEqual([
			`${API}/budget-limits?start=1970-01-03&end=2038-01-16&limit=100&page=1`,
			`${API}/budget-limits?start=1970-01-03&end=2038-01-16&limit=100&page=2`,
		]);
		expect(json).toEqual([
			{ id: '9', amount: '250' },
			{ id: '10', amount: '300' },
		]);
	});

	it.each([
		[{ budgetLimitFilterBy: 'budget' }, "'Budget' is required"],
		[
			{ budgetLimitFilterBy: 'account' },
			'\'Filter By\' must be one of budget, none, but got "account"',
		],
		[
			{ filters: { startDate: '2026-03-31', endDate: '2026-03-01' } },
			"'Start Date' must not be after 'End Date'",
		],
		[{ filters: { endDate: 5 } }, '\'End Date\' must be a date, but got "5"'],
	])('refuses %j before anything is sent', async (given, message) => {
		expect(await refusal({ parameters: many(given) })).toBe(message);
	});
});

describe('Budget Limit: Update', () => {
	const update = (updateFields: IDataObject) => params('update', { ...limit, updateFields });

	it('sends only the fields that were added and returns the limit simplified', async () => {
		const { json, requests, options } = await run({
			parameters: update({ amount: 300, notes: 'Raised in March' }),
			reply: () => ({ body: { data: march } }),
		});
		expect(requests).toHaveLength(1);
		expect(options).toMatchObject({ method: 'PUT', url: LIMIT_URL });
		expect(options.headers).toMatchObject({ 'Content-Type': 'application/json' });
		expect(options.body).toEqual({ amount: '300', notes: 'Raised in March' });
		expect(json).toEqual([simplifiedMarch]);
	});

	it('sends every update field under the key Firefly III takes', async () => {
		const everyUpdateField = {
			amount: '300',
			currency: picked('USD', 'code'),
			endDate: '2026-04-30T00:00:00',
			notes: 'April',
			startDate: '2026-04-01T00:00:00',
		};
		expect(sorted(namesOf(parameters('update', 'updateFields')))).toEqual(
			sorted(Object.keys(everyUpdateField)),
		);
		const { requests, options } = await run({ parameters: update(everyUpdateField) });
		// With both dates there is nothing to look up.
		expect(requests).toHaveLength(1);
		expect(options.body).toEqual({
			amount: '300',
			currency_code: 'USD',
			end: '2026-04-30',
			notes: 'April',
			start: '2026-04-01',
		});
	});

	it('clears the notes when they were added and left empty', async () => {
		const { options } = await run({ parameters: update({ notes: '' }) });
		expect(options.body).toEqual({ notes: null });
	});

	// Seen on 6.4.0 and 6.7.17: an empty date or currency is answered with 422,
	// and an empty amount is stored as zero, which is no amount for a limit.
	it.each([
		['amount', 'Amount'],
		['currency', 'Currency'],
		['endDate', 'End Date'],
		['startDate', 'Start Date'],
	])('refuses an empty %s, which Firefly III cannot clear', async (name, label) => {
		const empty = name === 'currency' ? picked('') : '';
		const parameters = update({ notes: 'x', [name]: empty });
		expect(await refusal({ parameters })).toBe(`'${label}' cannot be empty`);
	});

	// Given one date that crosses the other, both servers store it, answer 500
	// and then fail on other limits too. So the other date is read first.
	it.each([
		[{ startDate: '2026-03-15' }, { start: '2026-03-15' }],
		[{ endDate: '2026-03-15T08:00:00' }, { end: '2026-03-15' }],
		// One day is a period the update endpoint takes.
		[{ startDate: '2026-03-31' }, { start: '2026-03-31' }],
		[{ endDate: '2026-03-01' }, { end: '2026-03-01' }],
	])('reads the limit before it changes one of its dates (%j)', async (updateFields, body) => {
		const { requests } = await run({
			parameters: update(updateFields),
			reply: () => ({ body: { data: march } }),
		});
		expect(requests.map((request) => [request.options.method, request.options.url])).toEqual([
			['GET', LIMIT_URL],
			['PUT', LIMIT_URL],
		]);
		// The date that was read is not sent back.
		expect(requests[1].options.body).toEqual(body);
	});

	it.each([
		[{ startDate: '2026-04-05' }, 'start on 2026-04-05 and end on 2026-03-31'],
		[{ endDate: '2026-02-20' }, 'start on 2026-03-01 and end on 2026-02-20'],
	])('refuses one date that crosses the other (%j)', async (updateFields, period) => {
		const { message, description, sent } = await failing({
			parameters: update({ ...updateFields, amount: '5' }),
			reply: () => ({ body: { data: march } }),
		});
		expect(message).toBe("'Start Date' must not be after 'End Date'");
		expect(description).toBe(`The limit would ${period}. Nothing was changed.`);
		expect(sent).toEqual(['GET']);
	});

	it('reads a stored date as the day the server counts it', async () => {
		// A server in another timezone returns its own offset.
		const elsewhere = record('9', {
			start: '2026-03-01T00:00:00+02:00',
			end: '2026-03-31T23:59:59+02:00',
		});
		const allowed = await run({
			parameters: update({ startDate: '2026-03-31' }),
			reply: () => ({ body: { data: elsewhere } }),
		});
		expect(allowed.requests).toHaveLength(2);

		const { message } = await failing({
			parameters: update({ startDate: '2026-04-01' }),
			reply: () => ({ body: { data: elsewhere } }),
		});
		expect(message).toBe("'Start Date' must not be after 'End Date'");
	});

	it('sends the trace ID with the lookup as well', async () => {
		const traceId = '123e4567-e89b-12d3-a456-426614174000';
		const { requests } = await run({
			parameters: { ...update({ endDate: '2026-03-20' }), options: { traceId } },
			reply: () => ({ body: { data: march } }),
		});
		expect(requests).toHaveLength(2);
		for (const request of requests) {
			expect(request.options.headers).toMatchObject({ 'X-Trace-Id': traceId });
		}
	});

	it.each([
		[{}, "Add at least one field to 'Update Fields'"],
		[{ updateFields: {} }, "Add at least one field to 'Update Fields'"],
		// A limit cannot be moved: the server ignores a budget in the body.
		[{ updateFields: { budgetId: picked('4') } }, "Add at least one field to 'Update Fields'"],
		[
			{ updateFields: { startDate: '2026-04-10', endDate: '2026-04-01' } },
			"'Start Date' must not be after 'End Date'",
		],
		[
			{ updateFields: { amount: 'a lot' } },
			'\'Amount\' must be a number such as 12.50, but got "a lot"',
		],
		[{ updateFields: { endDate: 5 } }, '\'End Date\' must be a date, but got "5"'],
	])('refuses %j before anything is sent', async (given, message) => {
		expect(await refusal({ parameters: params('update', { ...limit, ...given }) })).toBe(message);
	});
});

describe('Budget Limit: Delete', () => {
	it('deletes the limit and says so', async () => {
		const { json, options } = await run({
			parameters: params('delete', limit),
			reply: () => ({ statusCode: 204, headers: {}, body: '' }),
		});
		expect(options).toMatchObject({ method: 'DELETE', url: LIMIT_URL });
		expect(options.body).toBeUndefined();
		expect(json).toEqual([{ deleted: true }]);
	});
});

describe('Budget Limit: every operation', () => {
	const minimal: Array<[string, IDataObject]> = [
		[
			'create',
			{ budgetId: picked('3'), amount: '1', startDate: '2026-03-01', endDate: '2026-03-31' },
		],
		['delete', limit],
		['get', limit],
		['getAll', {}],
		['update', { ...limit, updateFields: { amount: '2' } }],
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
	const withLimit = minimal.filter(([, given]) => 'budgetLimitId' in given);

	it('covers the operations that take a budget, and those that take a limit', () => {
		expect(withBudget.map(([operation]) => operation)).toEqual([
			'create',
			'delete',
			'get',
			'update',
		]);
		expect(withLimit.map(([operation]) => operation)).toEqual(['delete', 'get', 'update']);
	});

	it.each(withBudget)('%s refuses a budget ID that is a path', async (operation, given) => {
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

	it.each(withLimit)('%s refuses a limit ID that is a path', async (operation, given) => {
		const message = await refusal({
			parameters: params(operation, { ...given, budgetLimitId: '9/transactions' }),
		});
		expect(message).toBe('\'Budget Limit ID\' must be a whole number, but got "9/transactions"');
	});

	it.each(withLimit)('%s requires the limit', async (operation, given) => {
		for (const budgetLimitId of ['', '  ', null]) {
			const message = await refusal({
				parameters: params(operation, { ...given, budgetLimitId }),
			});
			expect(message).toBe("'Budget Limit ID' is required");
		}
	});
});
