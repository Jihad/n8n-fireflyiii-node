import type { IDataObject, INodeProperties, INodePropertyOptions } from 'n8n-workflow';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { router } from '../../nodes/FireFlyIII/actions/router';
import { Fireflyiii } from '../../nodes/FireFlyIII/Fireflyiii.node';
import { failure } from '../support/expect-error';
import { fakeExecute } from '../support/fake-context';
import type { FakeReply, FakeSetup, SentRequest } from '../support/fake-context';
import { DateTime } from '../support/luxon.mjs';

const API = 'https://firefly.test/api/v1';

async function run(setup: FakeSetup) {
	const { context, requests } = fakeExecute(setup);
	const [output] = await router.call(context);
	return {
		json: output.map((item) => item.json),
		requests,
		options: requests[0]?.options,
		/** The request that writes: the last one. An operation may read first. */
		sent: requests[requests.length - 1]?.options,
		/** Each request as method and path. */
		calls: requests.map(({ options }) => `${options.method} ${options.url.replace(API, '')}`),
	};
}

/** The message of an operation that must fail before anything is sent. */
async function refusal(setup: FakeSetup): Promise<string> {
	const { context, requests } = fakeExecute(setup);
	const error = await failure(router.call(context));
	expect(requests).toHaveLength(0);
	return error.message;
}

const params = (operation: string, rest: IDataObject = {}): IDataObject => ({
	resource: 'piggyBank',
	operation,
	...rest,
});

const picked = (value: string, mode = 'list') => ({ __rl: true, mode, value });

/** The Accounts list as n8n hands it over: `[account ID, saved amount]` per entry. */
const accountsOf = (...entries: Array<[string, (string | number)?]>): IDataObject => ({
	account: entries.map(([id, saved]) => ({ accountId: picked(id), savedAmount: saved ?? '' })),
});

const bicycle = {
	type: 'piggy_banks',
	id: '5',
	attributes: {
		name: 'Bicycle',
		accounts: [
			{ account_id: '1', name: 'Savings', current_amount: '120.00' },
			{ account_id: '2', name: 'Checking', current_amount: '30.00' },
		],
		currency_code: 'EUR',
		target_amount: '1500.00',
		current_amount: '150.00',
		start_date: '2026-01-01T00:00:00+01:00',
		target_date: '2027-06-30T00:00:00+02:00',
		notes: null,
	},
};
const simplifiedBicycle = {
	id: '5',
	name: 'Bicycle',
	accounts: bicycle.attributes.accounts,
	currency_code: 'EUR',
	target_amount: '1500.00',
	current_amount: '150.00',
	start_date: '2026-01-01T00:00:00+01:00',
	target_date: '2027-06-30T00:00:00+02:00',
};

const savings = {
	type: 'accounts',
	id: '1',
	attributes: { name: 'Savings', type: 'asset', currency_id: '1', currency_code: 'EUR' },
};

const onePage = (...records: IDataObject[]) => ({
	body: { data: records, meta: { pagination: { current_page: 1, total_pages: 1 } } },
});

/** Answers the reads an operation makes before it writes, and then the write. */
const server = ({ options }: SentRequest): FakeReply => {
	if (options.method === 'DELETE') return { statusCode: 204, headers: {}, body: '' };
	if (options.url.includes('/accounts/')) return { body: { data: savings } };
	return { body: { data: bicycle } };
};

const properties = new Fireflyiii().description.properties;

/** The parameters of a Piggy Bank operation: its own, or those of one of its collections. */
function parameters(operation: string, collection?: string): INodeProperties[] {
	const own = properties.filter((property) => {
		const show = property.displayOptions?.show ?? {};
		return (
			(show.resource ?? []).includes('piggyBank') && (show.operation ?? []).includes(operation)
		);
	});
	if (collection === undefined) return own;
	const found = own.find((property) => property.name === collection);
	expect(found?.type, `${operation}: ${collection}`).toBe('collection');
	return (found?.options ?? []) as INodeProperties[];
}

