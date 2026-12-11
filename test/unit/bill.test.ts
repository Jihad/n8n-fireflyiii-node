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
	resource: 'bill',
	operation,
	...rest,
});

const picked = (value: string, mode = 'list') => ({ __rl: true, mode, value });

const record = (id: string, attributes: IDataObject) => ({ type: 'bills', id, attributes });
const rent = record('3', {
	name: 'Rent',
	amount_min: '900',
	amount_max: '950',
	date: '2026-01-01T00:00:00+00:00',
	repeat_freq: 'monthly',
	end_date: null,
	active: true,
});
const simplifiedRent = {
	id: '3',
	name: 'Rent',
	amount_min: '900',
	amount_max: '950',
	date: '2026-01-01T00:00:00+00:00',
	repeat_freq: 'monthly',
	active: true,
};

const onePage = (...records: IDataObject[]) => ({
	body: { data: records, meta: { pagination: { current_page: 1, total_pages: 1 } } },
});

const properties = new Fireflyiii().description.properties;

/** The parameters of a Bill operation: its own, or those of one of its collections. */
function parameters(operation: string, collection?: string): INodeProperties[] {
	const own = properties.filter((property) => {
		const show = property.displayOptions?.show ?? {};
		return (show.resource ?? []).includes('bill') && (show.operation ?? []).includes(operation);
	});
	if (collection === undefined) return own;
	const found = own.find((property) => property.name === collection);
	expect(found?.type, `${operation}: ${collection}`).toBe('collection');
	return (found?.options ?? []) as INodeProperties[];
}

const namesOf = (list: INodeProperties[]) => list.map((property) => property.name);
const sorted = (list: string[]) => [...list].sort((a, b) => a.localeCompare(b));

const required = {
	name: 'Rent',
	amountMin: '900',
	amountMax: 950,
	date: '2026-01-01T00:00:00',
	repeatFreq: 'monthly',
};

