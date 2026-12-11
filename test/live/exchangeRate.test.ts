import { beforeAll, describe, expect, it } from 'vitest';

import { connect, picked, servers } from './support.mjs';

// The Exchange Rate resource against real servers, which use SQLite. Every
// expectation here was seen on Firefly III 6.4.0 and 6.7.17 unless a version is
// named. This file creates the currencies T4R to T4Z, named "Cur Rate ...", and
// stores rates only between them, each test on a pair of its own. It never
// deletes a rate of a built-in currency.

/** A rate as the API lists it. */
interface Rate {
	id: string;
	from_currency_code: string;
	to_currency_code: string;
	rate: string;
	date: string;
}

describe.each(servers)('Exchange Rate on Firefly III $version', (server) => {
	const firefly = connect(server);
	const rates = (parameters: Record<string, unknown>) =>
		firefly.run({ resource: 'exchangeRate', ...parameters });
	const refused = (parameters: Record<string, unknown>) =>
		firefly.fail({ resource: 'exchangeRate', ...parameters });
	const code = (value: string) => picked(value, 'code');
	const isOld = server.version === '6.4.0';

	/** What the API lists for a pair now, oldest ID first. */
	async function pair(from: string, to: string): Promise<Rate[]> {
		const reply = await firefly.api('GET', `exchange-rates/${from}/${to}?limit=100`);
		expect(reply.status).toBe(200);
		const data = (reply.json as { data: Array<{ id: string; attributes: Rate }> }).data;
		return data
			.map((row) => ({ ...row.attributes, id: row.id }))
			.sort((a, b) => Number(a.id) - Number(b.id));
	}
	const summary = (list: Rate[]) =>
		list.map((rate) => [
			rate.from_currency_code,
			rate.to_currency_code,
			Number(rate.rate),
			rate.date.slice(0, 10),
		]);

	/** Stores a rate through the API and returns its ID. */
	const stored = (from: string, to: string, rate: string, date: string) =>
		firefly.create('exchange-rates', { from, to, rate, date });

	/** Creates a rate with the node and returns it. */
	async function created(from: string, to: string, rate: string, date: string) {
		const [record] = await rates({
			operation: 'create',
			fromCurrency: code(from),
			toCurrency: code(to),
			rate,
			date,
		});
		return record;
	}

	beforeAll(async () => {
		for (const letter of 'RSTUVWXYZ') {
			await firefly.create('currencies', {
				code: `T4${letter}`,
				name: `Cur Rate ${letter}`,
				symbol: `T4${letter}$`,
			});
		}
	});

	describe('Create', () => {
		it('stores a rate on a day and returns it', async () => {
			const record = await created('T4R', 'T4S', '1.25', '2026-05-01');
			expect(record).toMatchObject({
				from_currency_code: 'T4R',
				to_currency_code: 'T4S',
				rate: '1.25',
				date: '2026-05-01T00:00:00+00:00',
			});
			expect(await firefly.attributes(`exchange-rates/${String(record.id)}`)).toMatchObject({
				rate: '1.25',
			});
		});

		it('adds a second rate for a pair and day that has one, on SQLite', async () => {
			// The server means to replace it, but looks for it by comparing a stored
			// date and time with a date, which never matches in SQLite.
			const first = await created('T4R', 'T4T', '1.1', '2026-05-02');
			const second = await created('T4R', 'T4T', '1.2', '2026-05-02');
			expect(second.id).not.toBe(first.id);
			expect(summary(await pair('T4R', 'T4T'))).toEqual([
				['T4R', 'T4T', 1.1, '2026-05-02'],
				['T4R', 'T4T', 1.2, '2026-05-02'],
			]);
		});

		it('refuses a rate from a currency to itself, which Firefly III would store', async () => {
			const error = await refused({
				operation: 'create',
				fromCurrency: code('T4Z'),
				toCurrency: code('T4Z'),
				rate: '1',
				date: '2026-05-04',
			});
			expect(error.message).toBe("'From Currency' and 'To Currency' are both T4Z");
			expect(await pair('T4Z', 'T4Z')).toEqual([]);

			// What the node guards against.
			await stored('T4Z', 'T4Z', '1', '2026-05-04');
			expect(summary(await pair('T4Z', 'T4Z'))).toEqual([['T4Z', 'T4Z', 1, '2026-05-04']]);
			// Delete takes such a pair, so that a rate of this kind can be removed.
			await rates({
				operation: 'delete',
				exchangeRateDeleteBy: 'pair',
				fromCurrency: code('T4Z'),
				toCurrency: code('T4Z'),
			});
			expect(await pair('T4Z', 'T4Z')).toEqual([]);
		});

		it('passes on why Firefly III refused a rate', async () => {
			const lower = await refused({
				operation: 'create',
				fromCurrency: code('t4r'),
				toCurrency: code('T4S'),
				rate: '1',
				date: '2026-05-03',
			});
			expect(lower.httpCode).toBe('422');
			expect(lower.message).toContain('The selected from is invalid.');

			const zero = await refused({
				operation: 'create',
				fromCurrency: code('T4R'),
				toCurrency: code('T4S'),
				rate: '0',
				date: '2026-05-03',
			});
			expect(zero.httpCode).toBe('422');
			expect(zero.message).toContain('rate');
		});
	});

	describe('Get and Get Many', () => {
		it('gets a rate by its ID', async () => {
			const record = await created('T4U', 'T4V', '3.5', '2026-05-04');
			const [found] = await rates({ operation: 'get', exchangeRateId: String(record.id) });
			expect(found).toEqual(record);
		});

		it('lists the rates of a pair in both directions, whichever comes first', async () => {
			await stored('T4U', 'T4W', '2', '2026-05-05');
			await stored('T4W', 'T4U', '0.5', '2026-05-05');
			const forward = await rates({
				operation: 'getAll',
				exchangeRateFilterBy: 'pair',
				fromCurrency: code('T4U'),
				toCurrency: code('T4W'),
				returnAll: true,
			});
			const backward = await rates({
				operation: 'getAll',
				exchangeRateFilterBy: 'pair',
				fromCurrency: code('T4W'),
				toCurrency: code('T4U'),
				returnAll: true,
			});
			const directions = (list: Array<Record<string, unknown>>) =>
				list
					.map((rate) => `${String(rate.from_currency_code)}>${String(rate.to_currency_code)}`)
					.sort();
			expect(directions(forward)).toEqual(['T4U>T4W', 'T4W>T4U']);
			expect(directions(backward)).toEqual(directions(forward));
		});

		it('lists every rate, without those Firefly III installs itself on 6.4.0', async () => {
			const all = await rates({ operation: 'getAll', returnAll: true });
			const codes = all.map(
				(rate) => `${String(rate.from_currency_code)}>${String(rate.to_currency_code)}`,
			);
			expect(codes).toContain('T4R>T4S');
			// A fresh server holds 30 rates of its own, from EUR to other currencies.
			// 6.4.0 stores them without a user group, and its API does not see them.
			expect(codes.includes('EUR>USD')).toBe(!isOld);
			const builtIn = await firefly.api('GET', 'exchange-rates/1');
			expect(builtIn.status).toBe(isOld ? 404 : 200);
		});
	});

	describe('Update', () => {
		it('changes the rate, and the day when it was added', async () => {
			const record = await created('T4V', 'T4X', '1.5', '2026-05-06');
			const id = String(record.id);
			const [changed] = await rates({ operation: 'update', exchangeRateId: id, rate: '1.75' });
			expect(changed).toMatchObject({ id, rate: '1.75', date: '2026-05-06T00:00:00+00:00' });

			await rates({
				operation: 'update',
				exchangeRateId: id,
				rate: '1.8',
				updateFields: { date: '2026-05-07' },
			});
			expect(await firefly.attributes(`exchange-rates/${id}`)).toMatchObject({
				rate: '1.8',
				date: '2026-05-07T00:00:00+00:00',
				from_currency_code: 'T4V',
				to_currency_code: 'T4X',
			});
		});

		it('cannot clear the rate or the day, and cannot change the currencies', async () => {
			const id = await stored('T4V', 'T4Y', '2.5', '2026-05-08');
			// What the server does with each.
			expect(
				(await firefly.api('PUT', `exchange-rates/${id}`, { date: '2026-05-09' })).status,
			).toBe(422);
			expect((await firefly.api('PUT', `exchange-rates/${id}`, { rate: null })).status).toBe(422);
			expect(
				(await firefly.api('PUT', `exchange-rates/${id}`, { rate: '2.5', date: null })).status,
			).toBe(422);
			expect(
				(await firefly.api('PUT', `exchange-rates/${id}`, { rate: '2.6', from: 'T4R', to: 'T4S' }))
					.status,
			).toBe(200);
			expect(await firefly.attributes(`exchange-rates/${id}`)).toMatchObject({
				rate: '2.6',
				from_currency_code: 'T4V',
				to_currency_code: 'T4Y',
			});

			const empty = await refused({
				operation: 'update',
				exchangeRateId: id,
				rate: '2.7',
				updateFields: { date: '' },
			});
			expect(empty.message).toBe("'Date' cannot be empty");
		});
	});

	describe('Set Many', () => {
		it('stores rates to several currencies on one day', async () => {
			const records = await rates({
				operation: 'setMany',
				fromCurrency: code('T4W'),
				date: '2026-05-10',
				ratesByCurrency: {
					rates: [
						{ currency: code('T4X'), rate: '1.1' },
						{ currency: code('T4Y'), rate: 2.2 },
					],
				},
			});
			expect(records.map((rate) => [rate.to_currency_code, rate.rate, rate.date])).toEqual([
				['T4X', '1.1', '2026-05-10T00:00:00+00:00'],
				['T4Y', '2.2', '2026-05-10T00:00:00+00:00'],
			]);
			expect(summary(await pair('T4W', 'T4Y'))).toEqual([['T4W', 'T4Y', 2.2, '2026-05-10']]);
		});

		it('stores rates of one pair on several days', async () => {
			const records = await rates({
				operation: 'setMany',
				exchangeRateSetBy: 'pair',
				fromCurrency: code('T4X'),
				toCurrency: code('T4Z'),
				ratesByDate: {
					rates: [
						{ date: '2026-05-11', rate: '1.3' },
						{ date: '2026-05-12', rate: '1.4' },
					],
				},
			});
			expect(records).toHaveLength(2);
			// On SQLite the day comes with the time of the request.
			expect(summary(await pair('T4X', 'T4Z'))).toEqual([
				['T4X', 'T4Z', 1.3, '2026-05-11'],
				['T4X', 'T4Z', 1.4, '2026-05-12'],
			]);
		});
	});

	describe('Delete', () => {
		it('deletes one rate by its ID', async () => {
			const id = await stored('T4Y', 'T4Z', '4', '2026-05-13');
			const kept = await stored('T4Y', 'T4Z', '5', '2026-05-14');
			expect(await rates({ operation: 'delete', exchangeRateId: id })).toEqual([{ deleted: true }]);
			expect((await firefly.api('GET', `exchange-rates/${id}`)).status).toBe(404);
			expect((await pair('T4Y', 'T4Z')).map((rate) => rate.id)).toEqual([kept]);
			const again = await refused({ operation: 'delete', exchangeRateId: id });
			expect(again.httpCode).toBe('404');
		});

		it('deletes every rate from one currency to another, and keeps the other direction', async () => {
			await stored('T4R', 'T4U', '1', '2026-05-15');
			await stored('T4R', 'T4U', '2', '2026-05-16');
			const back = await stored('T4U', 'T4R', '0.5', '2026-05-15');
			const other = await stored('T4R', 'T4V', '3', '2026-05-15');

			expect(
				await rates({
					operation: 'delete',
					exchangeRateDeleteBy: 'pair',
					fromCurrency: code('T4R'),
					toCurrency: code('T4U'),
				}),
			).toEqual([{ deleted: true }]);
			expect((await pair('T4R', 'T4U')).map((rate) => rate.id)).toEqual([back]);
			expect((await pair('T4R', 'T4V')).map((rate) => rate.id)).toEqual([other]);
		});

		it('has no request that deletes the rate of one day', async () => {
			// Why Delete has no mode for one day.
			const day = await stored('T4S', 'T4T', '1', '2026-05-17');
			const nextDay = await stored('T4S', 'T4T', '2', '2026-05-18');

			// The path with a date deletes nothing: 204 on 6.4.0, HTTP 500 on 6.7.17.
			const byPath = await firefly.api('DELETE', 'exchange-rates/T4S/T4T/2026-05-17');
			expect(byPath.status).toBe(isOld ? 204 : 500);
			expect((await pair('T4S', 'T4T')).map((rate) => rate.id)).toEqual([day, nextDay]);

			// A date in the query is ignored: every day of the direction goes.
			const byQuery = await firefly.api('DELETE', 'exchange-rates/T4S/T4T?date=2026-05-17');
			expect(byQuery.status).toBe(204);
			expect(await pair('T4S', 'T4T')).toEqual([]);
		});
	});
});
