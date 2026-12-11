import { describe, expect, it } from 'vitest';

import { connect, picked, servers } from './support.mjs';

// The Budget resource against real servers. Every expectation here was seen
// on Firefly III 6.4.0 and 6.7.17, which agree on all of it. The tests named
// "by itself" call the API directly: they pin what the server does with a
// request the node does not send, which is why the node does not send it.
//
// The live test files share the servers: every name here starts with "Bud ".

const TYPES = ['adjusted', 'reset', 'rollover'];
const PERIODS = ['daily', 'half_year', 'monthly', 'quarterly', 'weekly', 'yearly'];

describe.each(servers)('Budget on Firefly III $version', (server) => {
	const firefly = connect(server);
	const budget = (parameters: Record<string, unknown>) =>
		firefly.run({ resource: 'budget', ...parameters });
	const refused = (parameters: Record<string, unknown>) =>
		firefly.fail({ resource: 'budget', ...parameters });
	const stored = (id: unknown) => firefly.attributes(`budgets/${String(id)}`);

	/** Creates a budget with the node and returns its ID. */
	async function created(
		name: string,
		additionalFields: Record<string, unknown> = {},
	): Promise<string> {
		const [record] = await budget({ operation: 'create', name, additionalFields });
		expect(typeof record.id).toBe('string');
		return String(record.id);
	}

	const monthly = (amount: string, more: Record<string, unknown> = {}) => ({
		autoBudgetType: 'reset',
		autoBudgetAmount: amount,
		autoBudgetPeriod: 'monthly',
		...more,
	});

	const update = (id: string, updateFields: Record<string, unknown>) =>
		budget({ operation: 'update', budgetId: picked(id), updateFields });

	/** The auto-budget a budget has now. */
	async function autoBudget(id: string) {
		const now = await stored(id);
		return {
			type: now.auto_budget_type,
			period: now.auto_budget_period,
			amount: now.auto_budget_amount === null ? null : Number(now.auto_budget_amount),
			currency: now.currency_code,
		};
	}
	const NO_AUTO_BUDGET = { type: null, period: null, amount: null, currency: null };

	describe('Create', () => {
		it('creates a budget from a name alone', async () => {
			const [record] = await budget({ operation: 'create', name: 'Bud groceries' });
			expect(record).toMatchObject({ name: 'Bud groceries', active: true });
			expect(await autoBudget(String(record.id))).toEqual(NO_AUTO_BUDGET);
		});

		it('stores the notes and the switch', async () => {
			const id = await created('Bud paused', { active: false, notes: 'Not used this year' });
			expect(await stored(id)).toMatchObject({ active: false, notes: 'Not used this year' });
		});

		it.each(TYPES)('creates an auto-budget of the type %s', async (autoBudgetType) => {
			const id = await created(`Bud type ${autoBudgetType}`, monthly('120.50', { autoBudgetType }));
			// Without a currency the auto-budget is in the primary one.
			expect(await autoBudget(id)).toEqual({
				type: autoBudgetType,
				period: 'monthly',
				amount: 120.5,
				currency: 'EUR',
			});
		});

		it.each(PERIODS)('creates an auto-budget with the period %s', async (autoBudgetPeriod) => {
			const id = await created(
				`Bud period ${autoBudgetPeriod}`,
				monthly('10', { autoBudgetPeriod }),
			);
			expect((await autoBudget(id)).period).toBe(autoBudgetPeriod);
		});

		it('creates an auto-budget in another currency', async () => {
			const id = await created(
				'Bud dollars',
				monthly('75', { autoBudgetCurrency: picked('USD', 'code') }),
			);
			expect((await autoBudget(id)).currency).toBe('USD');
		});

		it('creates no auto-budget with the type None', async () => {
			const id = await created('Bud type none', { autoBudgetType: 'none' });
			expect(await autoBudget(id)).toEqual(NO_AUTO_BUDGET);
			// By itself, the server wants an amount with `none`, as it does on update.
			const reply = await firefly.api('POST', 'budgets', {
				name: 'Bud server type none',
				auto_budget_type: 'none',
			});
			expect(reply.status).toBe(422);
		});

		it('creates nothing with a currency the server does not know', async () => {
			for (const code of ['usd', 'XXQ']) {
				const unknown = await refused({
					operation: 'create',
					name: `Bud unknown currency ${code}`,
					additionalFields: monthly('10', { autoBudgetCurrency: picked(code, 'code') }),
				});
				expect(unknown.message).toBe(`Firefly III has no currency with the code "${code}"`);
			}
			expect(await firefly.search('searchBudgets', 'Bud unknown currency')).toEqual([]);
		});

		it('by itself, the server puts the primary currency in the place of one it does not know', async () => {
			const id = await firefly.create('budgets', {
				name: 'Bud server currency',
				auto_budget_type: 'reset',
				auto_budget_amount: '10',
				auto_budget_period: 'monthly',
				auto_budget_currency_code: 'usd',
			});
			expect((await autoBudget(id)).currency).toBe('EUR');
		});

		it('by itself, the server drops the parts of an auto-budget that come without a type', async () => {
			const id = await firefly.create('budgets', {
				name: 'Bud server no type',
				auto_budget_amount: '10',
				auto_budget_period: 'monthly',
				auto_budget_currency_code: 'USD',
			});
			expect(await autoBudget(id)).toEqual(NO_AUTO_BUDGET);

			const partial = await refused({
				operation: 'create',
				name: 'Bud no type',
				additionalFields: { autoBudgetAmount: '10' },
			});
			expect(partial.message).toBe("'Auto-Budget Type' is required with 'Auto-Budget Amount'");
		});

		it('by itself, the server rejects the half year as the specification spells it', async () => {
			const reply = await firefly.api('POST', 'budgets', {
				name: 'Bud server half-year',
				auto_budget_type: 'reset',
				auto_budget_amount: '10',
				auto_budget_period: 'half-year',
			});
			expect(reply.status).toBe(422);
		});

		it('by itself, the server ignores an order on create and on update', async () => {
			const first = await firefly.create('budgets', { name: 'Bud server order 1' });
			const second = await firefly.create('budgets', { name: 'Bud server order 2', order: 1 });
			const before = Number((await stored(second)).order);
			expect(before).toBeGreaterThan(Number((await stored(first)).order));

			const reply = await firefly.api('PUT', `budgets/${second}`, { order: 1 });
			expect(reply.status).toBe(200);
			expect((await stored(second)).order).toBe(before);
		});

		it('passes on why Firefly III refused, in its own words', async () => {
			await created('Bud taken');
			const duplicate = await refused({ operation: 'create', name: 'Bud taken' });
			expect(duplicate.httpCode).toBe('422');
			expect(duplicate.message).toContain('This name is already in use');

			const nothing = await refused({
				operation: 'create',
				name: 'Bud zero',
				additionalFields: monthly('0'),
			});
			expect(nothing.httpCode).toBe('422');
			expect(nothing.message).toContain('auto_budget_amount');
		});
	});

	describe('Get and Get Many', () => {
		it('gets one budget, simplified, raw or with selected fields', async () => {
			const id = await created('Bud read me', { notes: 'A note' });
			const get = { operation: 'get', budgetId: picked(id) };

			const [simplified] = await budget(get);
			expect(simplified).toMatchObject({ id, name: 'Bud read me', notes: 'A note' });
			expect(simplified).not.toHaveProperty('attributes');
			// Nothing is reported as spent without the two dates.
			expect(simplified).not.toHaveProperty('spent');

			const [raw] = await budget({ ...get, output: 'raw' });
			expect(raw).toMatchObject({ id, type: 'budgets', attributes: { name: 'Bud read me' } });

			const [selected] = await budget({ ...get, output: 'selectedFields', fields: 'name' });
			expect(selected).toEqual({ id, name: 'Bud read me' });
		});

		it('reports what was spent between two dates, both included', async () => {
			const id = await created('Bud spending');
			const wallet = await firefly.create('accounts', {
				name: 'Bud wallet',
				type: 'asset',
				account_role: 'defaultAsset',
			});
			await firefly.create('transactions', {
				transactions: [
					{
						type: 'withdrawal',
						date: '2012-03-10T12:00:00+00:00',
						amount: '12.50',
						description: 'Bud shopping',
						source_id: wallet,
						destination_name: 'Bud shop',
						budget_id: id,
					},
				],
			});
			const spentBetween = async (startDate: string, endDate: string) => {
				const [record] = await budget({
					operation: 'get',
					budgetId: picked(id),
					options: { startDate, endDate },
				});
				return record.spent;
			};

			expect(await spentBetween('2012-03-01', '2012-03-31')).toMatchObject([
				{ sum: '-12.50', currency_code: 'EUR' },
			]);
			expect(await spentBetween('2012-03-10', '2012-03-10')).toHaveLength(1);
			expect(await spentBetween('2012-03-01', '2012-03-10')).toHaveLength(1);
			expect(await spentBetween('2012-03-11', '2012-03-31')).toEqual([]);

			const list = await budget({
				operation: 'getAll',
				returnAll: true,
				options: { startDate: '2012-03-01T00:00:00', endDate: '2012-03-31T00:00:00' },
			});
			const listed = list.find((record) => record.id === id);
			expect(listed?.spent).toMatchObject([{ sum: '-12.50' }]);

			// By itself, the server reports nothing for one date and still answers 200.
			for (const query of ['start=2012-03-01', 'end=2012-03-31']) {
				expect((await firefly.attributes(`budgets/${id}?${query}`)).spent).toBeNull();
			}
			const oneDate = await refused({
				operation: 'get',
				budgetId: picked(id),
				options: { startDate: '2012-03-01' },
			});
			expect(oneDate.message).toBe("'Start Date' and 'End Date' must be set together");
		});

		it('lists every budget, and stops at the limit', async () => {
			await created('Bud one more');
			await created('Bud and another');
			const all = await budget({ operation: 'getAll', returnAll: true });
			expect(all.length).toBeGreaterThan(2);
			expect(all.map((record) => record.name)).toEqual(
				expect.arrayContaining(['Bud one more', 'Bud and another']),
			);

			const two = await budget({ operation: 'getAll', limit: 2 });
			expect(two).toHaveLength(2);
		});
	});

	describe('Update', () => {
		it('changes only the fields that were added', async () => {
			const id = await created('Bud before', monthly('40', { notes: 'Keep me' }));
			const [record] = await update(id, { name: 'Bud after', active: false });
			expect(record).toMatchObject({ id, name: 'Bud after', active: false });
			expect(await stored(id)).toMatchObject({
				name: 'Bud after',
				active: false,
				notes: 'Keep me',
				auto_budget_type: 'reset',
			});
		});

		it('clears the notes, and refuses to empty the name', async () => {
			const id = await created('Bud to clear', { notes: 'Some notes' });
			await update(id, { notes: '' });
			expect((await stored(id)).notes).toBeNull();

			const nameless = await refused({
				operation: 'update',
				budgetId: picked(id),
				updateFields: { name: '' },
			});
			expect(nameless.message).toBe("'Name' cannot be empty");
			// By itself, the server answers 422 to an empty name.
			for (const name of ['', null]) {
				expect((await firefly.api('PUT', `budgets/${id}`, { name })).status).toBe(422);
			}
			expect((await stored(id)).name).toBe('Bud to clear');
		});

		it('gives a budget an auto-budget, and takes it away again', async () => {
			const id = await created('Bud late auto');
			await update(id, monthly('60', { autoBudgetCurrency: picked('USD', 'code') }));
			expect(await autoBudget(id)).toEqual({
				type: 'reset',
				period: 'monthly',
				amount: 60,
				currency: 'USD',
			});

			await update(id, { autoBudgetType: 'none' });
			expect(await autoBudget(id)).toEqual(NO_AUTO_BUDGET);
			// Taking away what is not there is no error.
			await update(id, { autoBudgetType: 'none' });
			expect(await autoBudget(id)).toEqual(NO_AUTO_BUDGET);
		});

		it('changes one part of an auto-budget and keeps the others', async () => {
			const id = await created(
				'Bud part by part',
				monthly('100', { autoBudgetCurrency: picked('USD', 'code') }),
			);
			const start = { type: 'reset', period: 'monthly', amount: 100, currency: 'USD' };
			expect(await autoBudget(id)).toEqual(start);

			await update(id, { autoBudgetAmount: '250' });
			expect(await autoBudget(id)).toEqual({ ...start, amount: 250 });

			await update(id, { autoBudgetPeriod: 'weekly' });
			expect(await autoBudget(id)).toEqual({ ...start, amount: 250, period: 'weekly' });

			await update(id, { autoBudgetCurrency: picked('EUR', 'code') });
			expect(await autoBudget(id)).toEqual({
				type: 'reset',
				period: 'weekly',
				amount: 250,
				currency: 'EUR',
			});

			await update(id, { autoBudgetType: 'rollover' });
			expect(await autoBudget(id)).toEqual({
				type: 'rollover',
				period: 'weekly',
				amount: 250,
				currency: 'EUR',
			});
		});

		it.each(TYPES)('changes the auto-budget type to %s', async (autoBudgetType) => {
			const id = await created(`Bud to type ${autoBudgetType}`, monthly('10'));
			await update(id, { autoBudgetType });
			expect((await autoBudget(id)).type).toBe(autoBudgetType);
		});

		it.each(PERIODS)('changes the auto-budget period to %s', async (autoBudgetPeriod) => {
			const id = await created(`Bud to period ${autoBudgetPeriod}`, monthly('10'));
			await update(id, { autoBudgetPeriod });
			expect((await autoBudget(id)).period).toBe(autoBudgetPeriod);
		});

		it('refuses a part of an auto-budget for a budget that has none', async () => {
			const id = await created('Bud no auto');
			for (const updateFields of [
				{ autoBudgetAmount: '10' },
				{ autoBudgetType: 'reset', autoBudgetAmount: '10' },
			]) {
				const partial = await refused({ operation: 'update', budgetId: picked(id), updateFields });
				expect(partial.message).toBe(
					"'Auto-Budget Type', 'Auto-Budget Amount' and 'Auto-Budget Period' must be set together",
				);
			}
			expect(await autoBudget(id)).toEqual(NO_AUTO_BUDGET);
		});

		it('by itself, the server ignores a part of an auto-budget, or fails on it', async () => {
			const id = await firefly.create('budgets', {
				name: 'Bud server parts',
				auto_budget_type: 'reset',
				auto_budget_amount: '100',
				auto_budget_period: 'monthly',
			});
			const put = async (body: Record<string, unknown>) =>
				(await firefly.api('PUT', `budgets/${id}`, body)).status;
			const unchanged = { type: 'reset', period: 'monthly', amount: 100, currency: 'EUR' };

			// Without a type nothing changes, and the answer is 200.
			expect(await put({ auto_budget_amount: '250' })).toBe(200);
			expect(await put({ auto_budget_period: 'weekly' })).toBe(200);
			expect(await put({ auto_budget_currency_code: 'USD' })).toBe(200);
			expect(await put({ auto_budget_amount: null })).toBe(200);
			expect(await autoBudget(id)).toEqual(unchanged);

			// A type needs the amount, and None is no exception.
			expect(await put({ auto_budget_type: 'rollover' })).toBe(422);
			expect(await put({ auto_budget_type: 'none' })).toBe(422);
			expect(await put({ auto_budget_type: null })).toBe(422);
			expect(await put({ auto_budget_type: 'reset', auto_budget_period: null })).toBe(422);
			expect(await put({ auto_budget_type: 'reset', auto_budget_currency_code: null })).toBe(422);
			expect(await autoBudget(id)).toEqual(unchanged);

			// A new auto-budget without a period is an internal error.
			const plain = await firefly.create('budgets', { name: 'Bud server plain' });
			const reply = await firefly.api('PUT', `budgets/${plain}`, {
				auto_budget_type: 'reset',
				auto_budget_amount: '5',
			});
			expect(reply.status).toBe(500);
			expect(await autoBudget(plain)).toEqual(NO_AUTO_BUDGET);
		});

		it('passes on why Firefly III refused, in its own words', async () => {
			const id = await created('Bud wrong currency', monthly('10'));
			// The update endpoint checks the currency, so the node does not.
			const unknown = await refused({
				operation: 'update',
				budgetId: picked(id),
				updateFields: { autoBudgetCurrency: picked('usd', 'code') },
			});
			expect(unknown.httpCode).toBe('422');
			expect(unknown.message).toContain('auto_budget_currency_code');
		});
	});

	describe('Delete', () => {
		it('deletes a budget, and says so when there is none', async () => {
			const id = await created('Bud short-lived');
			expect(await budget({ operation: 'delete', budgetId: picked(id) })).toEqual([
				{ deleted: true },
			]);

			const gone = await refused({ operation: 'get', budgetId: picked(id) });
			expect(gone.httpCode).toBe('404');
			const again = await refused({ operation: 'delete', budgetId: picked(id) });
			expect(again.httpCode).toBe('404');
		});
	});

	describe('Pickers', () => {
		it('offer budgets', async () => {
			const id = await created('Bud pick me');
			expect(await firefly.search('searchBudgets', 'Bud pick m')).toEqual([
				{ name: 'Bud pick me', value: id },
			]);
		});
	});
});
