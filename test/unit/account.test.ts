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
	expect(requests).toHaveLength(0);
	return error.message;
}

const params = (operation: string, rest: IDataObject = {}): IDataObject => ({
	resource: 'account',
	operation,
	...rest,
});

const picked = (value: string, mode = 'list') => ({ __rl: true, mode, value });

const record = (id: string, attributes: IDataObject) => ({
	type: 'accounts',
	id,
	attributes,
	links: { self: `${API}/accounts/${id}` },
});

const checking = record('7', {
	name: 'Checking',
	type: 'asset',
	account_role: 'defaultAsset',
	current_balance: '120.50',
	iban: null,
	active: true,
});
const savings = record('8', { name: 'Savings', type: 'asset', current_balance: '9000.00' });

const simplifiedChecking = {
	id: '7',
	name: 'Checking',
	type: 'asset',
	account_role: 'defaultAsset',
	current_balance: '120.50',
	active: true,
};

const onePage = (...records: IDataObject[]) => ({
	body: { data: records, meta: { pagination: { current_page: 1, total_pages: 1 } } },
});

// The description, as the editor and the readers see it.

const properties = new Fireflyiii().description.properties;

/** The parameters of an Account operation: its own, or those of one of its collections. */
function parameters(operation: string, collection?: string): INodeProperties[] {
	const own = properties.filter((property) => {
		const show = property.displayOptions?.show ?? {};
		return (show.resource ?? []).includes('account') && (show.operation ?? []).includes(operation);
	});
	if (collection === undefined) return own;
	const found = own.find((property) => property.name === collection);
	expect(found?.type, `${operation}: ${collection}`).toBe('collection');
	return (found?.options ?? []) as INodeProperties[];
}

const namesOf = (list: INodeProperties[]) => list.map((property) => property.name);

/** The values an options parameter offers. */
function offered(operation: string, name: string, collection?: string): string[] {
	const property = parameters(operation, collection).find((candidate) => candidate.name === name);
	expect(property?.type, `${operation}: ${name}`).toBe('options');
	const options = (property?.options ?? []) as INodePropertyOptions[];
	return options.map((option) => String(option.value));
}

const sorted = (list: string[]) => [...list].sort((a, b) => a.localeCompare(b));

// What Firefly III validates each value against. Roles and card types are from
// the API specification; the others were read from the server's validation
// rules for 6.4.0 (audit evidence 05: F5 and F8), where the specification is
// wrong about some of them.
const ROLES = ['defaultAsset', 'sharedAsset', 'savingAsset', 'ccAsset', 'cashWalletAsset'];
const CARD_TYPES = ['monthlyFull'];
const LIABILITY_TYPES = ['loan', 'debt', 'mortgage'];
const TYPE_FILTERS = ['all', 'asset', 'cash', 'expense', 'liabilities', 'revenue'];
const ACCEPTED = {
	create: {
		type: ['asset', 'expense', 'revenue', 'cash', 'liabilities', 'liability'],
		accountRole: ROLES,
		creditCardType: CARD_TYPES,
		liabilityType: LIABILITY_TYPES,
		liabilityDirection: ['credit', 'debit'],
		// No `daily`: 6.4.0 rejects it on create.
		interestPeriod: ['weekly', 'monthly', 'quarterly', 'half-year', 'yearly'],
	},
	update: {
		accountRole: ROLES,
		creditCardType: CARD_TYPES,
		liabilityType: LIABILITY_TYPES,
		interestPeriod: ['daily', 'monthly', 'yearly'],
	},
};

