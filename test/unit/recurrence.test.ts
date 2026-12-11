import type { IDataObject, INodeProperties, INodePropertyOptions } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';

import { router } from '../../nodes/FireFlyIII/actions/router';
import { Fireflyiii } from '../../nodes/FireFlyIII/Fireflyiii.node';
import { failure } from '../support/expect-error';
import { fakeExecute } from '../support/fake-context';
import type { FakeSetup, SentRequest } from '../support/fake-context';
import { DateTime } from '../support/luxon.mjs';

const API = 'https://firefly.test/api/v1';

async function run(setup: FakeSetup) {
	const { context, requests } = fakeExecute(setup);
	const [output] = await router.call(context);
	return { json: output.map((item) => item.json), requests };
}

/** The message of an operation that must fail before anything is sent. */
async function refusal(setup: FakeSetup): Promise<string> {
	const { context, requests } = fakeExecute(setup);
	const error = await failure(router.call(context));
	expect(requests).toHaveLength(0);
	return error.message;
}

/** The message of an operation that fails after it has read the recurrence. */
async function refusalAfterRead(setup: FakeSetup): Promise<string> {
	const { context, requests } = fakeExecute(setup);
	const error = await failure(router.call(context));
	expect(requests.map((request) => request.options.method)).toEqual(['GET']);
	return error.message;
}

const params = (operation: string, rest: IDataObject = {}): IDataObject => ({
	resource: 'recurrence',
	operation,
	...rest,
});

const picked = (value: string, mode = 'list') => ({ __rl: true, mode, value });
const bodyOf = (request: SentRequest) => request.options.body as IDataObject;

const properties = new Fireflyiii().description.properties;

/** The parameters of a Recurrence operation. */
function parameters(operation: string): INodeProperties[] {
	return properties.filter((property) => {
		const show = property.displayOptions?.show ?? {};
		return (
			(show.resource ?? []).includes('recurrence') && (show.operation ?? []).includes(operation)
		);
	});
}
const namesOf = (list: INodeProperties[]) => list.map((property) => property.name);

const transaction = (rest: IDataObject = {}): IDataObject => ({
	amount: '10',
	description: 'Rent',
	source: picked('1'),
	destination: picked('3'),
	...rest,
});
const monthly = { repetitionType: 'monthly', dayOfMonth: 1, skip: 0, weekend: 1 };

const createParams = (rest: IDataObject = {}) =>
	params('create', {
		recurrenceType: 'withdrawal',
		title: 'Rent',
		firstDate: '2026-12-20',
		repetitions: { repetition: [monthly] },
		transactions: { transaction: [transaction()] },
		...rest,
	});

const created = () => ({
	body: { data: { type: 'recurrences', id: '5', attributes: { title: 'Rent' } } },
});

describe('Recurrence description', () => {
	it('offers the standard five and Trigger', () => {
		const operation = properties.find(
			(property) =>
				property.name === 'operation' &&
				(property.displayOptions?.show?.resource ?? []).includes('recurrence'),
		);
		const values = ((operation?.options ?? []) as INodePropertyOptions[]).map(
			(option) => option.value,
		);
		expect(values).toEqual(['create', 'delete', 'get', 'getAll', 'trigger', 'update']);
	});

	it('shows Create its type, title, first date, repetitions and transactions', () => {
		expect(namesOf(parameters('create'))).toEqual([
			'recurrenceType',
			'title',
			'firstDate',
			'repetitions',
			'transactions',
			'additionalFields',
			'options',
		]);
		const type = parameters('create')[0];
		expect(((type.options ?? []) as INodePropertyOptions[]).map((option) => option.value)).toEqual([
			'deposit',
			'transfer',
			'withdrawal',
		]);
	});

	it('takes accounts and other records by ID only, as Firefly III ignores names here', () => {
		const list = parameters('create').find((property) => property.name === 'transactions');
		const entry = (list?.options as Array<{ values: INodeProperties[] }>)[0].values;
		const pickers = [
			...entry.filter((property) => property.type === 'resourceLocator'),
			...(
				(entry.find((property) => property.name === 'additionalFields')?.options ??
					[]) as INodeProperties[]
			).filter((property) => property.type === 'resourceLocator'),
		];
		expect(pickers.length).toBe(8);
		for (const picker of pickers) {
			expect(namesOf(picker.modes as INodeProperties[]), picker.name).not.toContain('name');
		}
	});

	it('offers no type on Update, because Firefly III ignores a new one', () => {
		const fields = parameters('update').find((property) => property.name === 'updateFields');
		expect(namesOf(fields?.options as INodeProperties[])).toEqual([
			'active',
			'applyRules',
			'description',
			'firstDate',
			'notes',
			'nrOfRepetitions',
			'repeatUntil',
			'title',
		]);
	});
});

