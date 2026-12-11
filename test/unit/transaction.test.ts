import type { IDataObject, INodeProperties } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';

import { router } from '../../nodes/FireFlyIII/actions/router';
import * as transaction from '../../nodes/FireFlyIII/actions/transaction';
import { fakeExecute } from '../support/fake-context';
import type { FakeReply, FakeSetup, SentRequest } from '../support/fake-context';
import { DateTime } from '../support/luxon.mjs';

const BASE = 'https://firefly.test/api/v1';

/** The value of a record picker, as n8n hands it to the node. */
const picked = (value: string | number, mode = 'id') => ({ __rl: true, mode, value });

function split(overrides: IDataObject = {}): IDataObject {
	return {
		transaction_journal_id: '10',
		type: 'withdrawal',
		date: '2026-01-31T09:30:00+00:00',
		amount: '12.50',
		description: 'Groceries',
		source_id: '1',
		source_name: 'Checking',
		destination_id: '5',
		destination_name: 'Market',
		category_name: null,
		tags: [],
		...overrides,
	};
}

function record(id: string, splits: IDataObject[], groupTitle: string | null = null): IDataObject {
	return {
		type: 'transactions',
		id,
		attributes: { user: '1', group_title: groupTitle, transactions: splits },
		links: { self: `${BASE}/transactions/${id}` },
	};
}

const page = (records: IDataObject[]): FakeReply => ({
	body: { data: records, meta: { pagination: { current_page: 1, total_pages: 1 } } },
});

async function run(parameters: IDataObject, reply?: FakeSetup['reply'], setup: FakeSetup = {}) {
	const { context, requests } = fakeExecute({
		...setup,
		parameters: { resource: 'transaction', ...parameters },
		reply: reply ?? (() => ({ body: { data: record('7', [split()]) } })),
	});
	const [output] = await router.call(context);
	return {
		json: output.map((item) => item.json),
		requests,
		options: requests[requests.length - 1]?.options,
	};
}

/** Runs an operation that must fail, and returns the error with the requests made before it. */
async function failure(parameters: IDataObject, reply?: FakeSetup['reply']) {
	const { context, requests } = fakeExecute({
		parameters: { resource: 'transaction', ...parameters },
		reply: reply ?? (() => ({ body: { data: record('7', [split()]) } })),
	});
	const error = await router.call(context).then(
		() => undefined,
		(thrown: Error) => thrown,
	);
	expect(error, 'the operation was expected to fail').toBeInstanceOf(Error);
	return { message: error?.message ?? '', requests };
}

const single = {
	operation: 'create',
	inputMode: 'single',
	type: 'withdrawal',
	date: '2026-01-31T09:30:00',
	amount: '12.50',
	description: 'Groceries',
	source: picked(1, 'list'),
	destination: picked('Market', 'name'),
};