const namesOf = (list: INodeProperties[]) => list.map((property) => property.name);
const sorted = (list: string[]) => [...list].sort((a, b) => a.localeCompare(b));

const OPERATIONS = ['create', 'delete', 'get', 'getAll', 'getEvents', 'update'];

describe('Piggy Bank: what the form offers', () => {
	it('registers the six operations', () => {
		const operation = properties.find(
			(property) =>
				property.name === 'operation' &&
				(property.displayOptions?.show?.resource ?? []).includes('piggyBank'),
		);
		const options = (operation?.options ?? []) as INodePropertyOptions[];
		expect(options.map((option) => [option.name, option.value, option.action])).toEqual([
			['Create', 'create', 'Create piggy bank'],
			['Delete', 'delete', 'Delete piggy bank'],
			['Get', 'get', 'Get piggy bank'],
			['Get Events', 'getEvents', 'Get piggy bank events'],
			['Get Many', 'getAll', 'Get many piggy banks'],
			['Update', 'update', 'Update piggy bank'],
		]);
	});

	// Firefly III wants a target amount, a start date and a currency as well.
	// The node fills those in, as the form of Firefly III does.
	it('asks for a name and accounts, and offers the target amount next to them', () => {
		expect(namesOf(parameters('create'))).toEqual([
			'name',
			'accounts',
			'targetAmount',
			'additionalFields',
			'options',
		]);
		const required = parameters('create').filter((property) => property.required === true);
		expect(namesOf(required)).toEqual(['name']);
	});

	it('takes the accounts as a list of pickers, each with what is saved in it', () => {
		for (const [operation, list] of [
			['create', parameters('create')],
			['update', parameters('update', 'updateFields')],
		] as const) {
			const accounts = list.find((property) => property.name === 'accounts');
			expect(accounts, operation).toMatchObject({
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
			});
			const [group] = (accounts?.options ?? []) as Array<{
				name: string;
				values: INodeProperties[];
			}>;
			expect(group.name).toBe('account');
			expect(namesOf(group.values)).toEqual(['accountId', 'savedAmount']);
			const [account] = group.values;
			expect(account.type).toBe('resourceLocator');
			// Asset accounts and liabilities only: the server answers HTTP 500 to others.
			expect(JSON.stringify(account)).toContain('searchPiggyBankAccounts');
		}
	});

	// The server ignores `active`, a `current_amount` of the whole piggy bank
	// and, on an update, the currency. The currency of a new piggy bank can only
	// be that of its accounts, so the node takes it from there.
	it('offers no field that the server ignores or that has only one answer', () => {
		const create = namesOf(parameters('create', 'additionalFields'));
		const update = namesOf(parameters('update', 'updateFields'));
		for (const name of ['active', 'currentAmount', 'currency']) {
			expect(create).not.toContain(name);
			expect(update).not.toContain(name);
		}
	});

	it('names the Filter By of Get Many and the source of Get Events after themselves', () => {
		const choices = (operation: string, name: string) => {
			const property = parameters(operation).find((candidate) => candidate.name === name);
			expect(property?.noDataExpression, name).toBe(true);
			return ((property?.options ?? []) as INodePropertyOptions[]).map((option) => option.value);
		};
		expect(choices('getAll', 'piggyBankFilterBy')).toEqual(['account', 'none', 'objectGroup']);
		expect(choices('getEvents', 'eventsOf')).toEqual(['piggyBank', 'transaction']);
	});

	// The lists take a page and a page size only.
	it('offers no filters and no dates on the lists', () => {
		const fixed = ['returnAll', 'limit', 'output', 'fields', 'options'];
		expect(namesOf(parameters('getAll'))).toEqual([
			'piggyBankFilterBy',
			'accountId',
			'objectGroupId',
			...fixed,
		]);
		expect(namesOf(parameters('getEvents'))).toEqual([
			'eventsOf',
			'piggyBankId',
			'transactionId',
			...fixed,
		]);
		for (const operation of ['getAll', 'getEvents']) {
			expect(namesOf(parameters(operation, 'options')), operation).toEqual(['traceId']);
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

	it('offers Output on the operations that read, and not on those that write', () => {
		for (const operation of ['get', 'getAll', 'getEvents']) {
			expect(namesOf(parameters(operation)), operation).toContain('output');
		}
		for (const operation of ['create', 'update', 'delete']) {
			expect(namesOf(parameters(operation)), operation).not.toContain('output');
		}
	});

	// 6.4.0 answers 422 to every way of taking a piggy bank out of its group.
	it('says that older versions keep a piggy bank in its group', () => {
		const group = parameters('update', 'updateFields').find(
			(property) => property.name === 'objectGroup',
		);
		expect(group?.description).toContain('6.4.0');
	});
});

describe('Piggy Bank: Create', () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	const required = { name: 'Bicycle', accounts: accountsOf(['1']) };

	it('fills in what Firefly III wants and its own form does not ask for', async () => {
		// 23:30 UTC on 31 December is already 1 January in Berlin.
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-12-31T23:30:00Z'));

		const { json, calls, sent } = await run({
			timezone: 'Europe/Berlin',
			parameters: params('create', required),
			reply: server,
		});
		expect(calls).toEqual(['GET /accounts/1', 'POST /piggy-banks']);
		expect(sent.body).toEqual({
			name: 'Bicycle',
			// Not `id`, as the specification has it. No amount: the server answers
			// 422 to an empty one.
			accounts: [{ account_id: '1' }],
			// A target of zero is how the server takes "no target".
			target_amount: '0',
			start_date: '2027-01-01',
			// A piggy bank can only have the currency of its accounts. By its ID:
			// given the code, the server stores its primary currency instead.
			transaction_currency_id: '1',
		});
		expect(json).toEqual([simplifiedBicycle]);
	});

	it('takes the currency from the first account, whatever its ID looks like', async () => {
		const { calls, sent } = await run({
			parameters: params('create', { name: 'Bicycle', accounts: accountsOf(['7'], ['8']) }),
			reply: ({ options }) =>
				options.method === 'GET'
					? { body: { data: { id: '7', attributes: { currency_id: 12, currency_code: 'USD' } } } }
					: { body: { data: bicycle } },
		});
		expect(calls).toEqual(['GET /accounts/7', 'POST /piggy-banks']);
		expect(sent.body).toMatchObject({ transaction_currency_id: '12' });
		expect(sent.body).not.toHaveProperty('transaction_currency_code');
	});

	it('sends every field under the key Firefly III takes', async () => {
		const everyField = {
			notes: 'For the summer',
			objectGroup: picked('4', 'id'),
			order: 2,
			startDate: DateTime.fromISO('2026-01-01T00:30:00', { zone: 'Europe/Berlin' }),
			targetDate: '2027-06-30',
		};
		expect(sorted(namesOf(parameters('create', 'additionalFields')))).toEqual(
			sorted(Object.keys(everyField)),
		);
		const { calls, sent } = await run({
			timezone: 'Europe/Berlin',
			parameters: params('create', {
				name: 'Bicycle',
				accounts: accountsOf(['1', '120.5'], ['2', 30]),
				targetAmount: 1500,
				additionalFields: everyField,
			}),
			reply: server,
		});
		expect(calls).toEqual(['GET /accounts/1', 'POST /piggy-banks']);
		expect(sent.body).toEqual({
			name: 'Bicycle',
			accounts: [
				{ account_id: '1', current_amount: '120.5' },
				{ account_id: '2', current_amount: '30' },
			],
			target_amount: '1500',
			transaction_currency_id: '1',
			notes: 'For the summer',
			object_group_id: '4',
			order: 2,
			start_date: '2026-01-01',
			target_date: '2027-06-30',
		});
	});

	it('names an object group that Firefly III creates when it does not exist', async () => {
		const { sent } = await run({
			parameters: params('create', {
				...required,
				additionalFields: { objectGroup: picked('Travel', 'name') },
			}),
			reply: server,
		});
		expect(sent.body).toMatchObject({ object_group_title: 'Travel' });
		expect(sent.body).not.toHaveProperty('object_group_id');
	});

	it('leaves out an additional field that was added and left empty', async () => {
		const { sent } = await run({
			parameters: params('create', {
				...required,
				targetAmount: ' ',
				additionalFields: {
					notes: ' ',
					targetDate: '',
					startDate: '',
					objectGroup: picked(''),
				},
			}),
			reply: server,
		});
		expect(Object.keys(sent.body as IDataObject).sort()).toEqual([
			'accounts',
			'name',
			'start_date',
			'target_amount',
			'transaction_currency_id',
		]);
		expect(sent.body).toMatchObject({ target_amount: '0' });
	});

	it('reads one account that an expression gave as an object, not a list', async () => {
		const { sent } = await run({
			parameters: params('create', {
				name: 'Bicycle',
				accounts: { account: { accountId: picked('7', 'id'), savedAmount: '10' } },
			}),
			reply: server,
		});
		expect(sent.body).toMatchObject({ accounts: [{ account_id: '7', current_amount: '10' }] });
	});

	it.each([
		[{ name: ' ' }, "'Name' is required"],
		[{ accounts: {} }, 'A piggy bank needs at least one account'],
		[{ accounts: { account: [] } }, 'A piggy bank needs at least one account'],
		[{ accounts: accountsOf(['']) }, "'Account' is required in entry 1 of 'Accounts'"],
		[{ accounts: accountsOf(['1'], ['2'], ['1', '5']) }, "Account 1 is listed twice in 'Accounts'"],
		[
			{ accounts: accountsOf(['1', 'a lot']) },
			'\'Saved Amount\' must be a number such as 12.50, but got "a lot"',
		],
		[{ accounts: { account: ['1'] } }, "'Accounts' must be a list of accounts, but got a list"],
		[
			{ accounts: { account: [{ accountId: picked('../bills/1', 'id') }] } },
			'The ID in \'Account\' must be a whole number, but got "../bills/1"',
		],
		[{ targetAmount: 'much' }, '\'Target Amount\' must be a number such as 12.50, but got "much"'],
		[{ additionalFields: { order: 1.5 } }, '\'Order\' must be a whole number, but got "1.5"'],
	])('refuses %j before anything is sent', async (given, message) => {
		expect(await refusal({ parameters: params('create', { ...required, ...given }) })).toBe(
			message,
		);
	});

	it('says so when the account has no currency to take', async () => {
		const { context, requests } = fakeExecute({
			parameters: params('create', required),
			reply: () => ({ body: { data: { id: '1', attributes: { name: 'Savings' } } } }),
		});
		const error = await failure(router.call(context));
		expect(error.message).toBe('Account 1 has no currency to give the piggy bank');
		expect(error.description).toContain('asset accounts and liabilities');
		// Nothing was created.
		expect(requests.map(({ options }) => options.method)).toEqual(['GET']);
	});
});

describe('Piggy Bank: Get and Get Many', () => {
	it('gets one piggy bank, simplified by default', async () => {
		const { json, options } = await run({
			parameters: params('get', { piggyBankId: picked('5') }),
			reply: server,
		});
		expect(options).toMatchObject({ method: 'GET', url: `${API}/piggy-banks/5` });
		expect(json).toEqual([simplifiedBicycle]);
	});

	it('returns the record as it came, or the fields that were named', async () => {
		const get = { piggyBankId: picked('5', 'id') };
		const raw = await run({ parameters: params('get', { ...get, output: 'raw' }), reply: server });
		expect(raw.json).toEqual([bicycle]);

		const selected = await run({
			parameters: params('get', {
				...get,
				output: 'selectedFields',
				fields: 'name,current_amount',
			}),
			reply: server,
		});
		expect(selected.json).toEqual([{ id: '5', name: 'Bicycle', current_amount: '150.00' }]);
	});

	it('lists all piggy banks, 50 by default, or every page', async () => {
		const { json, options } = await run({
			parameters: params('getAll'),
			reply: () => onePage(bicycle),
		});
		expect(options.url).toBe(`${API}/piggy-banks?limit=50&page=1`);
		expect(json).toEqual([simplifiedBicycle]);

		const all = await run({
			parameters: params('getAll', { returnAll: true }),
			reply: () => onePage(bicycle),
		});
		expect(all.options.url).toBe(`${API}/piggy-banks?limit=100&page=1`);
	});

	it('lists the piggy banks of an account or of an object group', async () => {
		const ofAccount = await run({
			parameters: params('getAll', {
				piggyBankFilterBy: 'account',
				accountId: picked('1'),
				// Left over from the other choice: the editor keeps it.
				objectGroupId: picked('4'),
				limit: 5,
			}),
			reply: () => onePage(bicycle),
		});
		expect(ofAccount.options.url).toBe(`${API}/accounts/1/piggy-banks?limit=5&page=1`);

		const ofGroup = await run({
			parameters: params('getAll', {
				piggyBankFilterBy: 'objectGroup',
				accountId: picked('1'),
				objectGroupId: picked('4', 'id'),
			}),
			reply: () => onePage(bicycle),
		});
		expect(ofGroup.options.url).toBe(`${API}/object-groups/4/piggy-banks?limit=50&page=1`);
	});

	it.each([
		[{ piggyBankFilterBy: 'account', accountId: picked('') }, "'Account' is required"],
		[{ piggyBankFilterBy: 'objectGroup', objectGroupId: picked('') }, "'Object Group' is required"],
		[
			{ piggyBankFilterBy: 'bill' },
			'\'Filter By\' must be one of none, account, objectGroup, but got "bill"',
		],
	])('refuses %j before anything is sent', async (given, message) => {
		expect(await refusal({ parameters: params('getAll', given) })).toBe(message);
	});
});

describe('Piggy Bank: Get Events', () => {
	const event = {
		type: 'piggy_bank_events',
		id: '12',
		attributes: {
			amount: '-25.00',
			currency_code: 'EUR',
			transaction_journal_id: '90',
			transaction_group_id: '45',
		},
	};

	it('lists the events of a piggy bank', async () => {
		const { json, options } = await run({
			parameters: params('getEvents', { piggyBankId: picked('5') }),
			reply: () => onePage(event),
		});
		expect(options.url).toBe(`${API}/piggy-banks/5/events?limit=50&page=1`);
		expect(json).toEqual([{ id: '12', ...event.attributes }]);
	});

	it('lists what one transaction did to piggy banks', async () => {
		const { options } = await run({
			parameters: params('getEvents', {
				eventsOf: 'transaction',
				transactionId: picked('45'),
				// Left over from the other choice.
				piggyBankId: picked('5'),
				returnAll: true,
			}),
			reply: () => onePage(event),
		});
		expect(options.url).toBe(`${API}/transactions/45/piggy-bank-events?limit=100&page=1`);
	});

	it.each([
		[{ piggyBankId: picked('') }, "'Piggy Bank' is required"],
		[{ eventsOf: 'transaction', transactionId: picked('') }, "'Transaction' is required"],
		[
			{ eventsOf: 'account' },
			'\'Events Of\' must be one of piggyBank, transaction, but got "account"',
		],
	])('refuses %j before anything is sent', async (given, message) => {
		expect(await refusal({ parameters: params('getEvents', given) })).toBe(message);
	});
});

describe('Piggy Bank: Update', () => {
	const update = (updateFields: IDataObject) =>
		params('update', { piggyBankId: picked('5'), updateFields });

	// 6.4.0 answers 422 to an update without accounts, and every version takes
	// off the accounts that are not listed.
	it('sends the accounts of the piggy bank back, without their amounts', async () => {
		const { json, calls, sent } = await run({
			parameters: update({ name: 'Road bicycle' }),
			reply: server,
		});
		expect(calls).toEqual(['GET /piggy-banks/5', 'PUT /piggy-banks/5']);
		expect(sent.body).toEqual({
			name: 'Road bicycle',
			// An account that comes without an amount keeps what is saved in it.
			accounts: [{ account_id: '1' }, { account_id: '2' }],
		});
		expect(json).toEqual([simplifiedBicycle]);
	});

	it('sends the accounts that were listed, and does not read first', async () => {
		const { calls, sent } = await run({
			parameters: update({ accounts: accountsOf(['2', '45.5'], ['3']) }),
			reply: server,
		});
		expect(calls).toEqual(['PUT /piggy-banks/5']);
		expect(sent.body).toEqual({
			accounts: [{ account_id: '2', current_amount: '45.5' }, { account_id: '3' }],
		});
	});

	it('sends every field under the key Firefly III takes', async () => {
		const everyField = {
			accounts: accountsOf(['1', '200']),
			name: 'Road bicycle',
			notes: 'Lighter',
			objectGroup: picked('Sport', 'name'),
			order: '3',
			startDate: '2026-02-01',
			targetAmount: '1800',
			targetDate: DateTime.fromISO('2027-12-31T23:30:00', { zone: 'Europe/Berlin' }),
		};
		expect(sorted(namesOf(parameters('update', 'updateFields')))).toEqual(
			sorted(Object.keys(everyField)),
		);
		const { calls, sent } = await run({
			timezone: 'Europe/Berlin',
			parameters: update(everyField),
			reply: server,
		});
		expect(calls).toEqual(['PUT /piggy-banks/5']);
		expect(sent.body).toEqual({
			accounts: [{ account_id: '1', current_amount: '200' }],
			name: 'Road bicycle',
			notes: 'Lighter',
			object_group_title: 'Sport',
			order: 3,
			start_date: '2026-02-01',
			target_amount: '1800',
			target_date: '2027-12-31',
		});
	});

	// A target date that comes alone is not compared with the start the piggy
	// bank has: one before it is stored. With the start, the server checks.
	it('sends the start date the piggy bank has along with a new target date', async () => {
		const { calls, sent } = await run({
			parameters: update({ targetDate: '2025-01-01', accounts: accountsOf(['1']) }),
			reply: server,
		});
		expect(calls).toEqual(['GET /piggy-banks/5', 'PUT /piggy-banks/5']);
		expect(sent.body).toEqual({
			start_date: '2026-01-01',
			target_date: '2025-01-01',
			accounts: [{ account_id: '1' }],
		});
	});

	// 6.4.0 answers HTTP 500 to a start date that comes without a target date,
	// and to a date that carries a time.
	it('sends the target date the piggy bank has along with a new start date', async () => {
		const { calls, sent } = await run({
			parameters: update({ startDate: '2026-02-01', accounts: accountsOf(['1']) }),
			reply: server,
		});
		expect(calls).toEqual(['GET /piggy-banks/5', 'PUT /piggy-banks/5']);
		expect(sent.body).toEqual({
			start_date: '2026-02-01',
			target_date: '2027-06-30',
			accounts: [{ account_id: '1' }],
		});
	});

	it('sends no target date along when the piggy bank has none', async () => {
		const { sent } = await run({
			parameters: update({ startDate: '' }),
			reply: ({ options }) =>
				options.method === 'GET'
					? {
							body: {
								data: { ...bicycle, attributes: { ...bicycle.attributes, target_date: null } },
							},
						}
					: { body: { data: bicycle } },
		});
		expect(sent.body).toEqual({
			start_date: null,
			target_date: null,
			accounts: [{ account_id: '1' }, { account_id: '2' }],
		});
	});

	it('leaves the target date alone when no start date is sent', async () => {
		const { sent } = await run({ parameters: update({ notes: 'x' }), reply: server });
		expect(sent.body).not.toHaveProperty('target_date');
	});

	// Checked on 6.4.0 and 6.7.17. `object_group_id: null` is answered with 422
	// by both; an empty title takes the piggy bank out of its group on 6.7.17.
	it('clears what was added and left empty', async () => {
		const { sent } = await run({
			parameters: update({
				notes: '',
				objectGroup: picked(''),
				startDate: '',
				targetAmount: '',
				targetDate: '',
			}),
			reply: server,
		});
		expect(sent.body).toEqual({
			notes: null,
			object_group_title: null,
			start_date: null,
			target_amount: null,
			target_date: null,
			accounts: [{ account_id: '1' }, { account_id: '2' }],
		});
	});

	it('sends no accounts when the piggy bank came back without any', async () => {
		const { sent } = await run({
			parameters: update({ name: 'Road bicycle' }),
			reply: () => ({ body: { data: { id: '5', attributes: { name: 'Bicycle' } } } }),
		});
		expect(sent.body).toEqual({ name: 'Road bicycle' });
	});

	it.each([
		[{}, "Add at least one field to 'Update Fields'"],
		// The server answers 422 to an empty name.
		[{ name: ' ' }, "'Name' cannot be empty"],
		// Newer versions would change nothing, older ones answer 422.
		[{ accounts: {} }, "'Accounts' cannot be empty"],
		[{ accounts: { account: [] } }, "'Accounts' cannot be empty"],
		[{ accounts: accountsOf(['1'], ['1']) }, "Account 1 is listed twice in 'Accounts'"],
		[{ accounts: accountsOf(['']) }, "'Account' is required in entry 1 of 'Accounts'"],
		[{ order: 'last' }, '\'Order\' must be a whole number, but got "last"'],
		[{ targetDate: 7 }, '\'Target Date\' must be a date, but got "7"'],
	])('refuses %j before anything is sent', async (updateFields, message) => {
		expect(await refusal({ parameters: update(updateFields) })).toBe(message);
	});
});

describe('Piggy Bank: Delete', () => {
	it('deletes the piggy bank and says so', async () => {
		const { json, options } = await run({
			parameters: params('delete', { piggyBankId: picked('5') }),
			reply: server,
		});
		expect(options).toMatchObject({ method: 'DELETE', url: `${API}/piggy-banks/5` });
		expect(json).toEqual([{ deleted: true }]);
	});
});

describe('Piggy Bank: every operation', () => {
	const piggyBank = { piggyBankId: picked('5') };
	const minimal: Array<[string, IDataObject]> = [
		['create', { name: 'Bicycle', accounts: accountsOf(['1']) }],
		['delete', piggyBank],
		['get', piggyBank],
		['getAll', {}],
		['getEvents', piggyBank],
		['update', { ...piggyBank, updateFields: { name: 'Renamed' } }],
	];
	const reply = (request: SentRequest): FakeReply =>
		request.options.method === 'GET' && !/\/(accounts|piggy-banks)\/\d+$/.test(request.options.url)
			? onePage()
			: server(request);

	// Create and Update read before they write: the trace ID is on both requests.
	it.each(minimal)('%s sends the trace ID when one is given', async (operation, given) => {
		const traceId = '123e4567-e89b-12d3-a456-426614174000';
		const traced = await run({
			parameters: params(operation, { ...given, options: { traceId } }),
			reply,
		});
		expect(traced.requests.length).toBeGreaterThan(0);
		for (const { options } of traced.requests) {
			expect(options.headers).toMatchObject({ 'X-Trace-Id': traceId });
		}

		const plain = await run({ parameters: params(operation, given), reply });
		for (const { options } of plain.requests) {
			expect(options.headers).not.toHaveProperty('X-Trace-Id');
		}
	});

	const withPiggyBank = minimal.filter(([, given]) => 'piggyBankId' in given);

	it.each(withPiggyBank)(
		'%s refuses an ID that is a path, and an empty one',
		async (operation, given) => {
			const path = await refusal({
				parameters: params(operation, { ...given, piggyBankId: picked('../bills/1', 'id') }),
			});
			expect(path).toBe('The ID in \'Piggy Bank\' must be a whole number, but got "../bills/1"');

			const empty = await refusal({
				parameters: params(operation, { ...given, piggyBankId: picked('') }),
			});
			expect(empty).toBe("'Piggy Bank' is required");
		},
	);
});
