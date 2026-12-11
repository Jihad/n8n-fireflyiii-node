import { describe, expect, it } from 'vitest';

import { connect, picked, servers } from './support.mjs';

// The Available Budget resource against real servers. Every expectation here
// was seen on Firefly III 6.4.0 and 6.7.17; where the two differ, the test
// says so. The tests named "by itself" call the API directly: they pin what
// the server does with a request the node does not send, which is why the
// node does not send it.
//
// Firefly III makes an available budget itself, at once, when a budget limit
// is created: one for the period of the limit and its currency. So the tests
// create limits, in 1998 and 1999, where no other file puts one. The live test
// files share the servers: every name here starts with "Bud ".

describe.each(servers)('Available Budget on Firefly III $version', (server) => {
	const firefly = connect(server);
	const old = server.version.startsWith('6.4.');
	const availableBudget = (parameters: Record<string, unknown>) =>
		firefly.run({ resource: 'availableBudget', ...parameters });
	const refused = (parameters: Record<string, unknown>) =>
		firefly.fail({ resource: 'availableBudget', ...parameters });

	/** A new budget with a limit, made with the node. */
	async function limited(name: string, amount: string, startDate: string, endDate: string) {
		const budgetId = await firefly.create('budgets', { name });
		await firefly.run({
			resource: 'budgetLimit',
			operation: 'create',
			budgetId: picked(budgetId),
			amount,
			startDate,
			endDate,
		});
	}

	const many = (filters: Record<string, unknown> = {}) =>
		availableBudget({ operation: 'getAll', returnAll: true, filters });
	const day = (value: unknown) => String(value).slice(0, 10);
	const periodsOf = (records: Array<Record<string, unknown>>) =>
		records.map((record) => `${day(record.start)} to ${day(record.end)}`).sort();

	it('gets the available budget that a new budget limit brought about', async () => {
		await limited('Bud available July', '150', '1999-07-01', '1999-07-31');

		const july = await many({ startDate: '1999-07-01', endDate: '1999-07-31' });
		expect(july).toHaveLength(1);
		expect(july[0]).toMatchObject({ currency_code: 'EUR' });
		expect(Number(july[0].amount)).toBe(150);
		expect(periodsOf(july)).toEqual(['1999-07-01 to 1999-07-31']);
		expect(july[0]).not.toHaveProperty('attributes');

		const id = String(july[0].id);
		const [simplified] = await availableBudget({ operation: 'get', availableBudgetId: id });
		expect(simplified).toMatchObject({ id, currency_code: 'EUR' });
		expect(Number(simplified.amount)).toBe(150);

		const [raw] = await availableBudget({
			operation: 'get',
			availableBudgetId: id,
			output: 'raw',
		});
		expect(raw).toMatchObject({ id, type: 'available_budgets' });

		const [selected] = await availableBudget({
			operation: 'get',
			availableBudgetId: id,
			output: 'selectedFields',
			fields: 'currency_code',
		});
		expect(selected).toEqual({ id, currency_code: 'EUR' });
	});

	it('adds up the limits of a period', async () => {
		await limited('Bud available one', '100', '1999-09-01', '1999-09-30');
		await limited('Bud available two', '40.50', '1999-09-01', '1999-09-30');
		const september = await many({ startDate: '1999-09-01', endDate: '1999-09-30' });
		expect(september).toHaveLength(1);
		expect(Number(september[0].amount)).toBe(140.5);
	});

	it('lists the available budgets whose whole period lies between the two dates', async () => {
		await limited('Bud available March', '10', '1998-03-01', '1998-03-31');
		await limited('Bud available April', '20', '1998-04-01', '1998-04-30');
		await limited('Bud available May', '30', '1998-05-01', '1998-05-31');
		const march = '1998-03-01 to 1998-03-31';
		const april = '1998-04-01 to 1998-04-30';
		const may = '1998-05-01 to 1998-05-31';
		// Only these three: 6.4.0 keeps an available budget when its limits are gone.
		const in1998 = async (filters: Record<string, unknown>) =>
			periodsOf(await many(filters)).filter((period) => [march, april, may].includes(period));

		expect(await in1998({})).toEqual([march, april, may]);
		expect(await in1998({ startDate: '1998-04-01', endDate: '1998-04-30' })).toEqual([april]);
		expect(await in1998({ startDate: '1998-03-15', endDate: '1998-05-15' })).toEqual([april]);
		// One date: the periods that start on or after it, or end on or before it.
		expect(await in1998({ startDate: '1998-04-01' })).toEqual([april, may]);
		expect(await in1998({ endDate: '1998-04-30' })).toEqual([march, april]);
		expect(await in1998({ startDate: '1998-04-10', endDate: '1998-04-10' })).toEqual([]);

		const wrongWay = await refused({
			operation: 'getAll',
			filters: { startDate: '1998-04-30', endDate: '1998-04-01' },
		});
		expect(wrongWay.message).toBe("'Start Date' must not be after 'End Date'");

		const two = await availableBudget({ operation: 'getAll', limit: 2 });
		expect(two).toHaveLength(2);
	});

	it('by itself, the list wants a range with two ends, or none', async () => {
		await limited('Bud available server', '10', '1998-08-01', '1998-08-31');
		const status = async (query: string) =>
			(await firefly.api('GET', `available-budgets${query}`)).status;

		expect(await status('')).toBe(200);
		expect(await status('?start=1998-08-01&end=1998-08-31')).toBe(200);
		// 6.4.0 answers 200 to these and does not return what was asked for.
		// Newer versions refuse them.
		expect(await status('?start=1998-08-01')).toBe(old ? 200 : 422);
		expect(await status('?end=1998-08-31')).toBe(old ? 200 : 422);
		expect(await status('?start=1998-08-31&end=1998-08-01')).toBe(old ? 200 : 422);
		expect(await status('?start=1998-08-10&end=1998-08-10')).toBe(old ? 200 : 422);
		expect(await status('?start=1998-08-10&end=1998-08-10%2023:59:59')).toBe(200);
	});

	it('by itself, the server lets no one write an available budget', async () => {
		const [first] = await availableBudget({ operation: 'getAll', limit: 1 });
		const body = { amount: '5', start: '1998-10-01', end: '1998-10-31', currency_code: 'EUR' };
		expect((await firefly.api('POST', 'available-budgets', body)).status).toBe(405);
		expect((await firefly.api('PUT', `available-budgets/${String(first.id)}`, body)).status).toBe(
			405,
		);
		expect((await firefly.api('DELETE', `available-budgets/${String(first.id)}`)).status).toBe(405);
	});

	it('says so when there is no such available budget', async () => {
		const missing = await refused({ operation: 'get', availableBudgetId: '999999' });
		expect(missing.httpCode).toBe('404');
	});
});