describe('Transaction: Create', () => {
	it('sends one split with its type, and only the fields that were entered', async () => {
		const { json, options } = await run(single);
		expect(options).toMatchObject({ method: 'POST', url: `${BASE}/transactions` });
		expect(options.body).toEqual({
			error_if_duplicate_hash: true,
			transactions: [
				{
					type: 'withdrawal',
					date: '2026-01-31T09:30:00+00:00',
					amount: '12.50',
					description: 'Groceries',
					source_id: '1',
					destination_name: 'Market',
				},
			],
		});
		// The reply is simplified: the ID, the attributes, and no null values.
		expect(json).toEqual([
			{
				id: '7',
				user: '1',
				transactions: [
					{
						transaction_journal_id: '10',
						type: 'withdrawal',
						date: '2026-01-31T09:30:00+00:00',
						amount: '12.50',
						description: 'Groceries',
						source_id: '1',
						source_name: 'Checking',
						destination_id: '5',
						destination_name: 'Market',
						tags: [],
					},
				],
			},
		]);
	});

	it('leaves out a source and a destination that were not chosen', async () => {
		const { options } = await run({
			...single,
			source: picked('', 'list'),
			destination: picked('', 'name'),
		});
		const [sent] = (options.body as IDataObject).transactions as IDataObject[];
		expect(Object.keys(sent)).toEqual(['type', 'date', 'amount', 'description']);
	});

	it('converts each additional field to what Firefly III takes', async () => {
		const { options } = await run({
			...single,
			additionalFields: {
				bill: picked('Rent', 'name'),
				budget: picked(3),
				category: picked('Food', 'name'),
				currency: picked('EUR', 'list'),
				foreignCurrency: picked('usd', 'code'),
				foreignAmount: 13.75,
				tags: 'holiday, shared',
				bookDate: '2026-02-01T00:00:00',
				notes: 'Paid in cash',
				order: 2,
				reconciled: true,
				externalId: 4711,
				sepaClearingCode: 'CC',
				sepaEndToEndId: 'E2E',
				piggyBank: picked('Car', 'name'),
			},
		});
		const [sent] = (options.body as IDataObject).transactions as IDataObject[];
		expect(sent).toMatchObject({
			bill_name: 'Rent',
			budget_id: '3',
			category_name: 'Food',
			currency_code: 'EUR',
			foreign_currency_code: 'usd',
			foreign_amount: '13.75',
			tags: ['holiday', 'shared'],
			book_date: '2026-02-01',
			notes: 'Paid in cash',
			order: 2,
			reconciled: true,
			external_id: '4711',
			sepa_cc: 'CC',
			sepa_ct_id: 'E2E',
			piggy_bank_name: 'Car',
		});
	});

	it('does not send an additional field that was added and left empty', async () => {
		const { options } = await run({
			...single,
			additionalFields: { notes: '', tags: '', category: picked('', 'list'), bookDate: '' },
		});
		const [sent] = (options.body as IDataObject).transactions as IDataObject[];
		expect(Object.keys(sent)).toEqual([
			'type',
			'date',
			'amount',
			'description',
			'source_id',
			'destination_name',
		]);
	});

	it('spells every type the way the create endpoint wants it', async () => {
		for (const type of ['deposit', 'opening-balance', 'reconciliation', 'transfer', 'withdrawal']) {
			const { options } = await run({ ...single, type });
			const [sent] = (options.body as IDataObject).transactions as IDataObject[];
			expect(sent.type).toBe(type);
		}
		const { message, requests } = await failure({ ...single, type: 'opening_balance' });
		expect(message).toBe(
			'\'Type\' must be one of deposit, opening-balance, reconciliation, transfer, withdrawal, but got "opening_balance"',
		);
		expect(requests).toHaveLength(0);
	});

	it('takes {{ $now }} as the date, in the timezone of the workflow', async () => {
		const now = DateTime.fromISO('2026-12-10T23:30:00', { zone: 'America/New_York' });
		const { options } = await run({ ...single, date: now }, undefined, {
			timezone: 'America/New_York',
		});
		const [sent] = (options.body as IDataObject).transactions as IDataObject[];
		expect(sent.date).toBe('2026-12-10T23:30:00-05:00');
	});

	it('accepts an amount given as a number and refuses one that is not a number', async () => {
		const { options } = await run({ ...single, amount: 12.5 });
		const [sent] = (options.body as IDataObject).transactions as IDataObject[];
		expect(sent.amount).toBe('12.5');

		const { message } = await failure({ ...single, amount: 'twelve' });
		expect(message).toBe('\'Amount\' must be a number such as 12.50, but got "twelve"');
	});

	it('names the required field that is missing, before any request', async () => {
		for (const [name, label] of [
			['date', 'Date'],
			['amount', 'Amount'],
			['description', 'Description'],
		]) {
			const { message, requests } = await failure({ ...single, [name]: '' });
			expect(message).toBe(`'${label}' is required`);
			expect(requests).toHaveLength(0);
		}
	});

	it('asks for the duplicate check unless it is turned off, and sends other options only when added', async () => {
		const traceId = '123e4567-e89b-12d3-a456-426614174000';
		const { options } = await run({
			...single,
			options: { errorOnDuplicate: false, applyRules: false, fireWebhooks: true, traceId },
		});
		expect(options.body).toMatchObject({
			error_if_duplicate_hash: false,
			apply_rules: false,
			fire_webhooks: true,
		});
		expect(options.headers).toMatchObject({ 'X-Trace-Id': traceId });

		const plain = await run(single);
		expect(plain.options.body).not.toHaveProperty('apply_rules');
		expect(plain.options.body).not.toHaveProperty('fire_webhooks');
		expect(plain.options.headers).not.toHaveProperty('X-Trace-Id');
	});

	it('sends several splits with the type on each and the group title', async () => {
		const { options } = await run({
			operation: 'create',
			inputMode: 'splits',
			type: 'withdrawal',
			groupTitle: ' Weekly shopping ',
			splits: {
				split: [
					{
						date: '2026-01-31T09:30:00',
						amount: '10',
						description: 'Food',
						source: picked(1, 'list'),
						destination: picked('Market', 'name'),
						additionalFields: { category: picked('Food', 'name') },
					},
					{
						date: '2026-01-31T09:30:00',
						amount: '2.50',
						description: 'Bag',
						source: picked(1, 'list'),
						destination: picked('', 'list'),
						additionalFields: {},
					},
				],
			},
		});
		expect(options.body).toEqual({
			error_if_duplicate_hash: true,
			group_title: 'Weekly shopping',
			transactions: [
				{
					type: 'withdrawal',
					date: '2026-01-31T09:30:00+00:00',
					amount: '10',
					description: 'Food',
					source_id: '1',
					destination_name: 'Market',
					category_name: 'Food',
				},
				{
					type: 'withdrawal',
					date: '2026-01-31T09:30:00+00:00',
					amount: '2.50',
					description: 'Bag',
					source_id: '1',
				},
			],
		});
	});

	it('says which split misses a required field', async () => {
		const entry = { date: '2026-01-31', amount: '1', description: 'A' };
		const { message, requests } = await failure({
			operation: 'create',
			inputMode: 'splits',
			type: 'withdrawal',
			groupTitle: 'Two',
			splits: { split: [entry, { ...entry, description: ' ' }] },
		});
		expect(message).toBe("'Description' is required in split 2");
		expect(requests).toHaveLength(0);
	});

	it('needs a group title for two or more splits, and at least one split', async () => {
		const entry = { date: '2026-01-31', amount: '1', description: 'A' };
		const two = await failure({
			operation: 'create',
			inputMode: 'splits',
			type: 'withdrawal',
			groupTitle: '',
			splits: { split: [entry, entry] },
		});
		expect(two.message).toBe("'Group Title' is required when a transaction has two or more splits");
		expect(two.requests).toHaveLength(0);

		const one = await run({
			operation: 'create',
			inputMode: 'splits',
			type: 'deposit',
			splits: { split: [entry] },
		});
		expect(one.options.body).not.toHaveProperty('group_title');

		const none = await failure({
			operation: 'create',
			inputMode: 'splits',
			type: 'withdrawal',
			splits: {},
		});
		expect(none.message).toBe('A transaction needs at least one split');
	});

	it('passes JSON splits through, converting number amounts and a tags string', async () => {
		const { options } = await run({
			operation: 'create',
			inputMode: 'json',
			groupTitle: 'Two',
			splitsJson: JSON.stringify([
				{
					type: 'deposit',
					date: '2026-01-31',
					amount: 12.5,
					foreign_amount: 3,
					description: 'Salary',
					destination_id: '1',
					tags: 'a, b',
					some_future_field: true,
				},
				{ type: 'deposit', date: '2026-01-31', amount: '1.00', description: 'Bonus' },
			]),
		});
		expect(options.body).toEqual({
			error_if_duplicate_hash: true,
			group_title: 'Two',
			transactions: [
				{
					type: 'deposit',
					date: '2026-01-31',
					amount: '12.5',
					foreign_amount: '3',
					description: 'Salary',
					destination_id: '1',
					tags: ['a', 'b'],
					some_future_field: true,
				},
				{ type: 'deposit', date: '2026-01-31', amount: '1.00', description: 'Bonus' },
			],
		});
	});

	it('takes JSON splits that an expression produced as a list or as one object', async () => {
		const one = { type: 'transfer', date: '2026-01-31', amount: '5', description: 'Savings' };
		const list = await run({ operation: 'create', inputMode: 'json', splitsJson: [one] });
		expect((list.options.body as IDataObject).transactions).toEqual([one]);

		const object = await run({ operation: 'create', inputMode: 'json', splitsJson: one });
		expect((object.options.body as IDataObject).transactions).toEqual([one]);
	});

	it('explains JSON that cannot be used', async () => {
		const bad = await failure({ operation: 'create', inputMode: 'json', splitsJson: '[{' });
		expect(bad.message).toBe("'Splits (JSON)' is not valid JSON");

		const text = await failure({ operation: 'create', inputMode: 'json', splitsJson: '"a"' });
		expect(text.message).toBe('\'Splits (JSON)\' must be a list of objects, but got "a"');

		const mixed = await failure({ operation: 'create', inputMode: 'json', splitsJson: '[1]' });
		expect(mixed.message).toBe('\'Splits (JSON)\' must be a list of objects, but entry 1 is "1"');

		const empty = await failure({ operation: 'create', inputMode: 'json', splitsJson: '[]' });
		expect(empty.message).toBe('A transaction needs at least one split');
		expect(empty.requests).toHaveLength(0);
	});
});

