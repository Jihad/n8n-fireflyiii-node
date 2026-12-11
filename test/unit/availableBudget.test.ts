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

/** The message of an operation that must fail before anything is sent. */
async function refusal(setup: FakeSetup): Promise<string> {
	const { context, requests } = fakeExecute(setup);
	const error = await failure(router.call(context));
	expect(requests).toEqual([]);
	return error.message;
}

const params = (operation: string, rest: IDataObject = {}): IDataObject => ({
	resource: 'availableBudget',
	operation,
	...rest,
});

const record = (id: string, attributes: IDataObject) => ({
	type: 'available_budgets',
	id,
	attributes,
	links: { self: `${API}/available-budgets/${id}` },
});

const july = record('5', {
	currency_code: 'EUR',
	amount: '150.00',
	start: '2026-07-01T00:00:00+00:00',
	end: '2026-07-31T23:59:59+00:00',
	spent_in_budgets: [],
	spent_outside_budgets: null,
});
const simplifiedJuly = {
	id: '5',
	currency_code: 'EUR',
	amount: '150.00',
	start: '2026-07-01T00:00:00+00:00',
	end: '2026-07-31T23:59:59+00:00',
	spent_in_budgets: [],
};
const august = record('6', { currency_code: 'EUR', amount: '80.00' });

const onePage = (...records: IDataObject[]) => ({
	body: { data: records, meta: { pagination: { current_page: 1, total_pages: 1 } } },
});

// The description, as the editor and the readers see it.

const properties = new Fireflyiii().description.properties;

/** The parameters of an Available Budget operation: its own, or those of one of its collections. */
function parameters(operation: string, collection?: string): INodeProperties[] {
	const own = properties.filter((property) => {
		const show = property.displayOptions?.show ?? {};
		return (
			(show.resource ?? []).includes('availableBudget') &&
			(show.operation ?? []).includes(operation)
		);
	});
	if (collection === undefined) return own;
	const found = own.find((property) => property.name === collection);
	expect(found?.type, `${operation}: ${collection}`).toBe('collection');
	return (found?.options ?? []) as INodeProperties[];
}

const namesOf = (list: INodeProperties[]) => list.map((property) => property.name);

describe('Available Budget: what the form offers', () => {
	it('registers the two operations that read, and none that writes', () => {
		// Firefly III answers 405 to a write: it works the available budgets out itself.
		const operation = properties.find(
			(property) =>
				property.name === 'operation' &&
				(property.displayOptions?.show?.resource ?? []).includes('availableBudget'),
		);
		const options = (operation?.options ?? []) as INodePropertyOptions[];
		expect(options.map((option) => [option.name, option.value, option.action])).toEqual([
			['Get', 'get', 'Get available budget'],
			['Get Many', 'getAll', 'Get many available budgets'],
		]);
		expect(operation?.default).toBe('getAll');
	});

	it('names an available budget by its ID', () => {
		// A plain ID: Firefly III has no search for available budgets.
		const [id, ...rest] = parameters('get');
		expect([id.name, id.type, id.required]).toEqual(['availableBudgetId', 'string', true]);
		expect(namesOf(rest)).toEqual(['output', 'fields', 'options']);
	});

	it('offers the list parameters and the two dates on Get Many', () => {
		expect(namesOf(parameters('getAll'))).toEqual([
			'returnAll',
			'limit',
			'output',
			'fields',
			'filters',
			'options',
		]);
		expect(namesOf(parameters('getAll', 'filters'))).toEqual(['endDate', 'startDate']);
	});

	it('offers a trace ID among the options of both operations', () => {
		for (const operation of ['get', 'getAll']) {
			expect(namesOf(parameters(operation, 'options')), operation).toEqual(['traceId']);
		}
	});
});

describe('Available Budget: Get', () => {
	it('gets one available budget, simplified by default', async () => {
		const { json, requests, options } = await run({
			parameters: params('get', { availableBudgetId: '5' }),
			reply: () => ({ body: { data: july } }),
		});
		expect(requests).toHaveLength(1);
		expect(options).toMatchObject({ method: 'GET', url: `${API}/available-budgets/5` });
		expect(options.body).toBeUndefined();
		expect(json).toEqual([simplifiedJuly]);
	});

	it('can return the raw record or selected fields', async () => {
		const raw = await run({
			parameters: params('get', { availableBudgetId: '5', output: 'raw' }),
			reply: () => ({ body: { data: july } }),
		});
		expect(raw.json).toEqual([july]);

		const selected = await run({
			parameters: params('get', {
				availableBudgetId: '5',
				output: 'selectedFields',
				fields: 'amount, currency_code',
			}),
			reply: () => ({ body: { data: july } }),
		});
		expect(selected.json).toEqual([{ id: '5', amount: '150.00', currency_code: 'EUR' }]);
	});

	it('accepts a bare number, as an expression or an AI agent gives it', async () => {
		const { options } = await run({ parameters: params('get', { availableBudgetId: 5 }) });
		expect(options.url).toBe(`${API}/available-budgets/5`);
	});

	it.each([
		['', "'Available Budget ID' is required"],
		['  ', "'Available Budget ID' is required"],
		[null, "'Available Budget ID' is required"],
		[
			'5/../../accounts',
			'\'Available Budget ID\' must be a whole number, but got "5/../../accounts"',
		],
		['July', '\'Available Budget ID\' must be a whole number, but got "July"'],
	])('refuses the ID %j before anything is sent', async (availableBudgetId, message) => {
		expect(await refusal({ parameters: params('get', { availableBudgetId }) })).toBe(message);
	});
});