describe('Bill: what the form offers', () => {
	it('registers the five operations', () => {
		const operation = properties.find(
			(property) =>
				property.name === 'operation' &&
				(property.displayOptions?.show?.resource ?? []).includes('bill'),
		);
		const options = (operation?.options ?? []) as INodePropertyOptions[];
		expect(options.map((option) => [option.name, option.value, option.action])).toEqual([
			['Create', 'create', 'Create bill'],
			['Delete', 'delete', 'Delete bill'],
			['Get', 'get', 'Get bill'],
			['Get Many', 'getAll', 'Get many bills'],
			['Update', 'update', 'Update bill'],
		]);
	});

	it('says that Firefly III calls a bill a subscription', () => {
		const resource = properties.find((property) => property.name === 'resource');
		const bill = ((resource?.options ?? []) as INodePropertyOptions[]).find(
			(option) => option.value === 'bill',
		);
		expect(bill?.description).toContain('subscription');
	});

	it('asks for the five fields a bill cannot do without', () => {
		const own = parameters('create').filter((property) => property.required === true);
		expect(namesOf(own)).toEqual(['name', 'amountMin', 'amountMax', 'date', 'repeatFreq']);
	});

	// Checked on 6.4.0 and 6.7.17. The specification leaves out `half-year`.
	it('offers the frequencies the server takes, on create and on update', () => {
		const accepted = ['half-year', 'monthly', 'quarterly', 'weekly', 'yearly'];
		const valuesOf = (list: INodeProperties[]) =>
			(
				(list.find((property) => property.name === 'repeatFreq')?.options ??
					[]) as INodePropertyOptions[]
			).map((option) => String(option.value));
		expect(valuesOf(parameters('create'))).toEqual(accepted);
		expect(valuesOf(parameters('update', 'updateFields'))).toEqual(accepted);
	});

	it('offers Order on update only, where the server takes it', () => {
		expect(namesOf(parameters('create', 'additionalFields'))).not.toContain('order');
		expect(namesOf(parameters('update', 'updateFields'))).toContain('order');
	});

	it('lists the members of every collection in alphabetical order', () => {
		for (const operation of ['create', 'delete', 'get', 'getAll', 'update']) {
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
		for (const operation of ['get', 'getAll']) {
			expect(namesOf(parameters(operation)), operation).toContain('output');
		}
		for (const operation of ['create', 'update', 'delete']) {
			expect(namesOf(parameters(operation)), operation).not.toContain('output');
		}
	});
});

describe('Bill: Create', () => {
	it('creates a bill from its required fields, active, and returns it simplified', async () => {
		const { json, options } = await run({
			timezone: 'Europe/Berlin',
			parameters: params('create', required),
			reply: () => ({ body: { data: rent } }),
		});
		expect(options).toMatchObject({ method: 'POST', url: `${API}/bills` });
		expect(options.body).toEqual({
			name: 'Rent',
			amount_min: '900',
			amount_max: '950',
			date: '2026-01-01',
			repeat_freq: 'monthly',
			// Firefly III would create the bill inactive without this.
			active: true,
		});
		expect(json).toEqual([simplifiedRent]);
	});

	it('creates an inactive bill when Active is turned off', async () => {
		const { options } = await run({
			parameters: params('create', { ...required, additionalFields: { active: false } }),
		});
		expect(options.body).toMatchObject({ active: false });
	});

	it('sends every additional field under the key Firefly III takes', async () => {
		const everyField = {
			active: true,
			currency: picked('EUR', 'code'),
			endDate: DateTime.fromISO('2027-01-01T00:30:00', { zone: 'Europe/Berlin' }),
			extensionDate: '2026-12-01',
			notes: 'Paid by standing order',
			objectGroup: picked('4', 'id'),
			skip: 1,
		};
		expect(sorted(namesOf(parameters('create', 'additionalFields')))).toEqual(
			sorted(Object.keys(everyField)),
		);
		const { options } = await run({
			timezone: 'Europe/Berlin',
			parameters: params('create', { ...required, additionalFields: everyField }),
		});
		expect(options.body).toEqual({
			name: 'Rent',
			amount_min: '900',
			amount_max: '950',
			date: '2026-01-01',
			repeat_freq: 'monthly',
			active: true,
			currency_code: 'EUR',
			end_date: '2027-01-01',
			extension_date: '2026-12-01',
			notes: 'Paid by standing order',
			object_group_id: '4',
			skip: 1,
		});
	});

	it('names an object group that Firefly III creates when it does not exist', async () => {
		const { options } = await run({
			parameters: params('create', {
				...required,
				additionalFields: { objectGroup: picked('Housing', 'name') },
			}),
		});
		expect(options.body).toMatchObject({ object_group_title: 'Housing' });
		expect(options.body).not.toHaveProperty('object_group_id');
	});

	it('leaves out an additional field that was added and left empty', async () => {
		const { options } = await run({
			parameters: params('create', {
				...required,
				additionalFields: {
					notes: ' ',
					endDate: '',
					currency: picked(''),
					objectGroup: picked(''),
				},
			}),
		});
		expect(Object.keys(options.body as IDataObject).sort()).toEqual([
			'active',
			'amount_max',
			'amount_min',
			'date',
			'name',
			'repeat_freq',
		]);
	});

	it.each([
		[{ name: ' ' }, "'Name' is required"],
		[{ amountMin: '' }, "'Minimum Amount' is required"],
		[{ amountMax: '' }, "'Maximum Amount' is required"],
		[{ date: '' }, "'Date' is required"],
		[{ repeatFreq: '' }, "'Repeats' is required"],
		[
			{ repeatFreq: 'daily' },
			'\'Repeats\' must be one of half-year, monthly, quarterly, weekly, yearly, but got "daily"',
		],
		[{ amountMin: 'cheap' }, '\'Minimum Amount\' must be a number such as 12.50, but got "cheap"'],
		[{ additionalFields: { skip: 1.5 } }, '\'Skip\' must be a whole number, but got "1.5"'],
	])('refuses %j before anything is sent', async (given, message) => {
		expect(await refusal({ parameters: params('create', { ...required, ...given }) })).toBe(
			message,
		);
	});
});

describe('Bill: Get and Get Many', () => {
	it('gets one bill, simplified by default', async () => {
		const { json, options } = await run({
			parameters: params('get', { billId: picked('3') }),
			reply: () => ({ body: { data: rent } }),
		});
		expect(options).toMatchObject({ method: 'GET', url: `${API}/bills/3` });
		expect(json).toEqual([simplifiedRent]);
	});

	it('asks for the payment dates of a range', async () => {
		const { options } = await run({
			timezone: 'Europe/Berlin',
			parameters: params('get', {
				billId: picked('3'),
				// 23:30 UTC on 31 December is already 1 January in Berlin.
				options: { startDate: '2026-12-31T23:30:00.000Z', endDate: '2027-03-31' },
			}),
			reply: () => ({ body: { data: rent } }),
		});
		expect(options.url).toBe(`${API}/bills/3?start=2027-01-01&end=2027-03-31`);
	});

	// Newer versions answer 422 to a range that starts and ends on one day.
	it('ends a range of one day at its last second', async () => {
		const { options } = await run({
			parameters: params('get', {
				billId: picked('3'),
				options: { startDate: '2026-02-15', endDate: '2026-02-15T08:00:00' },
			}),
			reply: () => ({ body: { data: rent } }),
		});
		expect(new URL(options.url).searchParams.get('end')).toBe('2026-02-15 23:59:59');
	});

	// 6.4.0 ignores half a range and newer versions answer 422 to it.
	it.each([['get'], ['getAll']])(
		'%s wants both ends of the range or neither',
		async (operation) => {
			for (const options of [{ startDate: '2026-01-01' }, { endDate: '2026-03-31' }]) {
				const message = await refusal({
					parameters: params(operation, { billId: picked('3'), options }),
				});
				expect(message).toBe("'Start Date' and 'End Date' must be set together");
			}
		},
	);

	// 6.4.0 answers 200 to it and reports no payment dates.
	it('refuses a date in the range that is not one', async () => {
		const message = await refusal({
			parameters: params('get', {
				billId: picked('3'),
				options: { startDate: 'last month', endDate: '2026-03-31' },
			}),
		});
		expect(message).toBe('\'Start Date\' must be a date, but got "last month"');
	});

	it.each([['get'], ['getAll']])(
		'%s refuses a range that ends before it starts',
		async (operation) => {
			const message = await refusal({
				parameters: params(operation, {
					billId: picked('3'),
					options: { startDate: '2026-03-01', endDate: '2026-01-01' },
				}),
			});
			expect(message).toBe("'Start Date' must not be after 'End Date'");
		},
	);

	it('lists all bills, 50 by default, or every page', async () => {
		const { json, options } = await run({
			parameters: params('getAll'),
			reply: () => onePage(rent),
		});
		expect(options.url).toBe(`${API}/bills?limit=50&page=1`);
		expect(json).toEqual([simplifiedRent]);

		const all = await run({
			parameters: params('getAll', {
				returnAll: true,
				options: { startDate: '2026-01-01', endDate: '2026-12-31' },
			}),
			reply: () => onePage(rent),
		});
		expect(all.options.url).toBe(`${API}/bills?start=2026-01-01&end=2026-12-31&limit=100&page=1`);
	});

	it('returns the fields that were selected, or the record as Firefly III sent it', async () => {
		const selected = await run({
			parameters: params('getAll', { output: 'selectedFields', fields: 'name,amount_max' }),
			reply: () => onePage(rent),
		});
		// The ID is always there.
		expect(selected.json).toEqual([{ id: '3', name: 'Rent', amount_max: '950' }]);

		const raw = await run({
			parameters: params('get', { billId: picked('3'), output: 'raw' }),
			reply: () => ({ body: { data: rent } }),
		});
		expect(raw.json).toEqual([rent]);
	});

	it('lists the bills of an object group', async () => {
		const { options } = await run({
			parameters: params('getAll', {
				billFilterBy: 'objectGroup',
				objectGroupId: picked('4'),
				limit: 5,
				output: 'selectedFields',
				fields: 'name',
			}),
			reply: () => onePage(rent),
		});
		expect(options.url).toBe(`${API}/object-groups/4/bills?limit=5&page=1`);

		const message = await refusal({
			parameters: params('getAll', { billFilterBy: 'objectGroup', objectGroupId: picked('') }),
		});
		expect(message).toBe("'Object Group' is required");
	});

	it('refuses a Filter By it does not know', async () => {
		const message = await refusal({ parameters: params('getAll', { billFilterBy: 'account' }) });
		expect(message).toBe('\'Filter By\' must be one of none, objectGroup, but got "account"');
	});
});

describe('Bill: Update', () => {
	const update = (updateFields: IDataObject) =>
		params('update', { billId: picked('3'), updateFields });

	it('sends only the fields that were added', async () => {
		const { json, options } = await run({
			parameters: update({ amountMax: 980 }),
			reply: () => ({ body: { data: rent } }),
		});
		expect(options).toMatchObject({ method: 'PUT', url: `${API}/bills/3` });
		expect(options.body).toEqual({ amount_max: '980' });
		expect(json).toEqual([simplifiedRent]);
	});

	it('sends every field under the key Firefly III takes', async () => {
		const everyField = {
			name: 'Rent, new flat',
			amountMin: '1000',
			amountMax: '1100',
			date: '2026-06-01',
			repeatFreq: 'half-year',
			active: false,
			currency: picked('USD', 'code'),
			endDate: '2028-06-01',
			extensionDate: '2028-03-01',
			notes: 'Moved',
			objectGroup: picked('Housing', 'name'),
			order: 2,
			skip: 0,
		};
		expect(sorted(namesOf(parameters('update', 'updateFields')))).toEqual(
			sorted(Object.keys(everyField)),
		);
		const { options } = await run({ parameters: update(everyField) });
		expect(options.body).toEqual({
			name: 'Rent, new flat',
			amount_min: '1000',
			amount_max: '1100',
			date: '2026-06-01',
			repeat_freq: 'half-year',
			active: false,
			currency_code: 'USD',
			end_date: '2028-06-01',
			extension_date: '2028-03-01',
			notes: 'Moved',
			object_group_title: 'Housing',
			order: 2,
			skip: 0,
		});
	});

	// Checked on 6.4.0 and 6.7.17: null takes a bill out of its group, and
	// removes the notes on newer versions.
	it('clears the notes and the object group when they are left empty', async () => {
		const { options } = await run({ parameters: update({ notes: '', objectGroup: picked('') }) });
		expect(options.body).toEqual({ notes: null, object_group_id: null });
	});

	// The server answers 422 to null for these, or keeps the old value without saying so.
	it.each([
		[{ name: '' }, "'Name' cannot be empty"],
		[{ amountMin: '' }, "'Minimum Amount' cannot be empty"],
		[{ amountMax: '' }, "'Maximum Amount' cannot be empty"],
		[{ date: '' }, "'Date' cannot be empty"],
		[{ endDate: '' }, "'End Date' cannot be empty"],
		[{ extensionDate: '' }, "'Extension Date' cannot be empty"],
		[{ currency: picked('') }, "'Currency' cannot be empty"],
	])('refuses to empty %j', async (updateFields, message) => {
		expect(await refusal({ parameters: update(updateFields) })).toBe(message);
	});

	it.each([
		[{}, "Add at least one field to 'Update Fields'"],
		[{ repeatFreq: 'daily' }, expect.stringContaining("'Repeats' must be one of")],
	])('refuses %j before anything is sent', async (updateFields, message) => {
		expect(await refusal({ parameters: update(updateFields) })).toEqual(message);
	});
});

describe('Bill: Delete', () => {
	it('deletes the bill and says so', async () => {
		const { json, options } = await run({
			parameters: params('delete', { billId: picked('3') }),
			reply: () => ({ statusCode: 204, headers: {}, body: '' }),
		});
		expect(options).toMatchObject({ method: 'DELETE', url: `${API}/bills/3` });
		expect(json).toEqual([{ deleted: true }]);
	});
});

describe('Bill: every operation', () => {
	const bill = { billId: picked('3') };
	const minimal: Array<[string, IDataObject]> = [
		['create', required],
		['delete', bill],
		['get', bill],
		['getAll', {}],
		['update', { ...bill, updateFields: { name: 'Renamed' } }],
	];

	it.each(minimal)('%s sends the trace ID when one is given', async (operation, given) => {
		const traceId = '123e4567-e89b-12d3-a456-426614174000';
		const traced = await run({ parameters: params(operation, { ...given, options: { traceId } }) });
		expect(traced.options.headers).toMatchObject({ 'X-Trace-Id': traceId });

		const plain = await run({ parameters: params(operation, given) });
		expect(plain.options.headers).not.toHaveProperty('X-Trace-Id');
	});

	it.each(minimal)('%s refuses a trace ID that is not a UUID', async (operation, given) => {
		const message = await refusal({
			parameters: params(operation, { ...given, options: { traceId: 'abc' } }),
		});
		expect(message).toBe('\'Trace ID\' must be a UUID, but got "abc"');
	});

	const withBill = minimal.filter(([, given]) => 'billId' in given);

	it.each(withBill)(
		'%s refuses an ID that is a path, and an empty one',
		async (operation, given) => {
			const path = await refusal({
				parameters: params(operation, { ...given, billId: picked('../budgets/1', 'id') }),
			});
			expect(path).toBe('The ID in \'Bill\' must be a whole number, but got "../budgets/1"');

			const empty = await refusal({
				parameters: params(operation, { ...given, billId: picked('') }),
			});
			expect(empty).toBe("'Bill' is required");
		},
	);
});