describe('Transaction: Update', () => {
	const update = { operation: 'update', transactionId: picked(7, 'list') };
	const current = (): FakeReply => ({ body: { data: record('7', [split()]) } });

	it('looks up the one split, then sends only the fields that were added', async () => {
		const { requests, json } = await run(
			{
				...update,
				inputMode: 'single',
				updateFields: { description: 'Lunch', category: picked('Food', 'name') },
			},
			current,
		);
		expect(requests).toHaveLength(2);
		expect(requests[0].options).toMatchObject({ method: 'GET', url: `${BASE}/transactions/7` });
		expect(requests[1].options).toMatchObject({ method: 'PUT', url: `${BASE}/transactions/7` });
		expect(requests[1].options.body).toEqual({
			transactions: [{ transaction_journal_id: '10', description: 'Lunch', category_name: 'Food' }],
		});
		expect(json[0]).toMatchObject({ id: '7' });
	});

	// What each emptied field does was checked on Firefly III 6.4.0 and 6.7.17.
	it('clears a field that was added and left empty', async () => {
		const { options } = await run(
			{
				...update,
				inputMode: 'single',
				updateFields: {
					notes: '',
					tags: '',
					category: picked('', 'list'),
					budget: picked('', 'name'),
					bookDate: '',
					externalId: null,
					sepaCountry: ' ',
					destination: picked('', 'list'),
					reconciled: false,
				},
			},
			current,
		);
		expect(options.body).toEqual({
			transactions: [
				{
					transaction_journal_id: '10',
					notes: null,
					tags: [],
					category_id: null,
					budget_id: null,
					book_date: null,
					external_id: null,
					sepa_country: null,
					destination_id: null,
					reconciled: false,
				},
			],
		});
	});

	it('removes a foreign amount with zero, because Firefly III ignores null there', async () => {
		const { options } = await run(
			{ ...update, inputMode: 'single', updateFields: { foreignAmount: '' } },
			current,
		);
		expect(options.body).toEqual({
			transactions: [{ transaction_journal_id: '10', foreign_amount: '0' }],
		});
	});

	it.each([
		['date', 'Date'],
		['amount', 'Amount'],
		['description', 'Description'],
		['currency', 'Currency'],
		['foreignCurrency', 'Foreign Currency'],
	])('refuses an empty %s, which Firefly III cannot clear', async (name, label) => {
		const empty = name.toLowerCase().includes('currency') ? picked('', 'list') : '';
		const { message, requests } = await failure({
			...update,
			inputMode: 'single',
			updateFields: { notes: 'x', [name]: empty },
		});
		expect(message).toBe(`'${label}' cannot be empty`);
		expect(requests).toHaveLength(0);
	});

	it('does not send an Order that an expression left empty', async () => {
		const { options } = await run(
			{ ...update, inputMode: 'single', updateFields: { notes: 'x', order: '' } },
			current,
		);
		expect(options.body).toEqual({
			transactions: [{ transaction_journal_id: '10', notes: 'x' }],
		});
	});

	it('wants the foreign amount with a foreign currency, which alone is ignored', async () => {
		const alone = await failure({
			...update,
			inputMode: 'single',
			updateFields: { foreignCurrency: picked('USD', 'code') },
		});
		expect(alone.message).toBe("'Foreign Currency' needs 'Foreign Amount'");
		expect(alone.requests).toHaveLength(0);

		const inSplit = await failure({
			...update,
			inputMode: 'splits',
			updateSplits: {
				split: [{ splitId: '10', fields: { foreignCurrency: picked('USD', 'code') } }],
			},
		});
		expect(inSplit.message).toBe("'Foreign Currency' needs 'Foreign Amount' in split 1");

		const { options } = await run(
			{
				...update,
				inputMode: 'single',
				updateFields: { foreignCurrency: picked('USD', 'code'), foreignAmount: 7 },
			},
			current,
		);
		expect(options.body).toEqual({
			transactions: [
				{ transaction_journal_id: '10', foreign_currency_code: 'USD', foreign_amount: '7' },
			],
		});
	});

	it('can change the type, the accounts and the date', async () => {
		const now = DateTime.fromISO('2026-12-10T23:30:00', { zone: 'Europe/Berlin' });
		const { options } = await run(
			{
				...update,
				inputMode: 'single',
				updateFields: {
					type: 'opening-balance',
					date: now,
					amount: 20,
					source: picked('Initial balance', 'name'),
					destination: picked(1),
				},
			},
			current,
		);
		expect(options.body).toEqual({
			transactions: [
				{
					transaction_journal_id: '10',
					type: 'opening-balance',
					date: '2026-12-10T23:30:00+01:00',
					amount: '20',
					source_name: 'Initial balance',
					destination_id: '1',
				},
			],
		});
	});

	it('does not offer a piggy bank, which Firefly III does not take on update', () => {
		const names = (property: INodeProperties | undefined) =>
			(property?.options ?? []).map((option) => option.name);
		const of = (operation: string, name: string) =>
			transaction.description.find(
				(property) =>
					property.name === name &&
					(property.displayOptions?.show?.operation ?? []).includes(operation),
			);
		expect(names(of('create', 'additionalFields'))).toContain('piggyBank');
		expect(names(of('update', 'updateFields'))).not.toContain('piggyBank');
		expect(names(of('update', 'updateFields'))).toContain('type');
	});

	it('stops before any request when nothing was added', async () => {
		for (const parameters of [
			{ inputMode: 'single', updateFields: {} },
			{ inputMode: 'splits', updateSplits: {}, groupTitle: '' },
			{ inputMode: 'json', splitsJson: '[]' },
		]) {
			const { message, requests } = await failure({ ...update, ...parameters });
			expect(message).toBe('There is nothing to update');
			expect(requests).toHaveLength(0);
		}
	});

	it('refuses Single Transaction mode for a transaction with several splits', async () => {
		const { message, requests } = await failure(
			{ ...update, inputMode: 'single', updateFields: { description: 'Lunch' } },
			() => ({
				body: {
					data: record('7', [split(), split({ transaction_journal_id: '11' })], 'Shopping'),
				},
			}),
		);
		expect(message).toBe(
			'Transaction 7 has 2 splits, and Single Transaction mode can only update a transaction that has one',
		);
		// Only the lookup was sent. Nothing was changed.
		expect(requests.map((request) => request.options.method)).toEqual(['GET']);
	});

	const shopping = (): FakeReply => ({
		body: {
			data: record('7', [split(), split({ transaction_journal_id: '11' })], 'Shopping'),
		},
	});

	it('sends listed splits with their IDs, without a lookup when nothing is missing', async () => {
		const { requests } = await run({
			...update,
			inputMode: 'splits',
			groupTitle: 'Shopping',
			updateSplits: {
				split: [
					{ splitId: '10', fields: { amount: '8' } },
					{ splitId: 11, fields: {} },
					{
						splitId: '',
						fields: {
							type: 'withdrawal',
							date: '2026-01-31',
							amount: '2',
							description: 'Bag',
							source: picked(1),
							notes: '',
						},
					},
				],
			},
		});
		// The user gave the group title and the type of the new split, so nothing is looked up.
		expect(requests).toHaveLength(1);
		expect(requests[0].options.body).toEqual({
			group_title: 'Shopping',
			transactions: [
				{ transaction_journal_id: '10', amount: '8' },
				{ transaction_journal_id: '11' },
				// A date without a time is sent as it is.
				{
					type: 'withdrawal',
					date: '2026-01-31',
					amount: '2',
					description: 'Bag',
					source_id: '1',
					notes: null,
				},
			],
		});
	});

	// Firefly III 6.7 answers 422 to two or more splits without a group title,
	// even when the transaction has one.
	it('sends back the current group title when several splits come without one', async () => {
		const { requests } = await run(
			{
				...update,
				inputMode: 'splits',
				updateSplits: { split: [{ splitId: '10', fields: { amount: '8' } }, { splitId: '11' }] },
			},
			shopping,
		);
		expect(requests.map((request) => request.options.method)).toEqual(['GET', 'PUT']);
		expect(requests[1].options.body).toEqual({
			group_title: 'Shopping',
			transactions: [
				{ transaction_journal_id: '10', amount: '8' },
				{ transaction_journal_id: '11' },
			],
		});

		const json = await run(
			{
				...update,
				inputMode: 'json',
				splitsJson: [{ transaction_journal_id: '10' }, { transaction_journal_id: '11' }],
			},
			shopping,
		);
		expect((json.requests[1].options.body as IDataObject).group_title).toBe('Shopping');
	});

	it('asks for a group title when the transaction has none and gets a second split', async () => {
		const { message, requests } = await failure(
			{
				...update,
				inputMode: 'splits',
				updateSplits: {
					split: [
						{ splitId: '10' },
						{ fields: { date: '2026-01-31', amount: '2', description: 'Bag' } },
					],
				},
			},
			current,
		);
		expect(message).toBe("'Group Title' is required when a transaction has two or more splits");
		// Only the lookup was sent.
		expect(requests.map((request) => request.options.method)).toEqual(['GET']);
	});

	// Firefly III answers 422 to a new split without a type ("All splits must be of the same type").
	it('gives a new split the type of the transaction unless one is set', async () => {
		const opening = (): FakeReply => ({
			body: { data: record('7', [split({ type: 'opening balance' })], 'Start') },
		});
		const added = {
			fields: { date: '2026-01-31', amount: '2', description: 'Bag', source: picked(1) },
		};
		const { requests } = await run(
			{
				...update,
				inputMode: 'splits',
				groupTitle: 'Shopping',
				updateSplits: { split: [{ splitId: '10' }, added] },
			},
			shopping,
		);
		expect(requests.map((request) => request.options.method)).toEqual(['GET', 'PUT']);
		expect((requests[1].options.body as IDataObject).transactions).toEqual([
			{ transaction_journal_id: '10' },
			{
				date: '2026-01-31',
				amount: '2',
				description: 'Bag',
				source_id: '1',
				type: 'withdrawal',
			},
		]);

		// The type comes back as "opening balance" and is sent as "opening-balance".
		const spelled = await run(
			{
				...update,
				inputMode: 'splits',
				groupTitle: 'Start',
				updateSplits: { split: [{ splitId: '10' }, added] },
			},
			opening,
		);
		const sent = (spelled.requests[1].options.body as IDataObject).transactions as IDataObject[];
		expect(sent[1].type).toBe('opening-balance');
	});

	it('needs a date, an amount and a description for a new split', async () => {
		for (const [fields, label] of [
			[{}, 'Date'],
			[{ date: '2026-01-31' }, 'Amount'],
			[{ date: '2026-01-31', amount: '2', description: '' }, 'Description'],
		] as Array<[IDataObject, string]>) {
			const { message, requests } = await failure({
				...update,
				inputMode: 'splits',
				groupTitle: 'Shopping',
				updateSplits: { split: [{ splitId: '10' }, { fields }] },
			});
			const expected =
				label === 'Description'
					? "'Description' cannot be empty"
					: `'${label}' is required in split 2, which is a new split because it has no 'Split ID'`;
			expect(message).toBe(expected);
			expect(requests).toHaveLength(0);
		}
	});

	// Firefly III answers 200 to such a split and leaves it out (6.4.0 and 6.7.17).
	it('needs the accounts a new split cannot do without', async () => {
		const added = { date: '2026-01-31', amount: '2', description: 'Bag' };
		const cases: Array<[IDataObject, string]> = [
			[
				{ type: 'withdrawal' },
				"'Source Account' is required in split 2, which is a new withdrawal",
			],
			[
				{ type: 'withdrawal', destination: picked('Market', 'name') },
				"'Source Account' is required in split 2, which is a new withdrawal",
			],
			[
				{ type: 'deposit', source: picked('Employer', 'name') },
				"'Destination Account' is required in split 2, which is a new deposit",
			],
			[
				{ type: 'transfer', source: picked(1) },
				"'Destination Account' is required in split 2, which is a new transfer",
			],
		];
		for (const [accounts, expected] of cases) {
			const { message, requests } = await failure({
				...update,
				inputMode: 'splits',
				groupTitle: 'Shopping',
				updateSplits: { split: [{ splitId: '10' }, { fields: { ...added, ...accounts } }] },
			});
			expect(message).toBe(expected);
			expect(requests).toHaveLength(0);
		}

		// The type the transaction has counts too. Only the lookup was sent.
		const looked = await failure(
			{
				...update,
				inputMode: 'splits',
				groupTitle: 'Shopping',
				updateSplits: { split: [{ splitId: '10' }, { fields: added }] },
			},
			shopping,
		);
		expect(looked.message).toBe(
			"'Source Account' is required in split 2, which is a new withdrawal",
		);
		expect(looked.requests.map((request) => request.options.method)).toEqual(['GET']);

		// A withdrawal with a source alone is complete: Firefly III pays it to the cash account.
		const { options } = await run({
			...update,
			inputMode: 'splits',
			groupTitle: 'Shopping',
			updateSplits: {
				split: [
					{ splitId: '10' },
					{ fields: { ...added, type: 'withdrawal', source: picked('Checking', 'name') } },
				],
			},
		});
		expect((options.body as IDataObject).transactions).toHaveLength(2);
	});

	it('can change only the group title', async () => {
		const { options } = await run({
			...update,
			inputMode: 'splits',
			groupTitle: 'New title',
			updateSplits: {},
		});
		expect(options.body).toEqual({ group_title: 'New title' });
	});

	it('passes JSON splits through', async () => {
		const { requests } = await run({
			...update,
			inputMode: 'json',
			splitsJson: '[{ "transaction_journal_id": "10", "amount": 8, "category_name": null }]',
		});
		expect(requests).toHaveLength(1);
		expect(requests[0].options.body).toEqual({
			transactions: [{ transaction_journal_id: '10', amount: '8', category_name: null }],
		});
	});

	it('sends Apply Rules and Fire Webhooks only when added, and never the duplicate check', async () => {
		const { options } = await run(
			{
				...update,
				inputMode: 'single',
				updateFields: { description: 'Lunch' },
				options: { applyRules: true, fireWebhooks: false },
			},
			current,
		);
		expect(options.body).toMatchObject({ apply_rules: true, fire_webhooks: false });
		expect(options.body).not.toHaveProperty('error_if_duplicate_hash');
	});

	it('refuses an ID that is not a number', async () => {
		const { message, requests } = await failure({
			...update,
			transactionId: picked('7/../8'),
			inputMode: 'single',
			updateFields: { description: 'Lunch' },
		});
		expect(message).toBe('The ID in \'Transaction\' must be a whole number, but got "7/../8"');
		expect(requests).toHaveLength(0);

		const split = await failure({
			...update,
			inputMode: 'splits',
			updateSplits: { split: [{ splitId: 'abc', fields: {} }] },
		});
		expect(split.message).toBe('\'Split ID\' must be a whole number, but got "abc"');
	});
});

