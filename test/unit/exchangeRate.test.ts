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
	resource: 'exchangeRate',
	operation,
	...rest,
});

const picked = (value: string, mode = 'list') => ({ __rl: true, mode, value });

const record = (id: string, from: string, to: string, rate: string, date: string) => ({
	type: 'currency_exchange_rates',
	id,
	attributes: {
		created_at: '2026-12-11T10:00:00+00:00',
		from_currency_id: '1',
		from_currency_code: from,
		to_currency_code: to,
		rate,
		date,
		notes: null,
	},
	links: { self: `${API}/exchange-rates/${id}` },
});

const march = record('31', 'EUR', 'USD', '1.08', '2026-03-01T00:00:00+00:00');
const simplifiedMarch = {
	id: '31',
	created_at: '2026-12-11T10:00:00+00:00',
	from_currency_id: '1',
	from_currency_code: 'EUR',
	to_currency_code: 'USD',
	rate: '1.08',
	date: '2026-03-01T00:00:00+00:00',
};

const onePage = (...records: IDataObject[]) => ({
	body: { data: records, meta: { pagination: { current_page: 1, total_pages: 1 } } },
});

// The description, as the editor and the readers see it.

const properties = new Fireflyiii().description.properties;

function parameters(operation: string, collection?: string): INodeProperties[] {
	const own = properties.filter((property) => {
		const show = property.displayOptions?.show ?? {};
		return (
			(show.resource ?? []).includes('exchangeRate') && (show.operation ?? []).includes(operation)
		);
	});
	if (collection === undefined) return own;
	const found = own.find((property) => property.name === collection);
	return (found?.options ?? []) as INodeProperties[];
}

const namesOf = (list: INodeProperties[]) => list.map((property) => property.name);
const named = (operation: string, name: string) =>
	parameters(operation).find((property) => property.name === name);
const valuesOf = (property: INodeProperties | undefined) =>
	((property?.options ?? []) as INodePropertyOptions[]).map((option) => option.value);

const OPERATIONS = ['create', 'delete', 'get', 'getAll', 'setMany', 'update'];

describe('Exchange Rate: what the form offers', () => {
	it('registers the six operations', () => {
		const operation = properties.find(
			(property) =>
				property.name === 'operation' &&
				(property.displayOptions?.show?.resource ?? []).includes('exchangeRate'),
		);
		const options = (operation?.options ?? []) as INodePropertyOptions[];
		expect(options.map((option) => [option.name, option.value, option.action])).toEqual([
			['Create', 'create', 'Create exchange rate'],
			['Delete', 'delete', 'Delete exchange rates'],
			['Get', 'get', 'Get exchange rate'],
			['Get Many', 'getAll', 'Get many exchange rates'],
			['Set Many', 'setMany', 'Set many exchange rates'],
			['Update', 'update', 'Update exchange rate'],
		]);
	});

	it('asks for two currencies, a rate and a day on create', () => {
		expect(namesOf(parameters('create'))).toEqual([
			'fromCurrency',
			'toCurrency',
			'rate',
			'date',
			'options',
		]);
		for (const property of parameters('create').slice(0, 4)) {
			expect(property.required, property.name).toBe(true);
		}
		for (const name of ['fromCurrency', 'toCurrency']) {
			const picker = named('create', name);
			expect(picker?.type).toBe('resourceLocator');
			expect((picker?.modes ?? []).map((mode) => mode.name)).toEqual(['list', 'code']);
		}
	});

	it('names a rate by a plain ID: there is no list to pick it from', () => {
		for (const operation of ['get', 'update', 'delete']) {
			const id = named(operation, 'exchangeRateId');
			expect([id?.type, id?.required], operation).toEqual(['string', true]);
		}
		expect(namesOf(parameters('update'))).toEqual([
			'exchangeRateId',
			'rate',
			'updateFields',
			'options',
		]);
		expect(named('update', 'rate')?.required).toBe(true);
		expect(namesOf(parameters('update', 'updateFields'))).toEqual(['date']);
	});

	it('names each selector after the resource, and lets no expression choose it', () => {
		const selectors: Array<[string, string, string, string[]]> = [
			['delete', 'exchangeRateDeleteBy', 'id', ['id', 'pair']],
			['getAll', 'exchangeRateFilterBy', 'none', ['none', 'pair']],
			['setMany', 'exchangeRateSetBy', 'date', ['date', 'pair']],
		];
		for (const [operation, name, fallback, values] of selectors) {
			const selector = named(operation, name);
			expect(selector?.noDataExpression, name).toBe(true);
			expect(selector?.default, name).toBe(fallback);
			expect(valuesOf(selector), name).toEqual(values);
		}
	});

	it('promises a pair delete only the rates of its direction', () => {
		const deleteBy = named('delete', 'exchangeRateDeleteBy');
		const pair = ((deleteBy?.options ?? []) as INodePropertyOptions[]).find(
			(option) => option.value === 'pair',
		);
		expect(pair?.description).toContain(
			"The rates from the 'To Currency' to the 'From Currency' are kept.",
		);
		// No mode for one day: no request deletes exactly that on both versions.
		expect(valuesOf(deleteBy)).not.toContain('date');
	});

	it('shows each parameter of Delete, Get Many and Set Many only in its mode', () => {
		expect(named('delete', 'exchangeRateId')?.displayOptions?.show).toMatchObject({
			exchangeRateDeleteBy: ['id'],
		});
		expect(named('delete', 'fromCurrency')?.displayOptions?.show).toMatchObject({
			exchangeRateDeleteBy: ['pair'],
		});
		expect(named('getAll', 'toCurrency')?.displayOptions?.show).toMatchObject({
			exchangeRateFilterBy: ['pair'],
		});
		expect(named('setMany', 'fromCurrency')?.displayOptions?.show).not.toHaveProperty(
			'exchangeRateSetBy',
		);
		expect(named('setMany', 'toCurrency')?.displayOptions?.show).toMatchObject({
			exchangeRateSetBy: ['pair'],
		});
		expect(named('setMany', 'date')?.displayOptions?.show).toMatchObject({
			exchangeRateSetBy: ['date'],
		});
		expect(named('setMany', 'ratesByCurrency')?.type).toBe('fixedCollection');
		expect(named('setMany', 'ratesByDate')?.type).toBe('fixedCollection');
	});

	it('offers Output on the operations that read, and not on those that write', () => {
		for (const operation of ['get', 'getAll']) {
			expect(namesOf(parameters(operation)), operation).toContain('output');
		}
		for (const operation of ['create', 'update', 'delete', 'setMany']) {
			expect(namesOf(parameters(operation)), operation).not.toContain('output');
		}
	});

	it('offers a trace ID among the options of every operation', () => {
		for (const operation of OPERATIONS) {
			expect(namesOf(parameters(operation, 'options')), operation).toContain('traceId');
		}
	});
});

