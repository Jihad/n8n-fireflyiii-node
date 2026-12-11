import { beforeAll, describe, expect, it } from 'vitest';

import { connect, picked, servers } from './support.mjs';

// The Recurrence resource against real servers. Every expectation here was
// seen on Firefly III 6.4.0 and 6.7.17; where the two differ, the test says so.

type Json = Record<string, unknown>;

// Far enough ahead that no run of these tests reaches it. 7 January 2030 is a Monday.
const FIRST = '2030-01-07';
const MONDAY = '2030-01-14';
const TUESDAY = '2030-01-15';

describe.each(servers)('Recurrence on Firefly III $version', (server) => {
	const firefly = connect(server);
	const old = server.version.startsWith('6.4.');
	const recurrence = (parameters: Json) => firefly.run({ resource: 'recurrence', ...parameters });
	const refused = (parameters: Json) => firefly.fail({ resource: 'recurrence', ...parameters });
	const stored = (id: unknown) => firefly.attributes(`recurrences/${String(id)}`);
	const transactionsOf = async (id: unknown) => (await stored(id)).transactions as Json[];

	// Other test files use the same servers, so every name here starts with "Rec".
	const ids: Record<string, string> = {};
	beforeAll(async () => {
		const account = (name: string, body: Json) => firefly.create('accounts', { name, ...body });
		ids.checking = await account('Rec checking', { type: 'asset', account_role: 'defaultAsset' });
		ids.savings = await account('Rec savings', { type: 'asset', account_role: 'savingAsset' });
		ids.landlord = await account('Rec landlord', { type: 'expense' });
		ids.employer = await account('Rec employer', { type: 'revenue' });
		ids.loan = await account('Rec loan', {
			type: 'liabilities',
			liability_type: 'loan',
			liability_direction: 'credit',
			interest: '1',
			interest_period: 'monthly',
		});
		ids.budget = await firefly.create('budgets', { name: 'Rec budget' });
		ids.category = await firefly.create('categories', { name: 'Rec category' });
		ids.bill = await firefly.create('bills', {
			name: 'Rec bill',
			amount_min: '1',
			amount_max: '100',
			date: '2026-01-01',
			repeat_freq: 'monthly',
		});
		// 6.4.0 wants the account in both places; newer versions read the list.
		ids.piggyBank = await firefly.create('piggy-banks', {
			name: 'Rec piggy bank',
			account_id: ids.checking,
			accounts: [{ account_id: ids.checking }],
			start_date: '2026-01-01',
			target_amount: '500',
			transaction_currency_code: 'EUR',
		});
	});

	let counter = 0;
	const rent = (more: Json = {}): Json => ({
		amount: '10',
		description: 'Rec rent',
		source: picked(ids.checking),
		destination: picked(ids.landlord),
		...more,
	});
	const weekly = (weekday = '1', more: Json = {}): Json => ({
		repetitionType: 'weekly',
		weekday,
		skip: 0,
		weekend: 1,
		...more,
	});
	const create = (more: Json = {}): Json => ({
		operation: 'create',
		recurrenceType: 'withdrawal',
		title: `Rec rent ${++counter}`,
		firstDate: FIRST,
		repetitions: { repetition: [weekly()] },
		transactions: { transaction: [rent()] },
		...more,
	});

	/** Creates a recurrence with the node and returns its ID. */
	async function created(parameters: Json): Promise<string> {
		const [record] = await recurrence(parameters);
		expect(typeof record.id).toBe('string');
		return String(record.id);
	}

	/** Triggers a recurrence for a day and returns the splits of what it created. */
	async function trigger(id: string, date = MONDAY): Promise<Json[]> {
		return recurrence({
			operation: 'trigger',
			recurrenceId: picked(id),
			date,
			options: { splitOut: true },
		});
	}

	describe('Create', () => {
		it('creates a recurrence without end, which Firefly III alone would refuse', async () => {
			const id = await created(create());
			const now = await stored(id);
			expect(now).toMatchObject({
				type: 'withdrawal',
				repeat_until: null,
				nr_of_repetitions: null,
				active: true,
				apply_rules: true,
			});
			expect(String(now.first_date)).toContain(FIRST);

			// Neither key: 422. That is what version 1 of the node sent.
			const direct = await firefly.api('POST', 'recurrences', {
				type: 'withdrawal',
				title: 'Rec made without an end',
				first_date: FIRST,
				repetitions: [{ type: 'weekly', moment: '1' }],
				transactions: [
					{ amount: '1', description: 'x', source_id: ids.checking, destination_id: ids.landlord },
				],
			});
			expect(direct.status).toBe(422);
		});

		it('ends after a number of transactions or on a day, never both', async () => {
			const counted = await created(create({ additionalFields: { nrOfRepetitions: 3 } }));
			expect(await stored(counted)).toMatchObject({ nr_of_repetitions: 3, repeat_until: null });

			const dated = await created(create({ additionalFields: { repeatUntil: '2031-06-30' } }));
			const until = await stored(dated);
			expect(until.nr_of_repetitions).toBeNull();
			expect(String(until.repeat_until)).toContain('2031-06-30');

			const both = await refused(
				create({ additionalFields: { nrOfRepetitions: 3, repeatUntil: '2031-06-30' } }),
			);
			expect(both.message).toBe("Set either 'Repeat Until' or 'Number of Repetitions', not both");
		});

		it.each([
			['withdrawal', 'checking', 'landlord'],
			['withdrawal', 'loan', 'landlord'],
			['deposit', 'employer', 'checking'],
			['deposit', 'employer', 'loan'],
			['transfer', 'checking', 'savings'],
		])('creates a %s from %s to %s', async (recurrenceType, from, to) => {
			const id = await created(
				create({
					recurrenceType,
					transactions: {
						transaction: [rent({ source: picked(ids[from]), destination: picked(ids[to]) })],
					},
				}),
			);
			const [transaction] = await transactionsOf(id);
			expect(transaction).toMatchObject({ source_id: ids[from], destination_id: ids[to] });
			expect((await stored(id)).type).toBe(recurrenceType);
		});

		it('passes on why Firefly III refused, as for a transfer to a liability', async () => {
			// A transaction may transfer to a liability; a recurrence may not.
			const error = await refused(
				create({
					recurrenceType: 'transfer',
					transactions: {
						transaction: [rent({ source: picked(ids.checking), destination: picked(ids.loan) })],
					},
				}),
			);
			expect(error.httpCode).toBe('422');
			expect(error.message).toContain('Could not find a valid destination account');
		});

		it.each([
			[{ repetitionType: 'daily' }, 'daily', ''],
			[weekly('7'), 'weekly', '7'],
			[{ repetitionType: 'ndom', weekOfMonth: '2', weekday: '3' }, 'ndom', '2,3'],
			[{ repetitionType: 'monthly', dayOfMonth: 31 }, 'monthly', '31'],
			[{ repetitionType: 'yearly', dayOfYear: '2026-03-15' }, 'yearly', '2026-03-15'],
		])('stores a repetition %j', async (repetition, type, moment) => {
			const id = await created(
				create({ repetitions: { repetition: [{ ...repetition, skip: 2, weekend: 4 }] } }),
			);
			const [stored_] = (await stored(id)).repetitions as Json[];
			expect(stored_).toMatchObject({ type, moment, skip: 2, weekend: 4 });
			expect((stored_.occurrences as string[]).length).toBeGreaterThan(0);
		});

		it('stores several repetitions and transactions', async () => {
			const id = await created(
				create({
					repetitions: {
						repetition: [weekly('1'), { repetitionType: 'monthly', dayOfMonth: 15 }],
					},
					transactions: {
						transaction: [rent(), rent({ description: 'Rec service charge', amount: '5' })],
					},
				}),
			);
			const now = await stored(id);
			expect((now.repetitions as Json[]).map((entry) => [entry.type, entry.moment])).toEqual([
				['weekly', '1'],
				['monthly', '15'],
			]);
			expect((now.transactions as Json[]).map((entry) => entry.description)).toEqual([
				'Rec rent',
				'Rec service charge',
			]);
			// Both become splits of the one transaction a day creates.
			const splits = await trigger(id);
			expect(splits.map((split) => split.description).sort()).toEqual([
				'Rec rent',
				'Rec service charge',
			]);
		});

		it('stores every optional field of a transaction', async () => {
			const id = await created(
				create({
					additionalFields: {
						active: true,
						applyRules: false,
						description: 'Rec about the rent',
						notes: 'Rec notes',
					},
					transactions: {
						transaction: [
							rent({
								additionalFields: {
									bill: picked(ids.bill),
									budget: picked(ids.budget),
									category: picked(ids.category),
									foreignAmount: '12.5',
									foreignCurrency: picked('USD', 'code'),
									piggyBank: picked(ids.piggyBank),
									tags: 'Rec home, Rec rent',
								},
							}),
						],
					},
				}),
			);
			const now = await stored(id);
			expect(now).toMatchObject({
				apply_rules: false,
				description: 'Rec about the rent',
				notes: 'Rec notes',
			});
			const [transaction] = now.transactions as Json[];
			expect(transaction).toMatchObject({ foreign_currency_code: 'USD' });
			expect(Number(transaction.foreign_amount)).toBe(12.5);
			if (old) {
				// 6.4.0 stores them, but leaves them out of what it returns.
				expect(transaction).toMatchObject({ budget_id: null, category_id: null, tags: [] });
			} else {
				expect(transaction).toMatchObject({
					subscription_id: ids.bill,
					budget_id: ids.budget,
					category_id: ids.category,
					piggy_bank_id: ids.piggyBank,
					tags: ['Rec home', 'Rec rent'],
				});
			}
			// The transaction it creates has them on every version.
			const [split] = await trigger(id);
			expect(split).toMatchObject({
				bill_id: ids.bill,
				budget_id: ids.budget,
				category_id: ids.category,
				foreign_currency_code: 'USD',
				tags: ['Rec home', 'Rec rent'],
			});
		});

		it('takes dates from expressions', async () => {
			const year = new Date().getUTCFullYear() + 5;
			const id = await created(
				create({
					firstDate: '={{ $today.plus({ years: 5 }) }}',
					additionalFields: { repeatUntil: '={{ $now.plus({ years: 6 }) }}' },
					repetitions: { repetition: [{ repetitionType: 'yearly', dayOfYear: '={{ $now }}' }] },
				}),
			);
			const now = await stored(id);
			expect(String(now.first_date).slice(0, 4)).toBe(String(year));
			expect(String(now.repeat_until).slice(0, 4)).toBe(String(year + 1));
		});
	});

	describe('Get and Get Many', () => {
		let id = '';
		beforeAll(async () => {
			id = await created(create({ title: 'Rec listed' }));
		});

		it('gets a recurrence, simplified, raw or with selected fields', async () => {
			const get = { operation: 'get', recurrenceId: picked(id) };
			const [simplified] = await recurrence(get);
			expect(simplified).toMatchObject({ id, title: 'Rec listed', type: 'withdrawal' });
			expect(simplified).not.toHaveProperty('nr_of_repetitions');
			const [repetition] = simplified.repetitions as Json[];
			expect((repetition.occurrences as string[])[0]).toContain(FIRST);

			const [raw] = await recurrence({ ...get, output: 'raw' });
			expect(raw).toMatchObject({ id, attributes: { title: 'Rec listed' } });

			const [selected] = await recurrence({ ...get, output: 'selectedFields', fields: 'title' });
			expect(selected).toEqual({ id, title: 'Rec listed' });

			const unknown = await refused({ operation: 'get', recurrenceId: picked('99999') });
			expect(unknown.httpCode).toBe('404');
		});

		it('lists all recurrences, up to the limit', async () => {
			const all = await recurrence({ operation: 'getAll', returnAll: true });
			expect(all.map((record) => record.id)).toContain(id);
			expect(await recurrence({ operation: 'getAll', limit: 2 })).toHaveLength(2);
		});

		it('finds a recurrence in the picker', async () => {
			const found = await firefly.search('searchRecurrences', 'Rec listed');
			expect(found).toContainEqual({ name: 'Rec listed', value: id });
		});
	});

	describe('Update', () => {
		const update = (id: string, more: Json): Json => ({
			operation: 'update',
			recurrenceId: picked(id),
			...more,
		});
		const changed = (transactionId: unknown, fields: Json, more: Json = {}) => ({
			transactionId: String(transactionId),
			remove: false,
			fields,
			...more,
		});
		const withExtras = () =>
			rent({
				additionalFields: {
					budget: picked(ids.budget),
					category: picked(ids.category),
					tags: 'Rec kept',
					foreignAmount: '3',
					foreignCurrency: picked('USD', 'code'),
				},
			});

		it('changes the title alone and keeps every transaction with all its fields', async () => {
			const id = await created(
				create({ transactions: { transaction: [withExtras(), rent({ description: 'Rec fee' })] } }),
			);
			const before = await stored(id);
			const [record] = await recurrence(update(id, { updateFields: { title: 'Rec renamed' } }));
			expect(record).toMatchObject({ id, title: 'Rec renamed' });

			const after = await stored(id);
			expect(after.transactions).toEqual(before.transactions);
			expect(after.repetitions).toEqual(before.repetitions);
			// What Firefly III does with a title alone: it wants the transactions too.
			const direct = await firefly.api('PUT', `recurrences/${id}`, { title: 'Rec direct' });
			expect(direct.status).toBe(422);

			const splits = await trigger(id);
			expect(splits.find((split) => split.description === 'Rec rent')).toMatchObject({
				budget_id: ids.budget,
				category_id: ids.category,
				tags: ['Rec kept'],
				foreign_currency_code: 'USD',
			});
		});

		it('changes the amount of one transaction alone', async () => {
			const id = await created(
				create({ transactions: { transaction: [withExtras(), rent({ description: 'Rec fee' })] } }),
			);
			const [first, second] = await transactionsOf(id);
			await recurrence(
				update(id, { updateTransactions: { transaction: [changed(second.id, { amount: '7' })] } }),
			);
			const [firstAfter, secondAfter] = await transactionsOf(id);
			expect(firstAfter).toEqual(first);
			expect(secondAfter.id).toBe(second.id);
			expect(Number(secondAfter.amount)).toBe(7);
			expect(secondAfter.description).toBe('Rec fee');
		});

		it('changes the source account alone', async () => {
			const id = await created(create({ transactions: { transaction: [withExtras()] } }));
			const [before] = await transactionsOf(id);
			await recurrence(
				update(id, {
					updateTransactions: {
						transaction: [changed(before.id, { source: picked(ids.loan) })],
					},
				}),
			);
			const [after] = await transactionsOf(id);
			expect(after).toMatchObject({
				id: before.id,
				source_id: ids.loan,
				destination_id: ids.landlord,
				description: 'Rec rent',
			});
			const [split] = await trigger(id);
			expect(split).toMatchObject({
				source_id: ids.loan,
				budget_id: ids.budget,
				tags: ['Rec kept'],
			});
		});

		it('adds a transaction and removes another', async () => {
			const id = await created(create());
			const [only] = await transactionsOf(id);
			await recurrence(
				update(id, {
					updateTransactions: {
						transaction: [changed('', rent({ description: 'Rec added', amount: '2' }))],
					},
				}),
			);
			const both = await transactionsOf(id);
			expect(both.map((entry) => entry.description)).toEqual(['Rec rent', 'Rec added']);

			await recurrence(
				update(id, {
					updateTransactions: { transaction: [changed(only.id, {}, { remove: true })] },
				}),
			);
			expect((await transactionsOf(id)).map((entry) => entry.description)).toEqual(['Rec added']);

			const last = await refused(
				update(id, {
					updateTransactions: { transaction: [changed(both[1].id, {}, { remove: true })] },
				}),
			);
			expect(last.message).toBe('A recurrence needs at least one transaction');
		});

		it('clears the fields of a transaction that can be cleared', async () => {
			const id = await created(
				create({
					transactions: {
						transaction: [
							rent({
								additionalFields: {
									bill: picked(ids.bill),
									budget: picked(ids.budget),
									category: picked(ids.category),
									piggyBank: picked(ids.piggyBank),
									foreignAmount: '3',
									foreignCurrency: picked('USD', 'code'),
								},
							}),
						],
					},
				}),
			);
			const [before] = await transactionsOf(id);
			const empty = picked('', 'list');
			await recurrence(
				update(id, {
					updateTransactions: {
						transaction: [
							changed(before.id, {
								bill: empty,
								budget: empty,
								category: empty,
								piggyBank: empty,
								foreignAmount: '',
							}),
						],
					},
				}),
			);
			const [after] = await transactionsOf(id);
			// Null removes the foreign amount; its currency stays recorded.
			expect(after.foreign_amount === null || after.foreign_amount === '').toBe(true);
			// Simplified output leaves out what is null.
			const [split] = await trigger(id);
			for (const key of ['budget_id', 'category_id', 'bill_id', 'foreign_amount']) {
				expect(split, key).not.toHaveProperty(key);
			}
			if (!old) {
				expect(after).toMatchObject({
					budget_id: null,
					category_id: null,
					subscription_id: null,
					piggy_bank_id: null,
				});
			}
		});

		it('removes the tags where the server allows it', async () => {
			const id = await created(
				create({
					transactions: { transaction: [rent({ additionalFields: { tags: 'Rec gone' } })] },
				}),
			);
			const [before] = await transactionsOf(id);
			const clear = update(id, {
				updateTransactions: { transaction: [changed(before.id, { tags: '' })] },
			});
			if (old) {
				// 6.4.0 refuses an empty list, and ignores null.
				const error = await refused(clear);
				expect(error.httpCode).toBe('422');
				const [split] = await trigger(id);
				expect(split.tags).toEqual(['Rec gone']);
			} else {
				await recurrence(clear);
				const [after] = await transactionsOf(id);
				expect(after.tags).toEqual([]);
			}
		});

		it('changes a foreign amount alone, sending its currency again', async () => {
			const id = await created(create({ transactions: { transaction: [withExtras()] } }));
			const [before] = await transactionsOf(id);
			await recurrence(
				update(id, {
					updateTransactions: { transaction: [changed(before.id, { foreignAmount: '4' })] },
				}),
			);
			const [after] = await transactionsOf(id);
			expect(Number(after.foreign_amount)).toBe(4);
			expect(after.foreign_currency_code).toBe('USD');
			// Without its currency Firefly III refuses the amount.
			const direct = await firefly.api('PUT', `recurrences/${id}`, {
				transactions: [{ id: before.id, foreign_amount: '5' }],
			});
			expect(direct.status).toBe(422);
		});

		it('wants the currency again for a foreign amount that follows a removed one', async () => {
			const id = await created(create({ transactions: { transaction: [withExtras()] } }));
			const [before] = await transactionsOf(id);
			const change = (fields: Json) =>
				update(id, { updateTransactions: { transaction: [changed(before.id, fields)] } });

			await recurrence(change({ foreignAmount: '' }));
			const [cleared] = await transactionsOf(id);
			// Firefly III keeps the currency of the amount it removed.
			expect(cleared).toMatchObject({ foreign_amount: '', foreign_currency_code: 'USD' });

			// The node does not bring that currency back, so the server asks for one.
			const error = await refused(change({ foreignAmount: '6' }));
			expect(error.httpCode).toBe('422');
			expect(error.message).toContain('invalid without currency information');

			await recurrence(change({ foreignAmount: '6', foreignCurrency: picked('USD', 'code') }));
			const [after] = await transactionsOf(id);
			expect(Number(after.foreign_amount)).toBe(6);
			expect(after.foreign_currency_code).toBe('USD');
		});

		it('refuses to empty what Firefly III cannot clear', async () => {
			const id = await created(create({ additionalFields: { description: 'Rec kept' } }));
			const [before] = await transactionsOf(id);
			for (const [fields, message] of [
				[{ title: '' }, "'Title' cannot be empty"],
				[{ description: '' }, "'Description' cannot be empty"],
				[{ firstDate: '' }, "'First Date' cannot be empty"],
			] as const) {
				expect((await refused(update(id, { updateFields: fields }))).message).toBe(message);
			}
			const currency = await refused(
				update(id, {
					updateTransactions: {
						transaction: [changed(before.id, { currency: picked('', 'code') })],
					},
				}),
			);
			expect(currency.message).toBe("'Currency' cannot be empty");
			// What the server answers to the nulls the node did not send.
			for (const body of [{ title: null }, { description: null }, { first_date: null }]) {
				const direct = await firefly.api('PUT', `recurrences/${id}`, {
					...body,
					transactions: [{ id: before.id }],
				});
				expect(direct.status, JSON.stringify(body)).toBe(422);
			}
			expect((await stored(id)).description).toBe('Rec kept');
		});

		it('changes and clears the fields of the recurrence itself', async () => {
			const id = await created(create({ additionalFields: { notes: 'Rec notes' } }));
			await recurrence(
				update(id, {
					updateFields: {
						active: false,
						applyRules: false,
						description: 'Rec described',
						firstDate: '2030-02-04',
						notes: '',
					},
				}),
			);
			const now = await stored(id);
			expect(now).toMatchObject({
				active: false,
				apply_rules: false,
				description: 'Rec described',
				notes: null,
			});
			expect(String(now.first_date)).toContain('2030-02-04');
		});

		it('switches between the ends of a recurrence, and makes it endless', async () => {
			const id = await created(create({ additionalFields: { nrOfRepetitions: 3 } }));
			await recurrence(update(id, { updateFields: { repeatUntil: '2031-01-31' } }));
			let now = await stored(id);
			expect(now.nr_of_repetitions).toBeNull();
			expect(String(now.repeat_until)).toContain('2031-01-31');

			await recurrence(update(id, { updateFields: { nrOfRepetitions: 4 } }));
			now = await stored(id);
			expect(now).toMatchObject({ nr_of_repetitions: 4, repeat_until: null });

			// Repeat Until left empty sends null, which removes both ends.
			await recurrence(update(id, { updateFields: { repeatUntil: '' } }));
			expect(await stored(id)).toMatchObject({ nr_of_repetitions: null, repeat_until: null });

			// One end cleared next to the other one set: the node sends only the one that is set.
			await recurrence(update(id, { updateFields: { repeatUntil: '2031-01-31' } }));
			await recurrence(update(id, { updateFields: { repeatUntil: '', nrOfRepetitions: 5 } }));
			expect(await stored(id)).toMatchObject({ nr_of_repetitions: 5, repeat_until: null });
		});

		describe('repetitions', () => {
			it('replaces the only repetition', async () => {
				const id = await created(create());
				await recurrence(
					update(id, { updateRepetitions: { repetition: [weekly('3', { skip: 1, weekend: 2 })] } }),
				);
				const [repetition] = (await stored(id)).repetitions as Json[];
				expect(repetition).toMatchObject({ type: 'weekly', moment: '3', skip: 1, weekend: 2 });
			});

			it('takes another monthly day on newer versions only', async () => {
				const id = await created(create());
				const later = update(id, {
					updateRepetitions: { repetition: [{ repetitionType: 'monthly', dayOfMonth: 21 }] },
				});
				if (old) {
					// 6.4.0 checks the moment of an update as a number up to 10.
					const error = await refused(later);
					expect(error.httpCode).toBe('422');
					expect(error.message).toContain('may not be greater than 10');
				} else {
					await recurrence(later);
					const [repetition] = (await stored(id)).repetitions as Json[];
					expect(repetition).toMatchObject({ type: 'monthly', moment: '21' });
				}
			});

			it('replaces several when their number changes, and refuses to change one of them', async () => {
				const id = await created(
					create({ repetitions: { repetition: [weekly('1'), weekly('2')] } }),
				);
				const transactions = await transactionsOf(id);

				const same = update(id, { updateRepetitions: { repetition: [weekly('1'), weekly('4')] } });
				const error = await refused(same);
				expect(error.message).toContain('cannot change the repetitions of a recurrence that has 2');
				// What the server does with it.
				const direct = await firefly.api('PUT', `recurrences/${id}`, {
					repetitions: [
						{ type: 'weekly', moment: '1' },
						{ type: 'weekly', moment: '4' },
					],
					transactions: [{ id: transactions[0].id }],
				});
				expect(direct.status).toBe(500);

				await recurrence(
					update(id, {
						updateRepetitions: { repetition: [weekly('1'), weekly('4'), weekly('5')] },
					}),
				);
				const now = await stored(id);
				expect((now.repetitions as Json[]).map((entry) => entry.moment)).toEqual(['1', '4', '5']);
				expect(now.transactions).toEqual(transactions);
			});
		});
	});

	describe('Trigger', () => {
		it('creates the transaction of a day once, dated today', async () => {
			const id = await created(create({ title: 'Rec triggered' }));
			const [transaction] = await recurrence({
				operation: 'trigger',
				recurrenceId: picked(id),
				date: MONDAY,
			});
			const [split] = transaction.transactions as Json[];
			expect(split).toMatchObject({
				type: 'withdrawal',
				description: 'Rec rent',
				recurrence_id: id,
				source_id: ids.checking,
				destination_id: ids.landlord,
			});
			expect(String(split.date)).not.toContain(MONDAY);

			// The same day again, a day it is not due, a day before it starts: nothing.
			for (const date of [MONDAY, TUESDAY, '2029-12-31']) {
				expect(await trigger(id, date), date).toEqual([]);
			}
		});

		it('creates nothing for an inactive recurrence', async () => {
			const id = await created(create({ additionalFields: { active: false } }));
			expect(await trigger(id)).toEqual([]);
		});

		it('takes the day from an expression', async () => {
			// Daily, from today: today is due.
			const id = await created(
				create({
					firstDate: '={{ $today }}',
					repetitions: { repetition: [{ repetitionType: 'daily' }] },
				}),
			);
			const splits = await trigger(id, '={{ $today.plus({ days: 1 }) }}');
			expect(splits).toHaveLength(1);
			expect(splits[0]).toMatchObject({ transaction_id: expect.any(String), recurrence_id: id });
		});

		it('needs a date, which Firefly III would answer with 422 or 500', async () => {
			const id = await created(create());
			const error = await refused({ operation: 'trigger', recurrenceId: picked(id), date: '' });
			expect(error.message).toBe("'Date' is required");
			const direct = await firefly.api('POST', `recurrences/${id}/trigger`);
			expect(direct.status).toBe(old ? 422 : 500);
		});
	});

	describe('Delete', () => {
		it('deletes a recurrence and keeps the transactions it created', async () => {
			const id = await created(create());
			const [split] = await trigger(id);

			expect(await recurrence({ operation: 'delete', recurrenceId: picked(id) })).toEqual([
				{ deleted: true },
			]);
			const gone = await refused({ operation: 'get', recurrenceId: picked(id) });
			expect(gone.httpCode).toBe('404');

			const [kept] = await firefly.splits(split.transaction_id);
			expect(kept).toMatchObject({ description: 'Rec rent', recurrence_id: id });
		});
	});
});
