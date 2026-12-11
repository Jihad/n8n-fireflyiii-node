import { describe, expect, it } from 'vitest';

import { connect, picked, servers } from './support.mjs';

// The Budget Limit resource against real servers. Every expectation here was
// seen on Firefly III 6.4.0 and 6.7.17; where the two differ, the test says so.
// The tests named "by itself" call the API directly: they pin what the server
// does with a request the node does not send, which is why the node does not
// send it.
//
// The live test files share the servers: every name here starts with "Bud ",
// every test has a budget of its own, and the periods are in 2001 to 2004,
// where no other file puts a limit.

describe.each(servers)('Budget Limit on Firefly III $version', (server) => {
	const firefly = connect(server);
	const old = server.version.startsWith('6.4.');
	const budgetLimit = (parameters: Record<string, unknown>) =>
		firefly.run({ resource: 'budgetLimit', ...parameters });
	const refused = (parameters: Record<string, unknown>) =>
		firefly.fail({ resource: 'budgetLimit', ...parameters });

	const newBudget = (name: string) => firefly.create('budgets', { name });

	/** Creates a limit with the node and returns its ID. */
	async function created(
		budgetId: string,
		startDate: string,
		endDate: string,
		more: Record<string, unknown> = {},
	): Promise<string> {
		const [record] = await budgetLimit({
			operation: 'create',
			budgetId: picked(budgetId),
			amount: '100',
			startDate,
			endDate,
			...more,
		});
		expect(typeof record.id).toBe('string');
		return String(record.id);
	}

	const of = (budgetId: string, limitId: string) => ({
		budgetId: picked(budgetId),
		budgetLimitId: limitId,
	});

	/** What a limit is now: its amount as a number and its two days. */
	async function stored(budgetId: string, limitId: string) {
		const now = await firefly.attributes(`budgets/${budgetId}/limits/${limitId}`);
		return {
			amount: Number(now.amount),
			start: String(now.start).slice(0, 10),
			end: String(now.end).slice(0, 10),
			currency: now.currency_code,
			notes: now.notes ?? null,
		};
	}

	/** The IDs of the limits a budget has now. */
	async function limitsOf(budgetId: string): Promise<string[]> {
		const reply = await firefly.api('GET', `budgets/${budgetId}/limits`);
		expect(reply.status).toBe(200);
		const { data } = reply.json as { data: Array<{ id: string }> };
		return data.map((record) => record.id);
	}

	/** The status of a list request, and the IDs it returned of the limits given. */
	async function listed(path: string, among: string[]) {
		const reply = await firefly.api('GET', path);
		const data = (reply.json as { data?: Array<{ id: string }> } | undefined)?.data ?? [];
		const ids = data.map((record) => record.id).filter((id) => among.includes(id));
		return { status: reply.status, ids };
	}

	describe('Create', () => {
		it('creates a limit in the primary currency', async () => {
			const budgetId = await newBudget('Bud limit plain');
			const [record] = await budgetLimit({
				operation: 'create',
				budgetId: picked(budgetId),
				amount: 250.5,
				startDate: '2001-01-01',
				endDate: '2001-01-31',
			});
			expect(record).toMatchObject({ budget_id: budgetId, currency_code: 'EUR' });
			expect(Number(record.amount)).toBe(250.5);
			expect(record).not.toHaveProperty('attributes');
			expect(await stored(budgetId, String(record.id))).toEqual({
				amount: 250.5,
				start: '2001-01-01',
				end: '2001-01-31',
				currency: 'EUR',
				notes: null,
			});
		});

		it('stores the currency and the notes', async () => {
			const budgetId = await newBudget('Bud limit dollars');
			const id = await created(budgetId, '2001-02-01', '2001-02-28', {
				additionalFields: { currency: picked('USD', 'code'), notes: 'In dollars' },
			});
			expect(await stored(budgetId, id)).toMatchObject({ currency: 'USD', notes: 'In dollars' });
		});

		it('stores the days of the workflow, whatever its timezone', async () => {
			// The date picker of n8n gives a date-time without an offset, and an
			// expression a date-time with one. 02:00 UTC is the day before in New York.
			const budgetId = await newBudget('Bud limit days');
			const [record] = await firefly.run(
				{
					resource: 'budgetLimit',
					operation: 'create',
					budgetId: picked(budgetId),
					amount: '10',
					startDate: '2001-03-02T02:00:00.000Z',
					endDate: '2001-03-31T00:00:00',
				},
				{ timezone: 'America/New_York' },
			);
			expect(await stored(budgetId, String(record.id))).toMatchObject({
				start: '2001-03-01',
				end: '2001-03-31',
			});
		});

		it('gives one budget limits in two currencies and in overlapping periods', async () => {
			const budgetId = await newBudget('Bud limit several');
			const euros = await created(budgetId, '2001-04-01', '2001-04-30');
			const dollars = await created(budgetId, '2001-04-01', '2001-04-30', {
				additionalFields: { currency: picked('USD', 'code') },
			});
			const overlapping = await created(budgetId, '2001-04-15', '2001-05-15');
			expect((await limitsOf(budgetId)).sort()).toEqual([euros, dollars, overlapping].sort());
		});

		it('passes on why Firefly III refused, in its own words', async () => {
			const budgetId = await newBudget('Bud limit refused');
			const create = (more: Record<string, unknown>) =>
				refused({
					operation: 'create',
					budgetId: picked(budgetId),
					amount: '10',
					startDate: '2001-06-01',
					endDate: '2001-06-30',
					...more,
				});

			// A limit of one day cannot be created, nor one that ends before it starts.
			for (const endDate of ['2001-06-01', '2001-05-01']) {
				const period = await create({ endDate });
				expect(period.httpCode).toBe('422');
				expect(period.message).toContain('Firefly III rejected the data');
			}
			const nothing = await create({ amount: '0' });
			expect(nothing.httpCode).toBe('422');
			expect(nothing.message).toContain('amount');

			for (const code of ['usd', 'XXQ']) {
				const unknown = await create({ additionalFields: { currency: picked(code, 'code') } });
				expect(unknown.httpCode).toBe('422');
				expect(unknown.message).toContain('currency_code');
			}
			expect(await limitsOf(budgetId)).toEqual([]);

			const noBudget = await create({ budgetId: picked('999999') });
			expect(noBudget.httpCode).toBe('404');
		});

		it('creates no second limit for the same budget, period and currency', async () => {
			const budgetId = await newBudget('Bud limit twice');
			const first = await created(budgetId, '2001-07-01', '2001-07-31');
			const second = await refused({
				operation: 'create',
				budgetId: picked(budgetId),
				amount: '20',
				startDate: '2001-07-01',
				endDate: '2001-07-31',
			});
			// 6.4.0 reports it as an internal error, newer versions as invalid data.
			expect(second.httpCode).toBe(old ? '500' : '422');
			expect(second.message).toMatch(/already (exists|a budget limit)/i);
			expect(await limitsOf(budgetId)).toEqual([first]);
		});
	});

	describe('Get', () => {
		it('gets one limit, simplified, raw or with selected fields', async () => {
			const budgetId = await newBudget('Bud limit read me');
			const id = await created(budgetId, '2002-01-01', '2002-01-31', {
				additionalFields: { notes: 'A note' },
			});
			const get = { operation: 'get', ...of(budgetId, id) };

			const [simplified] = await budgetLimit(get);
			expect(simplified).toMatchObject({ id, budget_id: budgetId, notes: 'A note' });
			expect(String(simplified.start).slice(0, 10)).toBe('2002-01-01');
			expect(simplified).not.toHaveProperty('attributes');

			const [raw] = await budgetLimit({ ...get, output: 'raw' });
			expect(raw).toMatchObject({ id, type: 'budget_limits', attributes: { notes: 'A note' } });

			const [selected] = await budgetLimit({ ...get, output: 'selectedFields', fields: 'notes' });
			expect(selected).toEqual({ id, notes: 'A note' });
		});

		it('says so when the limit is not one of the budget', async () => {
			const budgetId = await newBudget('Bud limit owner');
			const other = await newBudget('Bud limit stranger');
			const id = await created(budgetId, '2002-02-01', '2002-02-28');

			// Firefly III reports the wrong budget as an internal error, with these words.
			for (const operation of ['get', 'delete']) {
				const wrong = await refused({ operation, ...of(other, id) });
				expect(wrong.httpCode).toBe('500');
				expect(wrong.message).toContain('does not belong to the budget');
			}
			const wrong = await refused({
				operation: 'update',
				...of(other, id),
				updateFields: { amount: '5' },
			});
			expect(wrong.httpCode).toBe('500');
			expect(await stored(budgetId, id)).toMatchObject({ amount: 100 });

			const missing = await refused({ operation: 'get', ...of(budgetId, '999999') });
			expect(missing.httpCode).toBe('404');
		});
	});

	describe('Get Many', () => {
		/** A budget with a limit for each of the first three months of 2003. */
		async function quarter(name: string) {
			const budgetId = await newBudget(name);
			const january = await created(budgetId, '2003-01-01', '2003-01-31');
			const february = await created(budgetId, '2003-02-01', '2003-02-28');
			const march = await created(budgetId, '2003-03-01', '2003-03-31');
			return { budgetId, january, february, march, all: [january, february, march] };
		}

		it('lists the limits of one budget, all of them or those of a time', async () => {
			const { budgetId, january, february, march, all } = await quarter('Bud limit quarter');
			const many = async (filters: Record<string, unknown> = {}) => {
				const records = await budgetLimit({
					operation: 'getAll',
					budgetLimitFilterBy: 'budget',
					budgetId: picked(budgetId),
					returnAll: true,
					filters,
				});
				return records.map((record) => String(record.id)).sort();
			};
			const sorted = (...ids: string[]) => [...ids].sort();

			expect(await many()).toEqual(sorted(...all));
			expect(await many({ startDate: '2003-02-01', endDate: '2003-02-28' })).toEqual([february]);
			// One date: the limits whose period reaches into the time from it, or up to it.
			expect(await many({ startDate: '2003-02-10' })).toEqual(sorted(february, march));
			expect(await many({ endDate: '2003-02-10' })).toEqual(sorted(january, february));
			expect(await many({ startDate: '2003-02-10', endDate: '2003-02-10' })).toEqual([february]);
			expect(await many({ startDate: '2003-04-01' })).toEqual([]);

			const [first] = await budgetLimit({
				operation: 'getAll',
				budgetLimitFilterBy: 'budget',
				budgetId: picked(budgetId),
				limit: 1,
			});
			expect(all).toContain(first.id);
			expect(first).toMatchObject({ budget_id: budgetId, currency_code: 'EUR' });
		});

		it('lists the limits of every budget, all of them or those of a time', async () => {
			const one = await quarter('Bud limit everything 1');
			const two = await quarter('Bud limit everything 2');
			const mine = [...one.all, ...two.all];
			const many = async (filters: Record<string, unknown> = {}) => {
				const records = await budgetLimit({ operation: 'getAll', returnAll: true, filters });
				return records
					.map((record) => String(record.id))
					.filter((id) => mine.includes(id))
					.sort();
			};
			const sorted = (...ids: string[]) => [...ids].sort();

			expect(await many()).toEqual(sorted(...mine));
			expect(await many({ startDate: '2003-02-01', endDate: '2003-02-28' })).toEqual(
				sorted(one.february, two.february),
			);
			expect(await many({ startDate: '2003-02-10' })).toEqual(
				sorted(one.february, one.march, two.february, two.march),
			);
			expect(await many({ endDate: '2003-02-10' })).toEqual(
				sorted(one.january, one.february, two.january, two.february),
			);
			expect(await many({ startDate: '2003-02-10', endDate: '2003-02-10' })).toEqual(
				sorted(one.february, two.february),
			);

			const firstTwo = await budgetLimit({ operation: 'getAll', limit: 2 });
			expect(firstTwo).toHaveLength(2);
		});

		it('by itself, the list of every budget wants a range with two ends', async () => {
			const { all, february } = await quarter('Bud limit server every');
			const list = (query: string) => listed(`budget-limits${query}`, all);

			// 6.4.0 wants the two dates. Newer versions return every limit without them.
			expect((await list('')).status).toBe(old ? 422 : 200);
			expect((await list('?start=2003-02-10')).status).toBe(422);
			expect((await list('?end=2003-02-10')).status).toBe(422);
			expect((await list('?start=2003-02-28&end=2003-02-01')).status).toBe(422);
			// Newer versions refuse one day at both ends, unless the end has a time.
			expect((await list('?start=2003-02-10&end=2003-02-10')).status).toBe(old ? 200 : 422);
			expect(await list('?start=2003-02-10&end=2003-02-10%2023:59:59')).toEqual({
				status: 200,
				ids: [february],
			});
		});

		it('by itself, the list of one budget reads one date in a way of its own', async () => {
			const { budgetId, january, february, march, all } = await quarter('Bud limit server one');
			const list = (query: string) => listed(`budgets/${budgetId}/limits${query}`, all);
			const sorted = (...ids: string[]) => [...ids].sort();

			// A start alone: the limits that start after it. An end alone: those that end before it.
			expect((await list('?start=2003-02-10')).ids).toEqual([march]);
			expect((await list('?end=2003-02-10')).ids).toEqual([january]);
			// Both: the limits whose period overlaps the range, as on the other list.
			expect((await list('?start=2003-02-10&end=2003-02-20')).ids).toEqual([february]);
			expect((await list('?start=2003-01-15&end=2003-03-15')).ids.sort()).toEqual(sorted(...all));
		});
	});

	describe('Update', () => {
		const update = (budgetId: string, id: string, updateFields: Record<string, unknown>) =>
			budgetLimit({ operation: 'update', ...of(budgetId, id), updateFields });

		it('changes only the fields that were added', async () => {
			const budgetId = await newBudget('Bud limit before');
			const id = await created(budgetId, '2004-01-01', '2004-01-31', {
				additionalFields: { notes: 'Keep me' },
			});
			const [record] = await update(budgetId, id, { amount: '300.25' });
			expect(record).toMatchObject({ id, budget_id: budgetId });
			expect(await stored(budgetId, id)).toEqual({
				amount: 300.25,
				start: '2004-01-01',
				end: '2004-01-31',
				currency: 'EUR',
				notes: 'Keep me',
			});
		});

		it('changes the period, the currency and the notes, and clears the notes', async () => {
			const budgetId = await newBudget('Bud limit moved');
			const id = await created(budgetId, '2004-02-01', '2004-02-29');
			await update(budgetId, id, {
				startDate: '2004-03-01',
				endDate: '2004-03-31',
				currency: picked('USD', 'code'),
				notes: 'Moved to March',
			});
			expect(await stored(budgetId, id)).toEqual({
				amount: 100,
				start: '2004-03-01',
				end: '2004-03-31',
				currency: 'USD',
				notes: 'Moved to March',
			});

			await update(budgetId, id, { notes: '' });
			expect((await stored(budgetId, id)).notes).toBeNull();
		});

		it('changes one of the two dates, down to a period of one day', async () => {
			const budgetId = await newBudget('Bud limit one date');
			const id = await created(budgetId, '2004-04-01', '2004-04-30');

			await update(budgetId, id, { startDate: '2004-04-10' });
			expect(await stored(budgetId, id)).toMatchObject({ start: '2004-04-10', end: '2004-04-30' });
			await update(budgetId, id, { endDate: '2004-04-20T00:00:00' });
			expect(await stored(budgetId, id)).toMatchObject({ start: '2004-04-10', end: '2004-04-20' });
			// One day is a period the update takes, though the create does not.
			await update(budgetId, id, { startDate: '2004-04-20' });
			expect(await stored(budgetId, id)).toMatchObject({ start: '2004-04-20', end: '2004-04-20' });
		});

		it('changes nothing when one date would cross the other', async () => {
			const budgetId = await newBudget('Bud limit crossing');
			const id = await created(budgetId, '2004-05-01', '2004-05-31');

			const late = await refused({
				operation: 'update',
				...of(budgetId, id),
				updateFields: { startDate: '2004-06-15', amount: '5' },
			});
			expect(late.message).toBe("'Start Date' must not be after 'End Date'");
			expect(late.description).toBe(
				'The limit would start on 2004-06-15 and end on 2004-05-31. Nothing was changed.',
			);
			const early = await refused({
				operation: 'update',
				...of(budgetId, id),
				updateFields: { endDate: '2004-04-15' },
			});
			expect(early.message).toBe("'Start Date' must not be after 'End Date'");
			expect(await stored(budgetId, id)).toMatchObject({
				amount: 100,
				start: '2004-05-01',
				end: '2004-05-31',
			});
		});

		it('by itself, the server stores one date that crosses the other, and fails', async () => {
			const budgetId = await newBudget('Bud limit server crossed');
			const path = `budgets/${budgetId}/limits`;
			const id = await firefly.create(path, {
				amount: '10',
				start: '2004-07-01',
				end: '2004-07-31',
			});
			try {
				// Both dates are checked against each other. One date is not.
				const both = await firefly.api('PUT', `${path}/${id}`, {
					start: '2004-08-15',
					end: '2004-07-31',
				});
				expect(both.status).toBe(422);

				const one = await firefly.api('PUT', `${path}/${id}`, { start: '2004-08-15' });
				expect(one.status).toBe(500);
				expect(await stored(budgetId, id)).toMatchObject({
					start: '2004-08-15',
					end: '2004-07-31',
				});
			} finally {
				// A limit that ends before it starts makes the server fail on other
				// limits of its currency, so it must not stay.
				await firefly.api('DELETE', `${path}/${id}`);
				await firefly.api('DELETE', `budgets/${budgetId}`);
			}
			const after = await newBudget('Bud limit server after');
			await created(after, '2004-07-01', '2004-08-31');
		});

		it('by itself, the server takes an empty amount for zero, and no empty date or currency', async () => {
			const budgetId = await newBudget('Bud limit server empty');
			const id = await created(budgetId, '2004-09-01', '2004-09-30');
			const put = async (body: Record<string, unknown>) =>
				(await firefly.api('PUT', `budgets/${budgetId}/limits/${id}`, body)).status;

			for (const empty of [null, '']) {
				expect(await put({ start: empty })).toBe(422);
				expect(await put({ end: empty })).toBe(422);
				expect(await put({ currency_code: empty })).toBe(422);
			}
			expect(await put({ amount: '0' })).toBe(422);
			expect(await stored(budgetId, id)).toMatchObject({
				amount: 100,
				start: '2004-09-01',
				end: '2004-09-30',
				currency: 'EUR',
			});

			// An amount of zero is refused, and an empty one is stored as zero.
			expect(await put({ amount: null })).toBe(200);
			expect((await stored(budgetId, id)).amount).toBe(0);

			const empty = await refused({
				operation: 'update',
				...of(budgetId, id),
				updateFields: { amount: '' },
			});
			expect(empty.message).toBe("'Amount' cannot be empty");
		});

		it('passes on why Firefly III refused, in its own words', async () => {
			const budgetId = await newBudget('Bud limit wrong currency');
			const id = await created(budgetId, '2004-10-01', '2004-10-31');
			const unknown = await refused({
				operation: 'update',
				...of(budgetId, id),
				updateFields: { currency: picked('usd', 'code') },
			});
			expect(unknown.httpCode).toBe('422');
			expect(unknown.message).toContain('currency_code');
		});
	});

	describe('Delete', () => {
		it('deletes a limit, and says so when there is none', async () => {
			const budgetId = await newBudget('Bud limit short-lived');
			const id = await created(budgetId, '2004-11-01', '2004-11-30');
			expect(await budgetLimit({ operation: 'delete', ...of(budgetId, id) })).toEqual([
				{ deleted: true },
			]);
			expect(await limitsOf(budgetId)).toEqual([]);

			const again = await refused({ operation: 'delete', ...of(budgetId, id) });
			expect(again.httpCode).toBe('404');
		});
	});
});