describe('Transaction: Get', () => {
	const two = () => ({
		body: {
			data: record(
				'7',
				[
					split({ amount: '10', category_name: 'Food' }),
					split({ transaction_journal_id: '11', amount: '2.50' }),
				],
				'Shopping',
			),
		},
	});

	it('gets a transaction by its ID, with its splits', async () => {
		const { json, options } = await run(
			{ operation: 'get', lookUpBy: 'transactionId', transactionId: picked(7) },
			two,
		);
		expect(options).toMatchObject({ method: 'GET', url: `${BASE}/transactions/7` });
		expect(json).toHaveLength(1);
		expect(json[0]).toMatchObject({ id: '7', group_title: 'Shopping' });
		expect(json[0].transactions).toHaveLength(2);
		// Simplified: a null value is left out, in the splits too.
		expect((json[0].transactions as IDataObject[])[1]).not.toHaveProperty('category_name');
	});

	it('gets the transaction a split belongs to', async () => {
		const { options } = await run({ operation: 'get', lookUpBy: 'splitId', splitId: ' 11 ' }, two);
		expect(options).toMatchObject({ method: 'GET', url: `${BASE}/transaction-journals/11` });

		const { message, requests } = await failure({
			operation: 'get',
			lookUpBy: 'splitId',
			splitId: '',
		});
		expect(message).toBe("'Split ID' is required");
		expect(requests).toHaveLength(0);
	});

	it('returns one item per split when Split Out Splits is on', async () => {
		const { json } = await run(
			{ operation: 'get', transactionId: picked(7), options: { splitOut: true } },
			two,
		);
		expect(json).toHaveLength(2);
		expect(json[0]).toMatchObject({
			transaction_id: '7',
			group_title: 'Shopping',
			transaction_journal_id: '10',
			amount: '10',
			category_name: 'Food',
		});
		expect(json[1]).toMatchObject({ transaction_id: '7', transaction_journal_id: '11' });
		expect(json[1]).not.toHaveProperty('category_name');
	});

	it('returns the record untouched when Output is Raw, split out or not', async () => {
		const expected = two().body.data;
		for (const options of [{}, { splitOut: true }]) {
			const { json } = await run(
				{ operation: 'get', transactionId: picked(7), output: 'raw', options },
				two,
			);
			expect(json).toEqual([expected]);
		}
	});

	it('selects fields of the transaction and of each split', async () => {
		const { json } = await run(
			{
				operation: 'get',
				transactionId: picked(7),
				output: 'selectedFields',
				fields: 'group_title, amount, category_name',
			},
			two,
		);
		expect(json).toEqual([
			{
				id: '7',
				group_title: 'Shopping',
				transactions: [
					{ amount: '10', category_name: 'Food' },
					// A field that was asked for stays even when it is null.
					{ amount: '2.50', category_name: null },
				],
			},
		]);
	});

	it('selects fields of split-out items and keeps both IDs', async () => {
		const { json } = await run(
			{
				operation: 'get',
				transactionId: picked(7),
				output: 'selectedFields',
				fields: 'amount,group_title',
				options: { splitOut: true },
			},
			two,
		);
		expect(json).toEqual([
			{ transaction_id: '7', transaction_journal_id: '10', amount: '10', group_title: 'Shopping' },
			{
				transaction_id: '7',
				transaction_journal_id: '11',
				amount: '2.50',
				group_title: 'Shopping',
			},
		]);
	});

	it('needs Fields when Output is Selected Fields', async () => {
		const { message } = await failure(
			{ operation: 'get', transactionId: picked(7), output: 'selectedFields', fields: ' ' },
			two,
		);
		expect(message).toBe("'Fields' is required when 'Output' is set to Selected Fields");
	});
});