describe('Account: what the form offers', () => {
	it('registers the six operations', () => {
		const operation = properties.find(
			(property) =>
				property.name === 'operation' &&
				(property.displayOptions?.show?.resource ?? []).includes('account'),
		);
		const options = (operation?.options ?? []) as INodePropertyOptions[];
		expect(options.map((option) => [option.name, option.value, option.action])).toEqual([
			['Create', 'create', 'Create an account'],
			['Delete', 'delete', 'Delete an account'],
			['Get', 'get', 'Get an account'],
			['Get Many', 'getAll', 'Get many accounts'],
			['Search', 'search', 'Search accounts'],
			['Update', 'update', 'Update an account'],
		]);
	});

	it.each(Object.entries(ACCEPTED.create))(
		'offers no %s on create that the server rejects',
		(name, accepted) => {
			const values = offered('create', name);
			expect(values.length).toBeGreaterThan(0);
			for (const value of values) expect(accepted, value).toContain(value);
		},
	);

	it.each(Object.entries(ACCEPTED.update))(
		'offers no %s on update that the server rejects',
		(name, accepted) => {
			const values = offered('update', name, 'updateFields');
			expect(values.length).toBeGreaterThan(0);
			for (const value of values) expect(accepted, value).toContain(value);
		},
	);

	it('offers the values of each list in full', () => {
		expect(sorted(offered('create', 'type'))).toEqual(['asset', 'expense', 'liability', 'revenue']);
		for (const name of ['accountRole', 'creditCardType', 'liabilityType', 'interestPeriod']) {
			const key = name as keyof typeof ACCEPTED.update;
			expect(sorted(offered('create', name)), name).toEqual(sorted(ACCEPTED.create[key]));
			expect(sorted(offered('update', name, 'updateFields')), name).toEqual(
				sorted(ACCEPTED.update[key]),
			);
		}
		expect(sorted(offered('create', 'liabilityDirection'))).toEqual(['credit', 'debit']);
	});

	it('keeps the interest periods of create and update apart', () => {
		expect(offered('create', 'interestPeriod')).not.toContain('daily');
		const onUpdate = offered('update', 'interestPeriod', 'updateFields');
		for (const rejected of ['weekly', 'quarterly', 'half-year']) {
			expect(onUpdate).not.toContain(rejected);
		}
	});

	it('offers the same account types to narrow Get Many and Search', () => {
		expect(offered('getAll', 'type', 'filters')).toEqual(TYPE_FILTERS);
		expect(offered('search', 'accountType')).toEqual(TYPE_FILTERS);
		expect(offered('search', 'searchIn')).toEqual(['all', 'iban', 'id', 'name', 'number']);
	});

	it('shows the fields of a type only for that type', () => {
		const shownWhen = (name: string) => {
			const property = parameters('create').find((candidate) => candidate.name === name);
			const { resource, operation, ...when } = property?.displayOptions?.show ?? {};
			expect([resource, operation]).toEqual([['account'], ['create']]);
			return { when, required: property?.required === true };
		};
		const creditCard = { type: ['asset'], accountRole: ['ccAsset'] };
		expect(shownWhen('name')).toEqual({ when: {}, required: true });
		expect(shownWhen('type')).toEqual({ when: {}, required: true });
		expect(shownWhen('accountRole')).toEqual({ when: { type: ['asset'] }, required: true });
		expect(shownWhen('creditCardType')).toEqual({ when: creditCard, required: true });
		expect(shownWhen('monthlyPaymentDate')).toEqual({ when: creditCard, required: true });
		expect(shownWhen('liabilityType')).toEqual({ when: { type: ['liability'] }, required: true });
		expect(shownWhen('liabilityDirection')).toEqual({
			when: { type: ['liability'] },
			required: true,
		});
		expect(shownWhen('interest')).toEqual({ when: { type: ['liability'] }, required: false });
		expect(shownWhen('interestPeriod')).toEqual({ when: { type: ['liability'] }, required: false });
	});

	it('has no type and no liability direction among the update fields', () => {
		const names = namesOf(parameters('update', 'updateFields'));
		expect(names).not.toContain('type');
		expect(names).not.toContain('liabilityDirection');
	});

	it('offers pagination on Get Many and not on Search', () => {
		expect(namesOf(parameters('getAll'))).toEqual(
			expect.arrayContaining(['returnAll', 'limit', 'output', 'fields', 'filters', 'options']),
		);
		expect(namesOf(parameters('search'))).toEqual([
			'query',
			'searchIn',
			'accountType',
			'output',
			'fields',
			'options',
		]);
	});

	it('offers Output on the operations that read, and not on those that write', () => {
		for (const operation of ['get', 'getAll', 'search']) {
			expect(namesOf(parameters(operation)), operation).toContain('output');
		}
		for (const operation of ['create', 'update', 'delete']) {
			expect(namesOf(parameters(operation)), operation).not.toContain('output');
		}
	});

	it('lists the members of every collection in alphabetical order', () => {
		for (const operation of ['create', 'delete', 'get', 'getAll', 'search', 'update']) {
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
		for (const operation of ['create', 'delete', 'get', 'getAll', 'search', 'update']) {
			expect(namesOf(parameters(operation, 'options')), operation).toContain('traceId');
		}
	});
});

describe('Account: Create', () => {
	it('creates an asset account and returns it simplified', async () => {
		const { json, options } = await run({
			parameters: params('create', {
				name: 'Checking',
				type: 'asset',
				accountRole: 'defaultAsset',
			}),
			reply: () => ({ body: { data: checking } }),
		});
		expect(options).toMatchObject({ method: 'POST', url: `${API}/accounts` });
		expect(options.headers).toMatchObject({ 'Content-Type': 'application/json' });
		expect(options.body).toEqual({ name: 'Checking', type: 'asset', account_role: 'defaultAsset' });
		expect(json).toEqual([simplifiedChecking]);
	});

	it('creates a liability account with its direction', async () => {
		const { options } = await run({
			parameters: params('create', {
				name: 'Car loan',
				type: 'liability',
				liabilityType: 'loan',
				liabilityDirection: 'debit',
				interest: 5.3,
				interestPeriod: 'half-year',
			}),
		});
		expect(options.body).toEqual({
			name: 'Car loan',
			type: 'liability',
			liability_type: 'loan',
			liability_direction: 'debit',
			interest: '5.3',
			interest_period: 'half-year',
		});
	});

	it('leaves the interest of a liability out when none is given', async () => {
		const { options } = await run({
			parameters: params('create', {
				name: 'Owed by Sam',
				type: 'liability',
				liabilityType: 'debt',
				liabilityDirection: 'credit',
				interest: '',
			}),
		});
		expect(options.body).toEqual({
			name: 'Owed by Sam',
			type: 'liability',
			liability_type: 'debt',
			liability_direction: 'credit',
		});
	});

	it.each([
		['a Luxon DateTime, as {{ $now }} gives', DateTime.fromISO('2026-12-11T02:00:00.000Z')],
		['a JavaScript Date', new Date('2026-12-11T02:00:00.000Z')],
		['a date-time string with an offset', '2026-12-11T02:00:00.000Z'],
		['a date-time string without an offset', '2026-12-10T21:00:00'],
		['a plain date', '2026-12-10'],
	])('creates a credit card with its payment date from %s', async (_label, monthlyPaymentDate) => {
		const { options } = await run({
			timezone: 'America/New_York',
			parameters: params('create', {
				name: 'Visa',
				type: 'asset',
				accountRole: 'ccAsset',
				creditCardType: 'monthlyFull',
				monthlyPaymentDate,
			}),
		});
		expect(options.body).toEqual({
			name: 'Visa',
			type: 'asset',
			account_role: 'ccAsset',
			credit_card_type: 'monthlyFull',
			monthly_payment_date: '2026-12-10',
		});
	});

	it('sends only the fields of the chosen type', async () => {
		// What a node holds after it was switched from another type.
		const leftovers = {
			accountRole: 'ccAsset',
			creditCardType: 'monthlyFull',
			monthlyPaymentDate: '2026-01-15',
			liabilityType: 'loan',
			liabilityDirection: 'debit',
			interest: '5',
			interestPeriod: 'monthly',
		};
		const expense = await run({
			parameters: params('create', { ...leftovers, name: 'Supermarket', type: 'expense' }),
		});
		expect(expense.options.body).toEqual({ name: 'Supermarket', type: 'expense' });

		const revenue = await run({
			parameters: params('create', { ...leftovers, name: 'Employer', type: 'revenue' }),
		});
		expect(revenue.options.body).toEqual({ name: 'Employer', type: 'revenue' });

		const asset = await run({
			parameters: params('create', {
				...leftovers,
				name: 'Savings',
				type: 'asset',
				accountRole: 'savingAsset',
			}),
		});
		expect(asset.options.body).toEqual({
			name: 'Savings',
			type: 'asset',
			account_role: 'savingAsset',
		});
	});

	const everyAdditionalField = {
		accountNumber: '7009312345678',
		active: false,
		bic: 'BOFAUS3N',
		currency: picked('EUR', 'code'),
		iban: 'GB98MIDL07009312345678',
		includeNetWorth: false,
		latitude: 51.983333,
		longitude: '5.916667',
		notes: 'Shared with Sam',
		openingBalance: 1250.5,
		openingBalanceDate: '2026-01-01T00:00:00',
		order: 2,
		virtualBalance: '500',
		zoomLevel: 6,
	};

	it('sends every additional field under the key Firefly III takes', async () => {
		expect(sorted(namesOf(parameters('create', 'additionalFields')))).toEqual(
			sorted(Object.keys(everyAdditionalField)),
		);
		const { options } = await run({
			timezone: 'Europe/Berlin',
			parameters: params('create', {
				name: 'Checking',
				type: 'asset',
				accountRole: 'defaultAsset',
				additionalFields: everyAdditionalField,
			}),
		});
		expect(options.body).toEqual({
			name: 'Checking',
			type: 'asset',
			account_role: 'defaultAsset',
			account_number: '7009312345678',
			active: false,
			bic: 'BOFAUS3N',
			currency_code: 'EUR',
			iban: 'GB98MIDL07009312345678',
			include_net_worth: false,
			latitude: 51.983333,
			longitude: 5.916667,
			notes: 'Shared with Sam',
			opening_balance: '1250.5',
			opening_balance_date: '2026-01-01',
			order: 2,
			virtual_balance: '500',
			zoom_level: 6,
		});
	});

	it('leaves out an additional field that was added and left empty', async () => {
		const { options } = await run({
			parameters: params('create', {
				name: 'Supermarket',
				type: 'expense',
				additionalFields: { iban: '', notes: '  ', openingBalance: '', currency: picked('') },
			}),
		});
		expect(options.body).toEqual({ name: 'Supermarket', type: 'expense' });
	});

	it.each(ACCEPTED.create.interestPeriod)('sends the interest period %s', async (period) => {
		const { options } = await run({
			parameters: params('create', {
				name: 'Mortgage',
				type: 'liability',
				liabilityType: 'mortgage',
				liabilityDirection: 'debit',
				interestPeriod: period,
			}),
		});
		expect(options.body).toMatchObject({ interest_period: period });
	});

	it.each([
		[{ name: '  ', type: 'asset', accountRole: 'defaultAsset' }, 'Name is required'],
		[{ name: 'A', type: '' }, 'Type is required'],
		[
			{ name: 'A', type: 'cash' },
			'Type must be one of asset, expense, liability, revenue, but got "cash"',
		],
		[{ name: 'A', type: 'asset', accountRole: '' }, 'Account Role is required when Type is Asset'],
		[
			{ name: 'A', type: 'asset', accountRole: 'ccAsset', monthlyPaymentDate: '2026-01-15' },
			'Card Type is required when Account Role is Credit Card',
		],
		[
			{ name: 'A', type: 'asset', accountRole: 'ccAsset', creditCardType: 'monthlyFull' },
			'Monthly Payment Date is required when Account Role is Credit Card',
		],
		[
			{ name: 'A', type: 'liability', liabilityDirection: 'debit' },
			'Liability Type is required when Type is Liability',
		],
		[
			{ name: 'A', type: 'liability', liabilityType: 'loan' },
			'Liability Direction is required when Type is Liability',
		],
		[
			{
				name: 'A',
				type: 'liability',
				liabilityType: 'loan',
				liabilityDirection: 'debit',
				interestPeriod: 'daily',
			},
			'Interest Period must be one of half-year, monthly, quarterly, weekly, yearly, but got "daily"',
		],
		[
			{ name: 'A', type: 'expense', additionalFields: { openingBalance: 'a lot' } },
			'Opening Balance must be a number such as 12.50, but got "a lot"',
		],
	])('refuses %j before anything is sent', async (given, message) => {
		expect(await refusal({ parameters: params('create', given) })).toBe(message);
	});
});

describe('Account: Get', () => {
	it('gets one account, simplified by default', async () => {
		const { json, options } = await run({
			parameters: params('get', { accountId: picked('7') }),
			reply: () => ({ body: { data: checking } }),
		});
		expect(options).toMatchObject({ method: 'GET', url: `${API}/accounts/7` });
		expect(options.body).toBeUndefined();
		expect(json).toEqual([simplifiedChecking]);
	});

	it('can return the raw record or selected fields', async () => {
		const raw = await run({
			parameters: params('get', { accountId: picked('7'), output: 'raw' }),
			reply: () => ({ body: { data: checking } }),
		});
		expect(raw.json).toEqual([checking]);

		const selected = await run({
			parameters: params('get', {
				accountId: picked('7'),
				output: 'selectedFields',
				fields: 'name, iban',
			}),
			reply: () => ({ body: { data: checking } }),
		});
		// A field that was asked for stays, even when it is null.
		expect(selected.json).toEqual([{ id: '7', name: 'Checking', iban: null }]);
	});

	it.each([
		['a date-time string', '2026-12-11T02:00:00.000Z'],
		['a Luxon DateTime', DateTime.fromISO('2026-12-11T02:00:00.000Z')],
	])('sends Balance Date as date=YYYY-MM-DD from %s', async (_label, balanceDate) => {
		// 02:00 UTC on the 11th is still the 10th in New York.
		const { options } = await run({
			timezone: 'America/New_York',
			parameters: params('get', { accountId: picked('7', 'id'), options: { balanceDate } }),
		});
		expect(options.url).toBe(`${API}/accounts/7?date=2026-12-10`);
	});

	it('accepts a bare ID, as an expression or an AI agent gives it', async () => {
		const { options } = await run({ parameters: params('get', { accountId: 7 }) });
		expect(options.url).toBe(`${API}/accounts/7`);
	});

	it('refuses a Balance Date that is not a date', async () => {
		const message = await refusal({
			parameters: params('get', { accountId: picked('7'), options: { balanceDate: 5 } }),
		});
		expect(message).toBe('Balance Date must be a date, but got "5"');
	});
});

describe('Account: Get Many', () => {
	it('asks for one page of 50 by default and returns one item per account', async () => {
		const { json, requests } = await run({
			parameters: params('getAll'),
			reply: () => onePage(checking, savings),
		});
		expect(requests).toHaveLength(1);
		expect(requests[0].options).toMatchObject({
			method: 'GET',
			url: `${API}/accounts?limit=50&page=1`,
		});
		expect(json).toEqual([
			simplifiedChecking,
			{ id: '8', name: 'Savings', type: 'asset', current_balance: '9000.00' },
		]);
	});

	it('sends the type and the balance date as plain query parameters', async () => {
		// 23:30 UTC on 31 December is already 1 January in Berlin.
		const { options } = await run({
			timezone: 'Europe/Berlin',
			parameters: params('getAll', {
				filters: { type: 'liabilities', balanceDate: '2026-12-31T23:30:00.000Z' },
			}),
			reply: () => onePage(),
		});
		expect(options.url).toBe(`${API}/accounts?type=liabilities&date=2027-01-01&limit=50&page=1`);
	});

	it.each(TYPE_FILTERS)('sends the type %s as offered', async (type) => {
		const { options } = await run({
			parameters: params('getAll', { filters: { type } }),
			reply: () => onePage(),
		});
		expect(options.url).toBe(`${API}/accounts?type=${type}&limit=50&page=1`);
	});

	it('stops at the limit', async () => {
		const { json, options } = await run({
			parameters: params('getAll', { limit: 1 }),
			reply: () => onePage(checking, savings),
		});
		expect(options.url).toBe(`${API}/accounts?limit=1&page=1`);
		expect(json).toHaveLength(1);
	});

	it('reads every page when Return All is on', async () => {
		const { json, requests } = await run({
			parameters: params('getAll', { returnAll: true, output: 'selectedFields', fields: 'name' }),
			reply: (_request, index) => ({
				body: {
					data: [index === 0 ? checking : savings],
					meta: { pagination: { current_page: index + 1, total_pages: 2 } },
				},
			}),
		});
		expect(requests.map((request) => request.options.url)).toEqual([
			`${API}/accounts?limit=100&page=1`,
			`${API}/accounts?limit=100&page=2`,
		]);
		expect(json).toEqual([
			{ id: '7', name: 'Checking' },
			{ id: '8', name: 'Savings' },
		]);
	});

	it('refuses a type the server does not know', async () => {
		const message = await refusal({ parameters: params('getAll', { filters: { type: 'loan' } }) });
		expect(message).toBe(
			'Type must be one of all, asset, cash, expense, liabilities, revenue, but got "loan"',
		);
	});
});

describe('Account: Search', () => {
	const query = (url: string) => new URL(url).searchParams;

	it('searches every field and every type unless told otherwise', async () => {
		const { json, requests } = await run({
			parameters: params('search', { query: ' checking ' }),
			reply: () => ({ body: { data: [checking, savings] } }),
		});
		expect(requests).toHaveLength(1);
		expect(requests[0].options).toMatchObject({
			method: 'GET',
			url: `${API}/search/accounts?query=checking&field=all&type=all`,
		});
		expect(json).toHaveLength(2);
		expect(json[0]).toEqual(simplifiedChecking);
	});

	it.each(['all', 'iban', 'id', 'name', 'number'])(
		'always sends the field, here %s, and never a limit or a page',
		async (searchIn) => {
			const { options } = await run({
				parameters: params('search', { query: 'NL02', searchIn, accountType: 'asset' }),
				reply: () => ({ body: { data: [] } }),
			});
			const sent = query(options.url);
			expect([...sent.keys()].sort()).toEqual(['field', 'query', 'type']);
			expect(sent.get('field')).toBe(searchIn);
			expect(sent.get('type')).toBe('asset');
			expect(sent.has('limit')).toBe(false);
			expect(sent.has('page')).toBe(false);
		},
	);

	it.each(TYPE_FILTERS)('sends the type %s as offered', async (accountType) => {
		const { options } = await run({ parameters: params('search', { query: 'a', accountType }) });
		expect(query(options.url).get('type')).toBe(accountType);
	});

	it('sends one request even when the reply claims there are more pages', async () => {
		const { json, requests } = await run({
			parameters: params('search', { query: 'a' }),
			reply: () => ({
				body: {
					data: [checking, savings],
					meta: { pagination: { total: 120, per_page: 50, current_page: 1, total_pages: 3 } },
				},
			}),
		});
		expect(requests).toHaveLength(1);
		expect(json).toHaveLength(2);
	});

	it('encodes the query', async () => {
		const { options } = await run({ parameters: params('search', { query: 'café & co' }) });
		expect(options.url).toBe(
			`${API}/search/accounts?query=caf%C3%A9%20%26%20co&field=all&type=all`,
		);
		expect(query(options.url).get('query')).toBe('café & co');
	});

	it('applies the output mode to every hit', async () => {
		const { json } = await run({
			parameters: params('search', { query: 'a', output: 'raw' }),
			reply: () => ({ body: { data: [checking, savings] } }),
		});
		expect(json).toEqual([checking, savings]);
	});

	it.each([
		[{ query: '  ' }, 'Query is required'],
		[
			{ query: 'a', searchIn: 'bic' },
			'Search In must be one of all, iban, id, name, number, but got "bic"',
		],
		[
			{ query: 'a', accountType: 'liability' },
			'Type must be one of all, asset, cash, expense, liabilities, revenue, but got "liability"',
		],
	])('refuses %j before anything is sent', async (given, message) => {
		expect(await refusal({ parameters: params('search', given) })).toBe(message);
	});
});

describe('Account: Update', () => {
	it('sends only the fields that were added and returns the account simplified', async () => {
		const { json, options } = await run({
			parameters: params('update', {
				accountId: picked('7'),
				updateFields: { notes: 'Closed in March', active: false },
			}),
			reply: () => ({ body: { data: checking } }),
		});
		expect(options).toMatchObject({ method: 'PUT', url: `${API}/accounts/7` });
		expect(options.headers).toMatchObject({ 'Content-Type': 'application/json' });
		// No name, although the specification calls it required: the server does not.
		expect(options.body).toEqual({ notes: 'Closed in March', active: false });
		expect(json).toEqual([simplifiedChecking]);
	});

	it('clears a field that was added and left empty', async () => {
		const { options } = await run({
			parameters: params('update', {
				accountId: picked('7'),
				updateFields: {
					iban: '',
					notes: '  ',
					openingBalanceDate: '',
					virtualBalance: null,
					latitude: '',
				},
			}),
		});
		expect(options.body).toEqual({
			iban: null,
			notes: null,
			opening_balance_date: null,
			virtual_balance: null,
			latitude: null,
		});
	});

	const everyUpdateField = {
		accountNumber: '7009312345678',
		accountRole: 'savingAsset',
		active: true,
		bic: 'BOFAUS3N',
		creditCardType: 'monthlyFull',
		currency: picked('USD'),
		iban: 'NL02ABNA0123456789',
		includeNetWorth: true,
		interest: 1.5,
		interestPeriod: 'daily',
		latitude: -33.9,
		liabilityType: 'mortgage',
		longitude: 151.2,
		monthlyPaymentDate: '2026-02-15T00:00:00',
		name: 'Renamed',
		notes: 'A note',
		openingBalance: '10',
		openingBalanceDate: '2026-02-01',
		order: '3',
		virtualBalance: 0,
		zoomLevel: 10,
	};

	it('sends every update field under the key Firefly III takes', async () => {
		expect(sorted(namesOf(parameters('update', 'updateFields')))).toEqual(
			sorted(Object.keys(everyUpdateField)),
		);
		const { options } = await run({
			timezone: 'Europe/Berlin',
			parameters: params('update', { accountId: picked('7'), updateFields: everyUpdateField }),
		});
		expect(options.body).toEqual({
			account_number: '7009312345678',
			account_role: 'savingAsset',
			active: true,
			bic: 'BOFAUS3N',
			credit_card_type: 'monthlyFull',
			currency_code: 'USD',
			iban: 'NL02ABNA0123456789',
			include_net_worth: true,
			interest: '1.5',
			interest_period: 'daily',
			latitude: -33.9,
			liability_type: 'mortgage',
			longitude: 151.2,
			monthly_payment_date: '2026-02-15',
			name: 'Renamed',
			notes: 'A note',
			opening_balance: '10',
			opening_balance_date: '2026-02-01',
			order: 3,
			virtual_balance: '0',
			zoom_level: 10,
		});
	});

	it.each(ACCEPTED.update.interestPeriod)('sends the interest period %s', async (period) => {
		const { options } = await run({
			parameters: params('update', {
				accountId: picked('7'),
				updateFields: { interestPeriod: period },
			}),
		});
		expect(options.body).toEqual({ interest_period: period });
	});

	it('does not send a type or a liability direction, which the server does not take', async () => {
		const { options } = await run({
			parameters: params('update', {
				accountId: picked('7'),
				updateFields: { name: 'Renamed', type: 'expense', liabilityDirection: 'credit' },
			}),
		});
		expect(options.body).toEqual({ name: 'Renamed' });
	});

	it.each([
		[{}, 'Add at least one field to Update Fields'],
		[{ updateFields: {} }, 'Add at least one field to Update Fields'],
		[{ updateFields: { type: 'expense' } }, 'Add at least one field to Update Fields'],
		[
			{ updateFields: { interestPeriod: 'quarterly' } },
			'Interest Period must be one of daily, monthly, yearly, but got "quarterly"',
		],
		[
			{ updateFields: { liabilityType: 'none' } },
			'Liability Type must be one of debt, loan, mortgage, but got "none"',
		],
		[
			{ updateFields: { openingBalanceDate: 5 } },
			'Opening Balance Date must be a date, but got "5"',
		],
	])('refuses %j before anything is sent', async (given, message) => {
		const parameters = params('update', { accountId: picked('7'), ...given });
		expect(await refusal({ parameters })).toBe(message);
	});
});

describe('Account: Delete', () => {
	it('deletes the account and says so', async () => {
		const { json, options } = await run({
			parameters: params('delete', { accountId: picked('7') }),
			reply: () => ({ statusCode: 204, headers: {}, body: '' }),
		});
		expect(options).toMatchObject({ method: 'DELETE', url: `${API}/accounts/7` });
		expect(options.body).toBeUndefined();
		expect(json).toEqual([{ deleted: true }]);
	});
});

describe('Account: every operation', () => {
	const account = { accountId: picked('7') };
	const minimal: Array<[string, IDataObject]> = [
		['create', { name: 'Supermarket', type: 'expense' }],
		['delete', account],
		['get', account],
		['getAll', {}],
		['search', { query: 'a' }],
		['update', { ...account, updateFields: { name: 'Renamed' } }],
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
		expect(message).toBe('Trace ID must be a UUID, but got "abc"');
	});

	const withAccount = minimal.filter(([, given]) => 'accountId' in given);

	it('covers the three operations that take an account', () => {
		expect(withAccount.map(([operation]) => operation)).toEqual(['delete', 'get', 'update']);
	});

	it.each(withAccount)('%s refuses an ID that is a path', async (operation, given) => {
		for (const accountId of [
			picked('../budgets/1', 'id'),
			picked('../budgets/1'),
			'../budgets/1',
		]) {
			const message = await refusal({ parameters: params(operation, { ...given, accountId }) });
			expect(message).toBe('Account ID must be a whole number, but got "../budgets/1"');
		}
	});

	it.each(withAccount)('%s requires the account', async (operation, given) => {
		const message = await refusal({
			parameters: params(operation, { ...given, accountId: picked('') }),
		});
		expect(message).toBe('Account is required');
	});
});