describe('Recurrence → Create', () => {
	it('creates a recurrence that repeats without end', async () => {
		const { json, requests } = await run({ parameters: createParams(), reply: created });
		expect(requests[0].options).toMatchObject({ method: 'POST', url: `${API}/recurrences` });
		expect(bodyOf(requests[0])).toEqual({
			type: 'withdrawal',
			title: 'Rent',
			first_date: '2026-12-20',
			// Firefly III answers 422 when neither end is given.
			repeat_until: null,
			repetitions: [{ type: 'monthly', moment: '1', skip: 0, weekend: 1 }],
			transactions: [{ amount: '10', description: 'Rent', source_id: '1', destination_id: '3' }],
		});
		expect(json).toEqual([{ id: '5', title: 'Rent' }]);
	});

	it('sends no repeat_until next to a number of repetitions, which Firefly III would refuse', async () => {
		const { requests } = await run({
			parameters: createParams({ additionalFields: { nrOfRepetitions: 4 } }),
			reply: created,
		});
		expect(bodyOf(requests[0])).not.toHaveProperty('repeat_until');
		expect(bodyOf(requests[0]).nr_of_repetitions).toBe(4);

		const until = await run({
			parameters: createParams({ additionalFields: { repeatUntil: '2027-12-31' } }),
			reply: created,
		});
		expect(bodyOf(until.requests[0]).repeat_until).toBe('2027-12-31');
		expect(bodyOf(until.requests[0])).not.toHaveProperty('nr_of_repetitions');
	});

	it('refuses both ends at once', async () => {
		const message = await refusal({
			parameters: createParams({
				additionalFields: { nrOfRepetitions: 4, repeatUntil: '2027-12-31' },
			}),
		});
		expect(message).toBe("Set either 'Repeat Until' or 'Number of Repetitions', not both");
	});

	it('takes dates from expressions, as Luxon DateTime values', async () => {
		const now = DateTime.fromISO('2026-12-20T23:30:00', { zone: 'Europe/Berlin' });
		const { requests } = await run({
			parameters: createParams({
				firstDate: now,
				additionalFields: { repeatUntil: now.plus({ years: 1 }) },
				repetitions: { repetition: [{ repetitionType: 'yearly', dayOfYear: now }] },
			}),
			timezone: 'Europe/Berlin',
			reply: created,
		});
		expect(bodyOf(requests[0])).toMatchObject({
			first_date: '2026-12-20',
			repeat_until: '2027-12-20',
			repetitions: [{ type: 'yearly', moment: '2026-12-20', skip: 0, weekend: 1 }],
		});
	});

	it.each([
		[{ repetitionType: 'daily' }, ''],
		[{ repetitionType: 'weekly', weekday: '3' }, '3'],
		// An expression may give the weekday as a number.
		[{ repetitionType: 'weekly', weekday: 7 }, '7'],
		[{ repetitionType: 'ndom', weekOfMonth: '2', weekday: '3' }, '2,3'],
		[{ repetitionType: 'monthly', dayOfMonth: 31 }, '31'],
		[{ repetitionType: 'monthly', dayOfMonth: '15' }, '15'],
		[{ repetitionType: 'yearly', dayOfYear: '2026-03-15' }, '2026-03-15'],
	])('builds the moment of %j as "%s"', async (repetition, moment) => {
		const { requests } = await run({
			parameters: createParams({
				repetitions: { repetition: [{ ...repetition, skip: 2, weekend: 4 }] },
			}),
			reply: created,
		});
		expect(bodyOf(requests[0]).repetitions).toEqual([
			{ type: repetition.repetitionType, moment, skip: 2, weekend: 4 },
		]);
	});

	it.each([
		[
			{ repetitionType: 'monthly', dayOfMonth: 32 },
			'\'Day of Month\' must be a whole number from 1 to 31, but got "32"',
		],
		[{ repetitionType: 'monthly', dayOfMonth: '' }, "'Day of Month' is required"],
		[
			{ repetitionType: 'weekly', weekday: '8' },
			'\'Weekday\' must be one of 1, 2, 3, 4, 5, 6, 7, but got "8"',
		],
		[{ repetitionType: 'yearly', dayOfYear: '' }, "'Day of Year' is required"],
		[
			{ repetitionType: 'quarterly' },
			'\'Repeats\' must be one of daily, monthly, ndom, weekly, yearly, but got "quarterly"',
		],
		[{ ...monthly, skip: 32 }, '\'Skip\' must be a whole number from 0 to 31, but got "32"'],
		[
			{ ...monthly, weekend: 5 },
			'\'On a Weekend\' must be a whole number from 1 to 4, but got "5"',
		],
	])('refuses the repetition %j', async (repetition, expected) => {
		expect(
			await refusal({ parameters: createParams({ repetitions: { repetition: [repetition] } }) }),
		).toBe(expected);
	});

	it('sends several repetitions and transactions, with their optional fields', async () => {
		const { requests } = await run({
			parameters: createParams({
				repetitions: { repetition: [monthly, { repetitionType: 'weekly', weekday: '5' }] },
				transactions: {
					transaction: [
						transaction({
							additionalFields: {
								bill: picked('2'),
								budget: picked('4', 'id'),
								category: picked('6'),
								currency: picked('USD', 'code'),
								foreignAmount: 12.5,
								foreignCurrency: picked('GBP', 'code'),
								piggyBank: picked('8'),
								tags: 'home, rent',
							},
						}),
						transaction({ description: 'Service charge', amount: 5 }),
					],
				},
			}),
			reply: created,
		});
		const body = bodyOf(requests[0]);
		expect(body.repetitions).toEqual([
			{ type: 'monthly', moment: '1', skip: 0, weekend: 1 },
			{ type: 'weekly', moment: '5', skip: 0, weekend: 1 },
		]);
		expect(body.transactions).toEqual([
			{
				amount: '10',
				description: 'Rent',
				source_id: '1',
				destination_id: '3',
				bill_id: '2',
				budget_id: '4',
				category_id: '6',
				currency_code: 'USD',
				foreign_amount: '12.5',
				foreign_currency_code: 'GBP',
				piggy_bank_id: '8',
				tags: ['home', 'rent'],
			},
			{ amount: '5', description: 'Service charge', source_id: '1', destination_id: '3' },
		]);
	});

	it('refuses a recurrence without a repetition, a transaction or a required field', async () => {
		expect(await refusal({ parameters: createParams({ repetitions: {} }) })).toBe(
			'Add at least one repetition',
		);
		expect(await refusal({ parameters: createParams({ transactions: {} }) })).toBe(
			'Add at least one transaction',
		);
		expect(await refusal({ parameters: createParams({ title: ' ' }) })).toBe("'Title' is required");
		expect(await refusal({ parameters: createParams({ firstDate: '' }) })).toBe(
			"'First Date' is required",
		);
		// Without a destination 6.4.0 answers 500.
		const noDestination = {
			transaction: [transaction(), transaction({ destination: picked('') })],
		};
		expect(await refusal({ parameters: createParams({ transactions: noDestination }) })).toBe(
			"'Destination Account' is required in transaction 2",
		);
	});

	it('refuses an account given by anything but its ID', async () => {
		const byName = { transaction: [transaction({ source: picked('Checking', 'id') })] };
		expect(await refusal({ parameters: createParams({ transactions: byName }) })).toBe(
			'The ID in \'Source Account\' must be a whole number, but got "Checking"',
		);
	});
});