describe('Exchange Rate: Create', () => {
	const create = (rest: IDataObject = {}) =>
		params('create', {
			fromCurrency: picked('EUR'),
			toCurrency: picked('USD', 'code'),
			rate: '1.08',
			date: '2026-03-01',
			...rest,
		});

	it('stores a rate and returns it simplified', async () => {
		const { json, requests, options } = await run({
			parameters: create(),
			reply: () => ({ body: { data: march } }),
		});
		expect(requests).toHaveLength(1);
		expect(options).toMatchObject({ method: 'POST', url: `${API}/exchange-rates` });
		expect(options.body).toEqual({ from: 'EUR', to: 'USD', rate: '1.08', date: '2026-03-01' });
		expect(json).toEqual([simplifiedMarch]);
	});

	it('sends a number as a rate and a date-time as its day in the workflow timezone', async () => {
		const { options } = await run({
			timezone: 'America/New_York',
			parameters: create({ rate: 0.0000005, date: DateTime.fromISO('2026-03-02T02:00:00.000Z') }),
		});
		expect(options.body).toEqual({ from: 'EUR', to: 'USD', rate: '0.0000005', date: '2026-03-01' });
	});

	it.each([
		[{ fromCurrency: picked('') }, "'From Currency' is required"],
		[{ toCurrency: picked('') }, "'To Currency' is required"],
		[{ rate: '' }, "'Rate' is required"],
		[{ date: '' }, "'Date' is required"],
		[{ rate: 'high' }, '\'Rate\' must be a number such as 12.50, but got "high"'],
		[{ date: '2026-13-01' }, '\'Date\' must be a date, but got "2026-13-01"'],
		[{ date: '2026-02-30' }, '\'Date\' must be a date, but got "2026-02-30"'],
		[{ date: 'soon' }, '\'Date\' must be a date, but got "soon"'],
		// Firefly III would store a rate from a currency to itself.
		[{ toCurrency: picked('EUR', 'code') }, "'From Currency' and 'To Currency' are both EUR"],
	])('refuses %j before anything is sent', async (given, message) => {
		expect(await refusal({ parameters: create(given) })).toBe(message);
	});
});