describe('Transaction: Get Many', () => {
	const list = () => page([record('7', [split()]), record('8', [split()])]);
	const urlOf = (request: SentRequest | undefined) => request?.options.url ?? '';

	it('lists all transactions, 50 by default', async () => {
		const { json, options } = await run({ operation: 'getAll', filterBy: 'none' }, list);
		expect(options).toMatchObject({
			method: 'GET',
			url: `${BASE}/transactions?limit=50&page=1`,
		});
		expect(json.map((item) => item.id)).toEqual(['7', '8']);
	});

	it('uses the endpoint of the record it filters by', async () => {
		const cases: Array<[IDataObject, string]> = [
			// Newer servers read `types` on these two, and return every type without it.
			[
				{ filterBy: 'account', accountId: picked(1, 'list') },
				'/accounts/1/transactions?types=default&',
			],
			[{ filterBy: 'bill', billId: picked(2) }, '/bills/2/transactions?types=default&'],
			[{ filterBy: 'budget', budgetId: picked(3) }, '/budgets/3/transactions?'],
			[
				{ filterBy: 'budgetLimit', budgetId: picked(3), budgetLimitId: 9 },
				'/budgets/3/limits/9/transactions?',
			],
			[{ filterBy: 'category', categoryId: picked(4) }, '/categories/4/transactions?'],
			[{ filterBy: 'recurrence', recurrenceId: picked(5) }, '/recurrences/5/transactions?'],
			[{ filterBy: 'tag', tag: picked('groceries', 'list') }, '/tags/groceries/transactions?'],
			[{ filterBy: 'withoutBudget' }, '/budgets/transactions-without-budget?'],
		];
		for (const [parameters, path] of cases) {
			const { options } = await run({ operation: 'getAll', ...parameters }, list);
			expect(options.url).toBe(`${BASE}${path}limit=50&page=1`);
		}
	});

	it('encodes a tag name, and accepts a tag ID', async () => {
		const named = await run(
			{ operation: 'getAll', filterBy: 'tag', tag: picked('#vacation 2026?', 'nameOrId') },
			list,
		);
		expect(named.options.url).toBe(
			`${BASE}/tags/%23vacation%202026%3F/transactions?limit=50&page=1`,
		);
		expect(named.requests).toHaveLength(1);

		const byId = await run(
			{ operation: 'getAll', filterBy: 'tag', tag: picked(12, 'nameOrId') },
			list,
		);
		expect(byId.options.url).toBe(`${BASE}/tags/12/transactions?limit=50&page=1`);

		const { message, requests } = await failure({
			operation: 'getAll',
			filterBy: 'tag',
			tag: picked(' ', 'nameOrId'),
		});
		expect(message).toBe("'Tag' is required");
		expect(requests).toHaveLength(0);
	});

	// Firefly III answers 404 to a tag name with a slash, encoded or not (6.4.0 and 6.7.17).
	it('looks up the ID of a tag whose name has a slash', async () => {
		const tags = [
			{ id: '2', name: 'trips/2026/b', tag: 'trips/2026/b' },
			{ id: 3, name: 'trips/2026', tag: 'trips/2026' },
		];
		const reply = (request: SentRequest): FakeReply => {
			if (urlOf(request).includes('/autocomplete/')) return { body: tags };
			if (urlOf(request).endsWith('/tags/3')) return { body: { data: { type: 'tags', id: '3' } } };
			return list();
		};

		const found = await run(
			{ operation: 'getAll', filterBy: 'tag', tag: picked('trips/2026', 'list') },
			reply,
		);
		expect(found.requests.map(urlOf)).toEqual([
			`${BASE}/autocomplete/tags?query=trips%2F2026&limit=50`,
			// No tag is named like the ID, which Firefly III would take first.
			`${BASE}/tags/3`,
			`${BASE}/tags/3/transactions?limit=50&page=1`,
		]);

		const missing = await failure(
			{ operation: 'getAll', filterBy: 'tag', tag: picked('trips/2027', 'nameOrId') },
			reply,
		);
		expect(missing.message).toBe('There is no tag named "trips/2027"');
		expect(missing.requests).toHaveLength(1);
	});

	it('refuses a Start Date or End Date that is not a date', async () => {
		const { message, requests } = await failure({
			operation: 'getAll',
			filters: { startDate: 'last month' },
		});
		expect(message).toBe('\'Start Date\' must be a date, but got "last month"');
		expect(requests).toHaveLength(0);
	});

	it('sends the type and the dates as the list endpoint wants them', async () => {
		const today = DateTime.fromISO('2026-01-31T00:00:00', { zone: 'UTC' });
		const { options } = await run(
			{
				operation: 'getAll',
				filterBy: 'budget',
				budgetId: picked(3),
				filters: { type: 'opening_balance', startDate: '2026-01-01T00:00:00', endDate: today },
			},
			list,
		);
		expect(options.url).toBe(
			`${BASE}/budgets/3/transactions?type=opening_balance&start=2026-01-01&end=2026-01-31&limit=50&page=1`,
		);
	});

	// On 6.7.17 the lists of an account and of a bill read `types`, and answer
	// 422 to a range with one end or with the same day at both ends.
	it.each([
		['account', { accountId: picked(1) }, '/accounts/1'],
		['bill', { billId: picked(2) }, '/bills/2'],
	])('sends what newer servers want for the list of a %s', async (filterBy, record, path) => {
		const sent = async (filters: IDataObject) => {
			const { options } = await run({ operation: 'getAll', filterBy, ...record, filters }, list);
			const query = new URL(options.url).searchParams;
			query.delete('limit');
			query.delete('page');
			expect(options.url.startsWith(`${BASE}${path}/transactions?`)).toBe(true);
			return Object.fromEntries(query);
		};
		expect(await sent({})).toEqual({ types: 'default' });
		expect(await sent({ type: 'opening_balance' })).toEqual({
			type: 'opening_balance',
			types: 'opening_balance',
		});
		expect(await sent({ startDate: '2026-01-01', endDate: '2026-01-31' })).toEqual({
			types: 'default',
			start: '2026-01-01',
			end: '2026-01-31',
		});
		expect(await sent({ startDate: '2026-01-01' })).toEqual({
			types: 'default',
			start: '2026-01-01',
			end: '2038-01-16',
		});
		expect(await sent({ endDate: '2026-01-31' })).toEqual({
			types: 'default',
			start: '1970-01-03',
			end: '2026-01-31',
		});
		expect(await sent({ startDate: '2026-01-31', endDate: '2026-01-31T18:00:00' })).toEqual({
			types: 'default',
			start: '2026-01-31',
			end: '2026-01-31 23:59:59',
		});
	});

	// 6.4.0 returns every transaction for a recurrence that has created none.
	it('keeps only the transactions the recurrence created', async () => {
		const from = (id: string, recurrence: string | number | null) =>
			record(id, [split({ recurrence_id: recurrence })]);
		const { json } = await run(
			{ operation: 'getAll', filterBy: 'recurrence', recurrenceId: picked(5) },
			() => page([from('1', null), from('2', '5'), from('3', 5), from('4', '6')]),
		);
		expect(json.map((item) => item.id)).toEqual(['2', '3']);

		// A server that does not name the recurrence is taken at its word.
		const unnamed = await run(
			{ operation: 'getAll', filterBy: 'recurrence', recurrenceId: picked(5) },
			list,
		);
		expect(unnamed.json.map((item) => item.id)).toEqual(['7', '8']);
	});

	it('refuses a type the list endpoint would silently ignore', async () => {
		const { message, requests } = await failure({
			operation: 'getAll',
			filterBy: 'none',
			filters: { type: 'opening-balance' },
		});
		expect(message).toBe(
			'\'Type\' must be one of all, deposit, opening_balance, reconciliation, transfer, withdrawal, but got "opening-balance"',
		);
		expect(requests).toHaveLength(0);
	});

	it('sends no date range for a budget limit', async () => {
		const { options } = await run(
			{
				operation: 'getAll',
				filterBy: 'budgetLimit',
				budgetId: picked(3),
				budgetLimitId: '9',
				// Left over from another Filter By: the editor keeps such values.
				filters: { type: 'withdrawal', startDate: '2026-01-01' },
			},
			list,
		);
		expect(options.url).toBe(
			`${BASE}/budgets/3/limits/9/transactions?type=withdrawal&limit=50&page=1`,
		);

		const { message } = await failure({
			operation: 'getAll',
			filterBy: 'budgetLimit',
			budgetId: picked(3),
			budgetLimitId: '',
		});
		expect(message).toBe("'Budget Limit ID' is required");

		const path = await failure({
			operation: 'getAll',
			filterBy: 'budgetLimit',
			budgetId: picked(3),
			budgetLimitId: '9/../../accounts',
		});
		expect(path.message).toBe(
			'\'Budget Limit ID\' must be a whole number, but got "9/../../accounts"',
		);
		expect(path.requests).toHaveLength(0);
	});

	it('reads every page when Return All is on, and stops at the limit otherwise', async () => {
		const pages = [[record('1', [split()]), record('2', [split()])], [record('3', [split()])]];
		const paged = (_request: SentRequest, index: number): FakeReply => ({
			body: {
				data: pages[index],
				meta: { pagination: { current_page: index + 1, total_pages: 2 } },
			},
		});

		const all = await run({ operation: 'getAll', filterBy: 'none', returnAll: true }, paged);
		expect(all.requests.map(urlOf)).toEqual([
			`${BASE}/transactions?limit=100&page=1`,
			`${BASE}/transactions?limit=100&page=2`,
		]);
		expect(all.json.map((item) => item.id)).toEqual(['1', '2', '3']);

		const limited = await run({ operation: 'getAll', filterBy: 'none', limit: 1 }, paged);
		expect(limited.requests.map(urlOf)).toEqual([`${BASE}/transactions?limit=1&page=1`]);
		expect(limited.json.map((item) => item.id)).toEqual(['1']);
	});

	it('splits out the splits of every transaction', async () => {
		const { json } = await run(
			{ operation: 'getAll', filterBy: 'none', options: { splitOut: true } },
			() =>
				page([
					record('7', [split(), split({ transaction_journal_id: '11' })], 'Shopping'),
					record('8', [split({ transaction_journal_id: '12' })]),
				]),
		);
		expect(json.map((item) => [item.transaction_id, item.transaction_journal_id])).toEqual([
			['7', '10'],
			['7', '11'],
			['8', '12'],
		]);
	});
});