describe('Recurrence → Get, Get Many, Delete', () => {
	const recurrence = {
		type: 'recurrences',
		id: '5',
		attributes: { title: 'Rent', notes: null, repetitions: [], transactions: [] },
	};

	it('gets one recurrence, simplified', async () => {
		const { json, requests } = await run({
			parameters: params('get', { recurrenceId: picked('5') }),
			reply: () => ({ body: { data: recurrence } }),
		});
		expect(requests[0].options).toMatchObject({ method: 'GET', url: `${API}/recurrences/5` });
		expect(json).toEqual([{ id: '5', title: 'Rent', repetitions: [], transactions: [] }]);
	});

	it('lists recurrences up to the limit, without filters', async () => {
		const { json, requests } = await run({
			parameters: params('getAll', { returnAll: false, limit: 1, output: 'raw' }),
			reply: () => ({
				body: {
					data: [recurrence, recurrence],
					meta: { pagination: { current_page: 1, total_pages: 1 } },
				},
			}),
		});
		expect(requests[0].options.url).toBe(`${API}/recurrences?limit=1&page=1`);
		expect(json).toEqual([recurrence]);
	});

	it('deletes a recurrence', async () => {
		const { json, requests } = await run({
			parameters: params('delete', { recurrenceId: picked('5', 'id') }),
			reply: () => ({ statusCode: 204, body: '' }),
		});
		expect(requests[0].options).toMatchObject({ method: 'DELETE', url: `${API}/recurrences/5` });
		expect(json).toEqual([{ deleted: true }]);
	});
});