describe('Available Budget: Get Many', () => {
	const many = (rest: IDataObject = {}) => params('getAll', rest);
	const urlOf = async (parameters: IDataObject) =>
		(await run({ parameters, reply: () => onePage() })).options.url;

	it('lists the available budgets, one item per record, and sends no dates of its own', async () => {
		const { json, requests } = await run({
			parameters: many(),
			reply: () => onePage(july, august),
		});
		expect(requests).toHaveLength(1);
		expect(requests[0].options).toMatchObject({
			method: 'GET',
			url: `${API}/available-budgets?limit=50&page=1`,
		});
		expect(json).toEqual([simplifiedJuly, { id: '6', currency_code: 'EUR', amount: '80.00' }]);
	});

	// 6.7.17 answers 422 to one date and to one day at both ends, and 6.4.0
	// returns something else than was asked for.
	it.each([
		[{ startDate: '2026-07-01', endDate: '2026-07-31' }, 'start=2026-07-01&end=2026-07-31'],
		[{ startDate: '2026-07-01' }, 'start=2026-07-01&end=2038-01-16'],
		[{ endDate: '2026-07-31T00:00:00' }, 'start=1970-01-03&end=2026-07-31'],
		[
			{ startDate: '2026-07-01', endDate: '2026-07-01' },
			'start=2026-07-01&end=2026-07-01%2023%3A59%3A59',
		],
		[{ startDate: '', endDate: '' }, ''],
	])('sends the dates %j as a range with both ends', async (filters, query) => {
		const dates = query === '' ? '' : `${query}&`;
		expect(await urlOf(many({ filters }))).toBe(`${API}/available-budgets?${dates}limit=50&page=1`);
	});

	it('reads the dates in the timezone of the workflow', async () => {
		// 02:00 UTC on the 1st is still the day before in New York.
		const { options } = await run({
			timezone: 'America/New_York',
			parameters: many({
				filters: { startDate: DateTime.fromISO('2026-07-01T02:00:00.000Z'), endDate: '2026-07-31' },
			}),
			reply: () => onePage(),
		});
		expect(options.url).toBe(
			`${API}/available-budgets?start=2026-06-30&end=2026-07-31&limit=50&page=1`,
		);
	});

	it('stops at the limit', async () => {
		const { json, options } = await run({
			parameters: many({ limit: 1 }),
			reply: () => onePage(july, august),
		});
		expect(options.url).toBe(`${API}/available-budgets?limit=1&page=1`);
		expect(json).toHaveLength(1);
	});

	it('reads every page when Return All is on', async () => {
		const { json, requests } = await run({
			parameters: many({ returnAll: true, output: 'selectedFields', fields: 'amount' }),
			reply: (_request, index) => ({
				body: {
					data: [index === 0 ? july : august],
					meta: { pagination: { current_page: index + 1, total_pages: 2 } },
				},
			}),
		});
		expect(requests.map((request) => request.options.url)).toEqual([
			`${API}/available-budgets?limit=100&page=1`,
			`${API}/available-budgets?limit=100&page=2`,
		]);
		expect(json).toEqual([
			{ id: '5', amount: '150.00' },
			{ id: '6', amount: '80.00' },
		]);
	});

	it.each([
		[
			{ filters: { startDate: '2026-07-31', endDate: '2026-07-01' } },
			"'Start Date' must not be after 'End Date'",
		],
		[{ filters: { startDate: 5 } }, '\'Start Date\' must be a date, but got "5"'],
		[{ limit: 0 }, "'Limit' must be a whole number of 1 or more, but got 0"],
	])('refuses %j before anything is sent', async (given, message) => {
		expect(await refusal({ parameters: many(given) })).toBe(message);
	});
});

describe('Available Budget: every operation', () => {
	const minimal: Array<[string, IDataObject]> = [
		['get', { availableBudgetId: '5' }],
		['getAll', {}],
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

	it('refuses an operation that writes', async () => {
		for (const operation of ['create', 'update', 'delete']) {
			const message = await refusal({ parameters: params(operation, { availableBudgetId: '5' }) });
			expect(message).toBe(
				`The operation "${operation}" is not supported for the resource "availableBudget"`,
			);
		}
	});
});