describe('Exchange Rate: Get and Get Many', () => {
	it('gets one rate by its ID', async () => {
		const { json, options } = await run({
			parameters: params('get', { exchangeRateId: '31' }),
			reply: () => ({ body: { data: march } }),
		});
		expect(options).toMatchObject({ method: 'GET', url: `${API}/exchange-rates/31` });
		expect(json).toEqual([simplifiedMarch]);
	});

	it.each([
		['', "'Exchange Rate ID' is required"],
		['EUR', '\'Exchange Rate ID\' must be a whole number, but got "EUR"'],
	])('refuses the ID %j', async (exchangeRateId, message) => {
		expect(await refusal({ parameters: params('get', { exchangeRateId }) })).toBe(message);
	});

	it('lists every rate, or those of a pair', async () => {
		const every = await run({
			parameters: params('getAll', { returnAll: true }),
			reply: () => onePage(march),
		});
		expect(every.options.url).toBe(`${API}/exchange-rates?limit=100&page=1`);
		expect(every.json).toEqual([simplifiedMarch]);

		const pair = await run({
			parameters: params('getAll', {
				exchangeRateFilterBy: 'pair',
				fromCurrency: picked('EUR'),
				toCurrency: picked('USD'),
				limit: 5,
			}),
			reply: () => onePage(march),
		});
		expect(pair.options.url).toBe(`${API}/exchange-rates/EUR/USD?limit=5&page=1`);
	});

	it('needs both currencies for the rates of a pair', async () => {
		expect(
			await refusal({
				parameters: params('getAll', {
					exchangeRateFilterBy: 'pair',
					fromCurrency: picked('EUR'),
					toCurrency: picked(''),
				}),
			}),
		).toBe("'To Currency' is required");
	});
});

describe('Exchange Rate: Update', () => {
	const update = (rest: IDataObject = {}) =>
		params('update', { exchangeRateId: '31', rate: '1.1', ...rest });

	it('always sends the rate, which Firefly III requires, and the date when it was added', async () => {
		const { json, options } = await run({
			parameters: update(),
			reply: () => ({ body: { data: march } }),
		});
		expect(options).toMatchObject({ method: 'PUT', url: `${API}/exchange-rates/31` });
		expect(options.body).toEqual({ rate: '1.1' });
		expect(json).toEqual([simplifiedMarch]);

		const dated = await run({ parameters: update({ updateFields: { date: '2026-03-04' } }) });
		expect(dated.options.body).toEqual({ rate: '1.1', date: '2026-03-04' });
	});

	it.each([
		[{ rate: '' }, "'Rate' is required"],
		[{ updateFields: { date: '' } }, "'Date' cannot be empty"],
		[{ updateFields: { date: '2026-04-31' } }, '\'Date\' must be a date, but got "2026-04-31"'],
		[{ exchangeRateId: '' }, "'Exchange Rate ID' is required"],
	])('refuses %j before anything is sent', async (given, message) => {
		expect(await refusal({ parameters: update(given) })).toBe(message);
	});
});

describe('Exchange Rate: Delete', () => {
	it('deletes one rate by its ID', async () => {
		const { json, options } = await run({
			parameters: params('delete', { exchangeRateId: '31' }),
			reply: () => ({ statusCode: 204, body: '' }),
		});
		expect(options).toMatchObject({ method: 'DELETE', url: `${API}/exchange-rates/31` });
		expect(json).toEqual([{ deleted: true }]);
	});

	// Such a rate can exist, so it must be possible to remove it.
	it('takes a pair of one currency, which Create refuses', async () => {
		const { options } = await run({
			parameters: params('delete', {
				exchangeRateDeleteBy: 'pair',
				fromCurrency: picked('T4A', 'code'),
				toCurrency: picked('T4A'),
			}),
			reply: () => ({ statusCode: 204, body: '' }),
		});
		expect(options).toMatchObject({ method: 'DELETE', url: `${API}/exchange-rates/T4A/T4A` });
	});

	it('deletes the rates of one direction of a pair, with no date', async () => {
		const { options } = await run({
			parameters: params('delete', {
				exchangeRateDeleteBy: 'pair',
				fromCurrency: picked('T4A', 'code'),
				toCurrency: picked('T4B'),
			}),
			reply: () => ({ statusCode: 204, body: '' }),
		});
		expect(options).toMatchObject({ method: 'DELETE', url: `${API}/exchange-rates/T4A/T4B` });
	});

	it.each([
		[
			{ exchangeRateDeleteBy: 'pair', fromCurrency: picked('T4A'), toCurrency: picked('') },
			"'To Currency' is required",
		],
		[
			{ exchangeRateDeleteBy: 'pair', fromCurrency: picked(''), toCurrency: picked('T4B') },
			"'From Currency' is required",
		],
		[{ exchangeRateDeleteBy: 'all' }, '\'Delete\' must be one of id, pair, but got "all"'],
	])('refuses %j before anything is sent', async (given, message) => {
		// An empty currency would make the path of a pair the path of one rate.
		expect(
			await refusal({ parameters: params('delete', { exchangeRateId: '31', ...given }) }),
		).toBe(message);
	});
});