describe('Recurrence → Trigger', () => {
	const createdTransaction = {
		type: 'transactions',
		id: '40',
		attributes: {
			group_title: null,
			transactions: [{ transaction_journal_id: '41', amount: '10.00', description: 'Rent' }],
		},
	};
	const trigger = (rest: IDataObject = {}) =>
		params('trigger', { recurrenceId: picked('5'), date: '2026-12-21', ...rest });

	it('creates the transaction of one day and returns it like a transaction', async () => {
		const { json, requests } = await run({
			parameters: trigger(),
			reply: () => ({ body: { data: [createdTransaction] } }),
		});
		expect(requests[0].options).toMatchObject({
			method: 'POST',
			url: `${API}/recurrences/5/trigger?date=2026-12-21`,
		});
		expect(json).toEqual([
			{
				id: '40',
				transactions: [{ transaction_journal_id: '41', amount: '10.00', description: 'Rent' }],
			},
		]);

		const split = await run({
			parameters: trigger({ options: { splitOut: true } }),
			reply: () => ({ body: { data: [createdTransaction] } }),
		});
		expect(split.json).toEqual([
			{ transaction_id: '40', transaction_journal_id: '41', amount: '10.00', description: 'Rent' },
		]);
	});

	it('returns nothing when the recurrence is not due that day or already created it', async () => {
		const { json } = await run({ parameters: trigger(), reply: () => ({ body: { data: [] } }) });
		expect(json).toEqual([]);
	});

	it('takes the date from an expression, and refuses to go without one', async () => {
		const { requests } = await run({
			parameters: trigger({
				date: DateTime.fromISO('2026-12-21T00:30:00', { zone: 'Asia/Tokyo' }),
			}),
			timezone: 'Asia/Tokyo',
			reply: () => ({ body: { data: [] } }),
		});
		expect(requests[0].options.url).toBe(`${API}/recurrences/5/trigger?date=2026-12-21`);
		expect(await refusal({ parameters: trigger({ date: '' }) })).toBe("'Date' is required");
		expect(await refusal({ parameters: trigger({ date: 'tomorrow' }) })).toBe(
			'\'Date\' must be a date, but got "tomorrow"',
		);
	});
});