describe('Transaction: Search', () => {
	it('sends the query to the search endpoint', async () => {
		const { json, options } = await run(
			{ operation: 'search', query: ' category_is:"Food & Drink" amount_more:50 ', limit: 10 },
			() => page([record('7', [split()])]),
		);
		expect(options.method).toBe('GET');
		const url = new URL(options.url);
		expect(url.pathname).toBe('/api/v1/search/transactions');
		expect(url.searchParams.get('query')).toBe('category_is:"Food & Drink" amount_more:50');
		expect(url.searchParams.get('limit')).toBe('10');
		expect(url.searchParams.get('page')).toBe('1');
		expect(json).toHaveLength(1);
		expect(json[0]).toMatchObject({ id: '7' });
	});

	it('needs a query', async () => {
		const { message, requests } = await failure({ operation: 'search', query: '  ' });
		expect(message).toBe("'Query' is required");
		expect(requests).toHaveLength(0);
	});
});

describe('Transaction: Delete, Delete Split and Get Links', () => {
	const noContent = (): FakeReply => ({ statusCode: 204, headers: {}, body: '' });

	it('deletes a transaction', async () => {
		const { json, options } = await run(
			{ operation: 'delete', transactionId: picked(7, 'list') },
			noContent,
		);
		expect(options).toMatchObject({ method: 'DELETE', url: `${BASE}/transactions/7` });
		expect(json).toEqual([{ deleted: true }]);
	});

	it('deletes one split', async () => {
		const { json, options } = await run({ operation: 'deleteSplit', splitId: 11 }, noContent);
		expect(options).toMatchObject({ method: 'DELETE', url: `${BASE}/transaction-journals/11` });
		expect(json).toEqual([{ deleted: true }]);
	});

	it('lists the links of a split', async () => {
		const link = {
			type: 'transaction_links',
			id: '3',
			attributes: { link_type_id: '1', inward_id: '10', outward_id: '20', notes: null },
		};
		const { json, options } = await run({ operation: 'getLinks', splitId: '10' }, () =>
			page([link]),
		);
		expect(options).toMatchObject({
			method: 'GET',
			url: `${BASE}/transaction-journals/10/links?limit=50&page=1`,
		});
		expect(json).toEqual([{ id: '3', link_type_id: '1', inward_id: '10', outward_id: '20' }]);
	});

	it('gives each input item its own request and result', async () => {
		const { context, requests } = fakeExecute({
			items: [{}, {}],
			parameters: [
				{ resource: 'transaction', operation: 'delete', transactionId: picked(7) },
				{ resource: 'transaction', operation: 'delete', transactionId: picked(8) },
			],
			reply: noContent,
		});
		const [output] = await router.call(context);
		expect(requests.map((request) => request.options.url)).toEqual([
			`${BASE}/transactions/7`,
			`${BASE}/transactions/8`,
		]);
		expect(output.map((item) => item.pairedItem)).toEqual([{ item: 0 }, { item: 1 }]);
	});
});