describe('Exchange Rate: Set Many', () => {
	const byDate = (rates: IDataObject[], rest: IDataObject = {}) =>
		params('setMany', {
			fromCurrency: picked('EUR'),
			date: '2026-03-01',
			ratesByCurrency: { rates },
			...rest,
		});
	const byPair = (rates: IDataObject[], rest: IDataObject = {}) =>
		params('setMany', {
			exchangeRateSetBy: 'pair',
			fromCurrency: picked('EUR'),
			toCurrency: picked('USD'),
			ratesByDate: { rates },
			...rest,
		});
	const april = record('32', 'EUR', 'GBP', '0.85', '2026-03-01T00:00:00+00:00');

	it('stores rates to several currencies on one day, and returns each', async () => {
		const { json, options } = await run({
			parameters: byDate([
				{ currency: picked('USD'), rate: '1.08' },
				{ currency: picked('GBP', 'code'), rate: 0.85 },
			]),
			reply: () => onePage(march, april),
		});
		expect(options).toMatchObject({
			method: 'POST',
			url: `${API}/exchange-rates/by-date/2026-03-01`,
		});
		expect(options.body).toEqual({ from: 'EUR', rates: { USD: '1.08', GBP: '0.85' } });
		expect(json.map((rate) => rate.id)).toEqual(['31', '32']);
		expect(json[0]).toEqual(simplifiedMarch);
	});

	it('stores rates of one pair on several days, one key per day', async () => {
		const { options } = await run({
			timezone: 'Europe/Berlin',
			parameters: byPair([
				{ date: '2026-03-01', rate: '1.08' },
				{ date: DateTime.fromISO('2026-03-01T23:30:00.000Z'), rate: '1.09' },
			]),
			reply: () => onePage(march),
		});
		expect(options).toMatchObject({
			method: 'POST',
			url: `${API}/exchange-rates/by-currencies/EUR/USD`,
		});
		expect(options.body).toEqual({ '2026-03-01': '1.08', '2026-03-02': '1.09' });
	});

	it.each([
		['no rate', byDate([]), "Add at least one rate to 'Rates'"],
		[
			'no list at all',
			params('setMany', { fromCurrency: picked('EUR'), date: '2026-03-01' }),
			"Add at least one rate to 'Rates'",
		],
		[
			'no day',
			byDate([{ currency: picked('USD'), rate: '1' }], { date: '' }),
			"'Date' is required",
		],
		[
			'no currency',
			byDate([{ currency: picked(''), rate: '1' }]),
			"'To Currency' of Rate 1 is required",
		],
		[
			'no rate value',
			byDate([{ currency: picked('USD'), rate: '' }]),
			"'Rate' of Rate 1 is required",
		],
		[
			'a currency twice',
			byDate([
				{ currency: picked('USD'), rate: '1' },
				{ currency: picked('USD', 'code'), rate: '2' },
			]),
			"'To Currency' USD is given twice in 'Rates'",
		],
		['no days', byPair([]), "Add at least one rate to 'Rates'"],
		[
			'no To currency',
			byPair([{ date: '2026-03-01', rate: '1' }], { toCurrency: picked('') }),
			"'To Currency' is required",
		],
		[
			'a pair of one currency',
			byPair([{ date: '2026-03-01', rate: '1' }], { toCurrency: picked('EUR', 'code') }),
			"'From Currency' and 'To Currency' are both EUR",
		],
		[
			'a day twice',
			byPair([
				{ date: '2026-03-01', rate: '1' },
				{ date: '2026-03-01T10:00:00', rate: '2' },
			]),
			"'Date' 2026-03-01 is given twice in 'Rates'",
		],
		[
			'a day that does not exist',
			byPair([{ date: '2026-13-01', rate: '1' }]),
			'\'Date\' of Rate 1 must be a date, but got "2026-13-01"',
		],
		[
			'a rate that is not a number',
			byPair([{ date: '2026-03-01', rate: 'x' }]),
			'\'Rate\' of Rate 1 must be a number such as 12.50, but got "x"',
		],
	])('refuses %s before anything is sent', async (_label, parameters, message) => {
		expect(await refusal({ parameters })).toBe(message);
	});
});
