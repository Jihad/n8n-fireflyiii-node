import type { IDataObject, INodeProperties, INodePropertyOptions } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';

import { router } from '../../nodes/FireFlyIII/actions/router';
import { Fireflyiii } from '../../nodes/FireFlyIII/Fireflyiii.node';
import { failure } from '../support/expect-error';
import { fakeExecute, httpError } from '../support/fake-context';
import type { FakeSetup } from '../support/fake-context';

const API = 'https://firefly.test/api/v1';

async function run(setup: FakeSetup) {
	const { context, requests } = fakeExecute(setup);
	const [output] = await router.call(context);
	return { json: output.map((item) => item.json), requests, options: requests[0]?.options };
}

/** The error of an operation that must fail, and what it sent before it did. */
async function failing(setup: FakeSetup) {
	const { context, requests } = fakeExecute(setup);
	const error = await failure(router.call(context));
	return {
		message: error.message,
		description: error.description,
		httpCode: 'httpCode' in error ? error.httpCode : undefined,
		sent: requests.map((request) => `${request.options.method} ${request.options.url}`),
	};
}

/** The message of an operation that must fail before anything is sent. */
async function refusal(setup: FakeSetup): Promise<string> {
	const { message, sent } = await failing(setup);
	expect(sent).toEqual([]);
	return message;
}

const params = (operation: string, rest: IDataObject = {}): IDataObject => ({
	resource: 'currency',
	operation,
	...rest,
});

const picked = (value: string, mode = 'list') => ({ __rl: true, mode, value });

const record = (id: string, attributes: IDataObject) => ({
	type: 'currencies',
	id,
	attributes,
	links: { self: `${API}/currencies/${String(attributes.code)}` },
});

const euro = record('1', {
	code: 'EUR',
	name: 'Euro',
	symbol: '€',
	decimal_places: 2,
	enabled: true,
	default: true,
	primary: true,
	created_at: null,
});
const simplifiedEuro = {
	id: '1',
	code: 'EUR',
	name: 'Euro',
	symbol: '€',
	decimal_places: 2,
	enabled: true,
	default: true,
	primary: true,
};
const dollar = record('8', { code: 'USD', name: 'US dollar', enabled: false });

const onePage = (...records: IDataObject[]) => ({
	body: { data: records, meta: { pagination: { current_page: 1, total_pages: 1 } } },
});

const rate = (id: string, from: string, to: string) => ({
	type: 'currency_exchange_rates',
	id,
	attributes: { from_currency_code: from, to_currency_code: to, rate: '1.1' },
});

// The description, as the editor and the readers see it.

const properties = new Fireflyiii().description.properties;

function parameters(operation: string, collection?: string): INodeProperties[] {
	const own = properties.filter((property) => {
		const show = property.displayOptions?.show ?? {};
		return (show.resource ?? []).includes('currency') && (show.operation ?? []).includes(operation);
	});
	if (collection === undefined) return own;
	const found = own.find((property) => property.name === collection);
	expect(found?.type, `${operation}: ${collection}`).toBe('collection');
	return (found?.options ?? []) as INodeProperties[];
}

const namesOf = (list: INodeProperties[]) => list.map((property) => property.name);
const sorted = (list: string[]) => [...list].sort((a, b) => a.localeCompare(b));

const OPERATIONS = ['create', 'delete', 'get', 'getAll', 'update'];