describe('Recurrence → Update', () => {
	const current = (
		transactions: IDataObject[] = [
			{
				id: '7',
				amount: '10',
				description: 'Rent',
				foreign_amount: '',
				foreign_currency_code: null,
			},
			{
				id: '8',
				amount: '5',
				description: 'Fee',
				foreign_amount: '2',
				foreign_currency_code: 'USD',
			},
		],
		repetitions: IDataObject[] = [{ id: '3', type: 'monthly', moment: '1', skip: 0, weekend: 1 }],
	) => ({
		body: {
			data: {
				type: 'recurrences',
				id: '5',
				attributes: { title: 'Rent', repetitions, transactions },
			},
		},
	});
	const update = (rest: IDataObject = {}) =>
		params('update', { recurrenceId: picked('5'), ...rest });
	const change = (transactionId: string, fields: IDataObject, rest: IDataObject = {}) => ({
		transactionId,
		remove: false,
		fields,
		...rest,
	});

	async function sent(parameters: IDataObject, reply = current()) {
		const { requests, json } = await run({ parameters, reply: () => reply });
		expect(requests.map((request) => request.options.method)).toEqual(['GET', 'PUT']);
		expect(requests[0].options.url).toBe(`${API}/recurrences/5`);
		expect(requests[1].options.url).toBe(`${API}/recurrences/5`);
		return { body: bodyOf(requests[1]), json };
	}

	it('sends every transaction back by its ID, so a title alone removes nothing', async () => {
		const { body, json } = await sent(update({ updateFields: { title: 'Rent 2027' } }));
		// Without transactions Firefly III answers 422; one left out would be deleted.
		expect(body).toEqual({ title: 'Rent 2027', transactions: [{ id: '7' }, { id: '8' }] });
		expect(json[0]).toMatchObject({ id: '5', title: 'Rent' });
	});

	it('changes one field of one transaction', async () => {
		const { body } = await sent(
			update({ updateTransactions: { transaction: [change('8', { amount: '6' })] } }),
		);
		expect(body.transactions).toEqual([{ id: '7' }, { id: '8', amount: '6' }]);

		const source = await sent(
			update({ updateTransactions: { transaction: [change('7', { source: picked('2') })] } }),
		);
		expect(source.body.transactions).toEqual([{ id: '7', source_id: '2' }, { id: '8' }]);
	});

	it('adds, removes and clears', async () => {
		const { body } = await sent(
			update({
				updateFields: { notes: '', repeatUntil: '' },
				updateTransactions: {
					transaction: [
						change('7', {}, { remove: true }),
						change('8', { budget: picked(''), tags: '', foreignAmount: '' }),
						change('', {
							amount: '1',
							description: 'New',
							source: picked('1'),
							destination: picked('3'),
						}),
					],
				},
			}),
		);
		expect(body).toEqual({
			notes: null,
			// Null makes the recurrence repeat without end: it removes both ends.
			repeat_until: null,
			transactions: [
				{ id: '8', budget_id: null, tags: [], foreign_amount: null },
				{ amount: '1', description: 'New', source_id: '1', destination_id: '3' },
			],
		});
	});

	it('sends the foreign currency again with a new foreign amount, and the other way round', async () => {
		const { body } = await sent(
			update({ updateTransactions: { transaction: [change('8', { foreignAmount: '3' })] } }),
		);
		expect(body.transactions).toEqual([
			{ id: '7' },
			{ id: '8', foreign_amount: '3', foreign_currency_code: 'USD' },
		]);
		const code = await sent(
			update({
				updateTransactions: {
					transaction: [change('8', { foreignCurrency: picked('GBP', 'code') })],
				},
			}),
		);
		expect(code.body.transactions).toEqual([
			{ id: '7' },
			{ id: '8', foreign_currency_code: 'GBP', foreign_amount: '2' },
		]);
	});

	it('refuses what Firefly III cannot clear or would get wrong, before anything is sent', async () => {
		expect(await refusal({ parameters: update({ updateFields: { title: '' } }) })).toBe(
			"'Title' cannot be empty",
		);
		expect(await refusal({ parameters: update({ updateFields: { description: '' } }) })).toBe(
			"'Description' cannot be empty",
		);
		const amount = { transaction: [change('7', { amount: '' })] };
		expect(await refusal({ parameters: update({ updateTransactions: amount }) })).toBe(
			"'Amount' cannot be empty",
		);
		expect(await refusal({ parameters: update() })).toBe('There is nothing to update');
		expect(
			await refusal({
				parameters: update({ updateFields: { repeatUntil: '2027-01-01', nrOfRepetitions: 2 } }),
			}),
		).toBe("Set either 'Repeat Until' or 'Number of Repetitions', not both");
		const incomplete = { transaction: [change('', { amount: '1', description: 'New' })] };
		expect(await refusal({ parameters: update({ updateTransactions: incomplete }) })).toBe(
			"'Source Account' is required, which is a new transaction because it has no 'Transaction ID'",
		);
		const removeNew = { transaction: [change('', {}, { remove: true })] };
		expect(await refusal({ parameters: update({ updateTransactions: removeNew }) })).toBe(
			"'Transaction ID' is required to remove a transaction",
		);
	});

	// Firefly III keeps the currency of a foreign amount that was removed. It is
	// not the currency of a new amount, which the server must be told.
	it('does not bring back the currency of a foreign amount that was removed', async () => {
		const removed = current([
			{
				id: '7',
				amount: '10',
				description: 'Rent',
				foreign_amount: '',
				foreign_currency_code: 'CAD',
			},
		]);
		const { body } = await sent(
			update({ updateTransactions: { transaction: [change('7', { foreignAmount: '3' })] } }),
			removed,
		);
		expect(body.transactions).toEqual([{ id: '7', foreign_amount: '3' }]);
	});

	it('sends the trace ID with the read and with the update', async () => {
		const traceId = '123e4567-e89b-12d3-a456-426614174000';
		const { requests } = await run({
			parameters: update({ updateFields: { title: 'Rent 2027' }, options: { traceId } }),
			reply: () => current(),
		});
		expect(requests.map((request) => request.options.headers?.['X-Trace-Id'])).toEqual([
			traceId,
			traceId,
		]);
	});

	// Taken for an empty list, the update would go out without the changes.
	it('refuses a list that an expression replaced with something that is not one', async () => {
		const asList = [{ transactionId: '7', remove: true }] as unknown as IDataObject;
		expect(
			await refusal({
				parameters: update({ updateFields: { title: 'Rent' }, updateTransactions: asList }),
			}),
		).toBe("'Transactions' must be the list the form builds, but got a list");
		expect(
			await refusal({
				parameters: update({ updateFields: { title: 'Rent' }, updateRepetitions: asList }),
			}),
		).toBe("'Repetitions' must be the list the form builds, but got a list");
	});

	// Setting one end removes the other, so the end that was cleared is left out.
	it('takes an end that is cleared next to one that is set', async () => {
		const number = await sent(update({ updateFields: { repeatUntil: '', nrOfRepetitions: 2 } }));
		expect(number.body).toEqual({ nr_of_repetitions: 2, transactions: [{ id: '7' }, { id: '8' }] });
	});

	// The update replaces the list: sending the new one alone would delete the others.
	it('refuses a recurrence that comes back without its transactions', async () => {
		expect(
			await refusalAfterRead({
				parameters: update({ updateFields: { title: 'Rent and fee' } }),
				reply: () => current([]),
			}),
		).toBe('Firefly III returned the recurrence 5 without its transactions');
	});

	it('refuses a transaction of another recurrence, and removing every transaction', async () => {
		const other = { transaction: [change('99', { amount: '1' })] };
		const unknown = await refusalAfterRead({
			parameters: update({ updateTransactions: other }),
			reply: () => current(),
		});
		expect(unknown).toBe('Transaction 99 is not a transaction of recurrence 5');

		const all = {
			transaction: [change('7', {}, { remove: true }), change('8', {}, { remove: true })],
		};
		expect(
			await refusalAfterRead({
				parameters: update({ updateTransactions: all }),
				reply: () => current(),
			}),
		).toBe('A recurrence needs at least one transaction');
	});

	describe('repetitions', () => {
		const two = [
			{ id: '3', type: 'monthly', moment: '1', skip: 0, weekend: 1 },
			{ id: '4', type: 'weekly', moment: '5', skip: 0, weekend: 1 },
		];
		const weekly = (weekday: string) => ({
			repetitionType: 'weekly',
			weekday,
			skip: 0,
			weekend: 1,
		});

		it('replaces the only repetition, and several when their number changes', async () => {
			const { body } = await sent(update({ updateRepetitions: { repetition: [weekly('2')] } }));
			expect(body.repetitions).toEqual([{ type: 'weekly', moment: '2', skip: 0, weekend: 1 }]);

			const fewer = await sent(
				update({ updateRepetitions: { repetition: [weekly('2')] } }),
				current(undefined, two),
			);
			expect(fewer.body.repetitions).toEqual([
				{ type: 'weekly', moment: '2', skip: 0, weekend: 1 },
			]);
		});

		it('sends nothing for the same repetitions in another order', async () => {
			const { body } = await sent(
				update({
					updateFields: { active: false },
					updateRepetitions: { repetition: [weekly('5'), monthly] },
				}),
				current(undefined, two),
			);
			expect(body).toEqual({ active: false, transactions: [{ id: '7' }, { id: '8' }] });
		});

		it('refuses to change one of several, which Firefly III answers with 500', async () => {
			const message = await refusalAfterRead({
				parameters: update({ updateRepetitions: { repetition: [weekly('5'), weekly('6')] } }),
				reply: () => current(undefined, two),
			});
			expect(message).toBe(
				'Firefly III cannot change the repetitions of a recurrence that has 2 of them, unless their number changes',
			);
		});
	});
});