describe('Currency: what the form offers', () => {
	it('registers the five operations', () => {
		const operation = properties.find(
			(property) =>
				property.name === 'operation' &&
				(property.displayOptions?.show?.resource ?? []).includes('currency'),
		);
		const options = (operation?.options ?? []) as INodePropertyOptions[];
		expect(options.map((option) => [option.name, option.value, option.action])).toEqual([
			['Create', 'create', 'Create currency'],
			['Delete', 'delete', 'Delete currency'],
			['Get', 'get', 'Get currency'],
			['Get Many', 'getAll', 'Get many currencies'],
			['Update', 'update', 'Update currency'],
		]);
	});

	it('asks for the code, the name and the symbol on create', () => {
		expect(namesOf(parameters('create'))).toEqual([
			'code',
			'name',
			'symbol',
			'additionalFields',
			'options',
		]);
		for (const property of parameters('create').slice(0, 3)) {
			expect(property.required, property.name).toBe(true);
		}
		expect(namesOf(parameters('create', 'additionalFields'))).toEqual([
			'decimalPlaces',
			'enabled',
			'primary',
		]);
	});

	it('names a currency with a picker by code on Get, Update and Delete', () => {
		for (const operation of ['get', 'update', 'delete']) {
			const picker = parameters(operation).find((property) => property.name === 'currencyCode');
			expect(picker?.type, operation).toBe('resourceLocator');
			expect(
				(picker?.modes ?? []).map((mode) => mode.name),
				operation,
			).toEqual(['list', 'code']);
			expect(picker?.typeOptions, operation).toBeUndefined();
		}
	});

	it('chooses between a currency and the primary one on Get, without an expression', () => {
		const choice = parameters('get').find((property) => property.name === 'currencyChoice');
		expect(choice?.noDataExpression).toBe(true);
		expect(choice?.default).toBe('chosen');
		const options = (choice?.options ?? []) as INodePropertyOptions[];
		expect(options.map((option) => option.value)).toEqual(['chosen', 'primary']);
		const picker = parameters('get').find((property) => property.name === 'currencyCode');
		expect(picker?.displayOptions?.show).toEqual({
			resource: ['currency'],
			operation: ['get'],
			currencyChoice: ['chosen'],
		});
	});

	it('offers every field of a currency on update', () => {
		expect(namesOf(parameters('update', 'updateFields'))).toEqual([
			'code',
			'decimalPlaces',
			'enabled',
			'name',
			'primary',
			'symbol',
		]);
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

describe('Currency: Create', () => {
	const create = (rest: IDataObject = {}) =>
		params('create', { code: 'T4A', name: 'Cur test', symbol: 'T$', ...rest });

	it('creates a currency and returns it simplified', async () => {
		const { json, requests, options } = await run({
			parameters: create(),
			reply: () => ({ body: { data: euro } }),
		});
		expect(requests).toHaveLength(1);
		expect(options).toMatchObject({ method: 'POST', url: `${API}/currencies` });
		expect(options.body).toEqual({ code: 'T4A', name: 'Cur test', symbol: 'T$' });
		expect(json).toEqual([simplifiedEuro]);
	});

	it('sends Primary under `default`, the key Firefly III reads', async () => {
		// `primary`, as the specification names it, is ignored on 6.4.0 and 6.7.17.
		const { options } = await run({
			parameters: create({
				additionalFields: { decimalPlaces: 3, enabled: true, primary: true },
			}),
		});
		expect(options.body).toEqual({
			code: 'T4A',
			name: 'Cur test',
			symbol: 'T$',
			decimal_places: 3,
			enabled: true,
			default: true,
		});
	});

	it('leaves out Primary turned off, which is what a new currency is anyway', async () => {
		const { options } = await run({
			parameters: create({ additionalFields: { primary: false, enabled: false } }),
		});
		expect(options.body).toEqual({ code: 'T4A', name: 'Cur test', symbol: 'T$', enabled: false });
	});

	it('sends the code as typed: Firefly III keeps its case', async () => {
		const { options } = await run({ parameters: create({ code: 't4a' }) });
		expect(options.body).toMatchObject({ code: 't4a' });
	});

	it.each([
		[{ code: '' }, "'Code' is required"],
		[{ name: '  ' }, "'Name' is required"],
		[{ symbol: '' }, "'Symbol' is required"],
		[
			{ additionalFields: { decimalPlaces: 1.5 } },
			'\'Decimal Places\' must be a whole number, but got "1.5"',
		],
		[
			{ additionalFields: { primary: true, enabled: false } },
			'A currency cannot be the primary one and disabled',
		],
	])('refuses %j before anything is sent', async (given, message) => {
		expect(await refusal({ parameters: create(given) })).toBe(message);
	});
});

describe('Currency: Get', () => {
	it('gets a currency by its code, simplified by default', async () => {
		const { json, options } = await run({
			parameters: params('get', { currencyCode: picked('EUR') }),
			reply: () => ({ body: { data: euro } }),
		});
		expect(options).toMatchObject({ method: 'GET', url: `${API}/currencies/EUR` });
		expect(json).toEqual([simplifiedEuro]);
	});

	it('passes the code as given, in its case, and encoded', async () => {
		const { options } = await run({
			parameters: params('get', { currencyCode: picked('a/b', 'code') }),
			reply: () => ({ body: { data: euro } }),
		});
		expect(options.url).toBe(`${API}/currencies/a%2Fb`);
	});

	it('gets the primary currency without a code', async () => {
		const { json, options } = await run({
			parameters: params('get', { currencyChoice: 'primary', currencyCode: picked('') }),
			reply: () => ({ body: { data: euro } }),
		});
		expect(options).toMatchObject({ method: 'GET', url: `${API}/currencies/primary` });
		expect(json).toEqual([simplifiedEuro]);
	});

	it('can return the raw record or selected fields', async () => {
		const raw = await run({
			parameters: params('get', { currencyCode: picked('EUR'), output: 'raw' }),
			reply: () => ({ body: { data: euro } }),
		});
		expect(raw.json).toEqual([euro]);
		const selected = await run({
			parameters: params('get', {
				currencyCode: picked('EUR'),
				output: 'selectedFields',
				fields: 'code,enabled',
			}),
			reply: () => ({ body: { data: euro } }),
		});
		expect(selected.json).toEqual([{ id: '1', code: 'EUR', enabled: true }]);
	});

	it('refuses an empty picker before anything is sent', async () => {
		expect(await refusal({ parameters: params('get', { currencyCode: picked('') }) })).toBe(
			"'Currency' is required",
		);
	});
});

describe('Currency: Get Many', () => {
	it('lists the currencies, enabled or not, page by page up to the limit', async () => {
		const { json, options } = await run({
			parameters: params('getAll', { limit: 2 }),
			reply: () => onePage(euro, dollar),
		});
		// No filter: the list holds enabled and disabled currencies alike.
		expect(options).toMatchObject({ method: 'GET', url: `${API}/currencies?limit=2&page=1` });
		expect(json.map((currency) => currency.code)).toEqual(['EUR', 'USD']);
	});
});

describe('Currency: Update', () => {
	const update = (updateFields: IDataObject) =>
		params('update', { currencyCode: picked('T4A', 'code'), updateFields });

	it('sends only the fields that were added, Primary under `default`', async () => {
		const { json, options } = await run({
			parameters: update({ name: 'Cur renamed', enabled: false, decimalPlaces: 0 }),
			reply: () => ({ body: { data: euro } }),
		});
		expect(options).toMatchObject({ method: 'PUT', url: `${API}/currencies/T4A` });
		expect(options.body).toEqual({ name: 'Cur renamed', enabled: false, decimal_places: 0 });
		expect(json).toEqual([simplifiedEuro]);

		const primary = await run({ parameters: update({ primary: true, code: 'T4B' }) });
		expect(primary.options.body).toEqual({ code: 'T4B', default: true });
	});

	it.each([
		[{}, "Add at least one field to 'Update Fields'"],
		[{ name: '' }, "'Name' cannot be empty"],
		[{ symbol: ' ' }, "'Symbol' cannot be empty"],
		[{ code: '' }, "'Code' cannot be empty"],
		[{ primary: false }, "'Primary' can only be turned on"],
		[{ primary: true, enabled: false }, 'A currency cannot be the primary one and disabled'],
	])('refuses %j before anything is sent', async (updateFields, message) => {
		expect(await refusal({ parameters: update(updateFields) })).toBe(message);
	});

	it('explains the 409 Firefly III answers, without a message, to a currency it will not disable', async () => {
		const { message, description, httpCode, sent } = await failing({
			parameters: update({ enabled: false }),
			reply: () => {
				throw httpError(409, []);
			},
		});
		expect(sent).toEqual([`PUT ${API}/currencies/T4A`]);
		expect(message).toBe('Firefly III refused to disable the currency (HTTP 409)');
		expect(description).toContain('primary currency, it is in use, or it is the only enabled');
		expect(httpCode).toBe('409');
	});

	it('passes on a 409 that comes with a message, also to an update that disables', async () => {
		const { message } = await failing({
			parameters: update({ enabled: false }),
			reply: () => {
				throw httpError(409, { message: 'The record is locked.' });
			},
		});
		expect(message).not.toContain('refused to disable');
	});

	it('does not take a 409 to another update for that refusal', async () => {
		const { message } = await failing({
			parameters: update({ name: 'Euro' }),
			reply: () => {
				throw httpError(409, { message: 'Something else is in the way.' });
			},
		});
		expect(message).not.toContain('refused to disable');
	});

	it('passes other errors on as they are', async () => {
		const { message } = await failing({
			parameters: update({ name: 'Euro' }),
			reply: () => {
				throw httpError(422, {
					message: 'The name has already been taken.',
					errors: { name: ['The name has already been taken.'] },
				});
			},
		});
		expect(message).toBe("Firefly III rejected the data: 'name': The name has already been taken.");
	});
});

describe('Currency: Delete', () => {
	const remove = params('delete', { currencyCode: picked('T4A', 'code') });
	const READ = `GET ${API}/currencies/T4A`;
	const RATES = `GET ${API}/exchange-rates?limit=100&page=1`;
	/** Answers the read of the currency, and leaves the other requests to `rest`. */
	const server =
		(rest: NonNullable<FakeSetup['reply']>): FakeSetup['reply'] =>
		(request, index) =>
			index === 0
				? { body: { data: record('9', { code: 'T4A', name: 'Test' }) } }
				: rest(request, index - 1);

	it('deletes a currency that no exchange rate names', async () => {
		const { json, requests } = await run({
			parameters: remove,
			reply: server((_request, index) =>
				index === 0
					? onePage(rate('1', 'EUR', 'USD'), rate('2', 'T4AX', 'EUR'))
					: { statusCode: 204, body: '' },
			),
		});
		expect(requests.map((request) => `${request.options.method} ${request.options.url}`)).toEqual([
			READ,
			RATES,
			`DELETE ${API}/currencies/T4A`,
		]);
		expect(json).toEqual([{ deleted: true }]);
	});

	// A database that does not tell upper case from lower case deletes T4A when
	// it is asked for t4a, and the rates name T4A.
	it('looks for the rates of the code as Firefly III has it', async () => {
		const { message, sent } = await failing({
			parameters: params('delete', { currencyCode: picked('t4a', 'code') }),
			reply: (request, index) =>
				index === 0
					? { body: { data: record('9', { code: 'T4A', name: 'Test' }) } }
					: onePage(rate('5', 'T4A', 'EUR')),
		});
		expect(sent).toEqual([`GET ${API}/currencies/t4a`, RATES]);
		expect(message).toBe('The currency T4A has 1 exchange rate, so it was not deleted');
	});

	it.each([
		['from', rate('5', 'T4A', 'EUR')],
		['to', rate('5', 'EUR', 'T4A')],
	])('refuses a currency that a rate converts %s', async (_end, found) => {
		const { message, description, sent } = await failing({
			parameters: remove,
			reply: server(() => onePage(rate('1', 'EUR', 'USD'), found)),
		});
		// Firefly III would keep the rate, and answer 500 to every list of rates after.
		expect(sent).toEqual([READ, RATES]);
		expect(message).toBe('The currency T4A has 1 exchange rate, so it was not deleted');
		expect(description).toContain('Exchange Rate > Delete');
	});

	it('reads every page of rates before it decides', async () => {
		const { message } = await failing({
			parameters: remove,
			reply: server((_request, index) => ({
				body: {
					data:
						index === 0
							? [rate('1', 'EUR', 'USD')]
							: [rate('2', 'T4A', 'USD'), rate('3', 'USD', 'T4A')],
					meta: { pagination: { current_page: index + 1, total_pages: 2 } },
				},
			})),
		});
		expect(message).toBe('The currency T4A has 2 exchange rates, so it was not deleted');
	});
});
