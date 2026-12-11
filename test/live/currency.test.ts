import { describe, expect, it } from 'vitest';

import { connect, picked, servers } from './support.mjs';

// The Currency resource against real servers. Every expectation here was seen
// on Firefly III 6.4.0 and 6.7.17 unless a version is named. The currencies of
// this file have codes from T4A to T4K and names that start with "Cur ". The
// other files expect EUR to be the primary currency, so a test that changes it
// puts it back before it ends.

describe.each(servers)('Currency on Firefly III $version', (server) => {
	const firefly = connect(server);
	const currency = (parameters: Record<string, unknown>) =>
		firefly.run({ resource: 'currency', ...parameters });
	const refused = (parameters: Record<string, unknown>) =>
		firefly.fail({ resource: 'currency', ...parameters });
	const stored = (code: string) => firefly.attributes(`currencies/${code}`);
	const code = (value: string) => picked(value, 'code');
	const isOld = server.version === '6.4.0';

	/** Creates a currency with the node; its name and symbol follow from the code. */
	async function created(newCode: string, additionalFields: Record<string, unknown> = {}) {
		const [record] = await currency({
			operation: 'create',
			code: newCode,
			name: `Cur ${newCode}`,
			symbol: `${newCode}$`,
			additionalFields,
		});
		return record;
	}

	const update = (target: string, updateFields: Record<string, unknown>) =>
		currency({ operation: 'update', currencyCode: code(target), updateFields });

	let restores = 0;

	/**
	 * Makes EUR the primary currency again. On 6.4.0 that also takes EUR out of
	 * the currency picker, as every change of a currency does, and an account in
	 * EUR puts it back: the files after this one search for it.
	 */
	async function restoreEuro() {
		const reply = await firefly.api('POST', 'currencies/EUR/primary');
		expect(reply.status).toBe(200);
		expect((await stored('EUR')).primary).toBe(true);
		restores += 1;
		await firefly.create('accounts', {
			name: `Cur Euro ${restores}`,
			type: 'asset',
			account_role: 'defaultAsset',
			currency_code: 'EUR',
		});
	}

	describe('Create', () => {
		it('creates a currency with every field', async () => {
			const record = await created('T4A', { decimalPlaces: 3, enabled: false });
			expect(record).toMatchObject({
				code: 'T4A',
				name: 'Cur T4A',
				symbol: 'T4A$',
				decimal_places: 3,
				enabled: false,
				primary: false,
			});
			expect(await stored('T4A')).toMatchObject({ decimal_places: 3, enabled: false });
		});

		it('gives a new currency 0 decimal places and enables it, unless told otherwise', async () => {
			expect(await created('T4B')).toMatchObject({ decimal_places: 0, enabled: true });
		});

		it('keeps the case of a code, and finds a currency only in that case', async () => {
			expect(await created('t4c')).toMatchObject({ code: 't4c' });
			expect((await refused({ operation: 'get', currencyCode: code('T4C') })).httpCode).toBe('404');
			expect(
				(
					await refused({
						operation: 'update',
						currencyCode: code('T4C'),
						updateFields: { name: 'Cur x' },
					})
				).httpCode,
			).toBe('404');
			expect((await refused({ operation: 'delete', currencyCode: code('T4C') })).httpCode).toBe(
				'404',
			);
		});

		it('passes on why Firefly III refused a code', async () => {
			const short = await refused({
				operation: 'create',
				code: 'T4',
				name: 'Cur T4',
				symbol: 'T4',
			});
			expect(short.httpCode).toBe('422');
			expect(short.message).toContain('The code must be at least 3 characters.');

			const taken = await refused({
				operation: 'create',
				code: 'EUR',
				name: 'Cur E',
				symbol: 'E$',
			});
			expect(taken.httpCode).toBe('422');
		});

		it('makes a new currency the primary one only through `default`', async () => {
			// What the specification names `primary` is ignored on create.
			expect(
				await firefly.create('currencies', {
					code: 'T4D',
					name: 'Cur T4D',
					symbol: 'T4D$',
					primary: true,
				}),
			).toBeTruthy();
			expect((await stored('T4D')).primary).toBe(false);
			expect((await stored('EUR')).primary).toBe(true);

			try {
				const record = await created('T4E', { primary: true });
				expect(record).toMatchObject({ code: 'T4E', primary: true });
				expect((await stored('EUR')).primary).toBe(false);
			} finally {
				await restoreEuro();
			}
		});
	});

	describe('Get and Get Many', () => {
		it('gets a currency by its code, or the primary currency', async () => {
			const [euro] = await currency({ operation: 'get', currencyCode: code('EUR') });
			expect(euro).toMatchObject({ code: 'EUR', name: 'Euro', primary: true });

			const [primary] = await currency({ operation: 'get', currencyChoice: 'primary' });
			// Without the time of the last change: another test file may touch the
			// currency between the two reads.
			expect({ ...primary, updated_at: null }).toEqual({ ...euro, updated_at: null });

			const [selected] = await currency({
				operation: 'get',
				currencyCode: code('EUR'),
				output: 'selectedFields',
				fields: 'code',
			});
			expect(selected).toEqual({ id: euro.id, code: 'EUR' });
		});

		it('lists enabled and disabled currencies alike', async () => {
			const all = await currency({ operation: 'getAll', returnAll: true });
			const codes = all.map((record) => record.code);
			expect(codes).toEqual(expect.arrayContaining(['EUR', 'T4A', 'T4B']));
			// T4A was created disabled. Other files may enable built-in ones such as USD.
			expect(all.find((record) => record.code === 'T4A')).toMatchObject({ enabled: false });
			expect(all.find((record) => record.code === 'EUR')).toMatchObject({ enabled: true });

			expect(await currency({ operation: 'getAll', limit: 2 })).toHaveLength(2);
		});
	});

	describe('Update', () => {
		it('changes each field and reads it back', async () => {
			await created('T4F');
			expect(await update('T4F', { name: 'Cur T4F renamed' })).toMatchObject([
				{ name: 'Cur T4F renamed' },
			]);
			await update('T4F', { symbol: 'F4$', decimalPlaces: 4 });
			await update('T4F', { enabled: false });
			expect(await stored('T4F')).toMatchObject({
				name: 'Cur T4F renamed',
				symbol: 'F4$',
				decimal_places: 4,
				enabled: false,
			});
			await update('T4F', { enabled: true, decimalPlaces: 0 });
			expect(await stored('T4F')).toMatchObject({ enabled: true, decimal_places: 0 });

			// The code too: the currency is then found under the new one only.
			await update('T4F', { code: 'T4G' });
			expect(await stored('T4G')).toMatchObject({ name: 'Cur T4F renamed' });
			expect((await firefly.api('GET', 'currencies/T4F')).status).toBe(404);
		});

		it('cannot clear a field, because Firefly III answers 422 to an empty one', async () => {
			for (const [key, value] of [
				['name', null],
				['name', ''],
				['symbol', ''],
				['code', null],
				['decimal_places', null],
			] as const) {
				const reply = await firefly.api('PUT', 'currencies/T4G', { [key]: value });
				expect(reply.status, `${key}: ${String(value)}`).toBe(422);
			}
			for (const field of ['name', 'symbol', 'code']) {
				const failure = await refused({
					operation: 'update',
					currencyCode: code('T4G'),
					updateFields: { [field]: '' },
				});
				expect(failure.message).toMatch(/cannot be empty$/);
			}
			expect(await stored('T4G')).toMatchObject({ name: 'Cur T4F renamed', symbol: 'F4$' });
		});

		it('explains why Firefly III will not disable the primary currency', async () => {
			// The server answers 409 with an empty list and no message.
			expect(await firefly.api('PUT', 'currencies/EUR', { enabled: false })).toMatchObject({
				status: 409,
				json: [],
			});
			const failure = await refused({
				operation: 'update',
				currencyCode: code('EUR'),
				updateFields: { enabled: false },
			});
			expect(failure).toMatchObject({
				message: 'Firefly III refused to disable the currency (HTTP 409)',
				httpCode: '409',
			});
			expect(await stored('EUR')).toMatchObject({ enabled: true, primary: true });
		});

		it('makes another currency the primary one, and the old one stops being it', async () => {
			await created('T4H');
			// What the specification names `primary` is ignored on update as well.
			expect((await firefly.api('PUT', 'currencies/T4H', { primary: true })).status).toBe(200);
			expect((await stored('T4H')).primary).toBe(false);

			try {
				const [record] = await update('T4H', { primary: true });
				expect(record).toMatchObject({ code: 'T4H', primary: true });
				expect(await stored('EUR')).toMatchObject({ primary: false, enabled: true });

				// `default: false` changes nothing, so the node refuses it.
				expect((await firefly.api('PUT', 'currencies/T4H', { default: false })).status).toBe(200);
				expect((await stored('T4H')).primary).toBe(true);
				const failure = await refused({
					operation: 'update',
					currencyCode: code('T4H'),
					updateFields: { primary: false },
				});
				expect(failure.message).toBe("'Primary' can only be turned on");
			} finally {
				await restoreEuro();
			}
			expect((await stored('T4H')).primary).toBe(false);
		});

		it('refuses a primary currency that is disabled, which Firefly III would enable', async () => {
			await created('T4I', { enabled: false });
			try {
				// What the server does with it.
				expect(
					(await firefly.api('PUT', 'currencies/T4I', { default: true, enabled: false })).status,
				).toBe(200);
				expect(await stored('T4I')).toMatchObject({ primary: true, enabled: true });
			} finally {
				await restoreEuro();
			}
			const failure = await refused({
				operation: 'update',
				currencyCode: code('T4I'),
				updateFields: { primary: true, enabled: false },
			});
			expect(failure.message).toBe('A currency cannot be the primary one and disabled');
		});

		it('offers new and updated currencies in the picker on 6.7.17 only', async () => {
			await created('T4J');
			const offered = async (name: string) =>
				(await firefly.search('searchCurrencies', name)).map((found) => found.value);
			// 6.4.0 searches only the currencies with a flag that every create and
			// every update clears. 6.7.17 searches another list.
			expect(await offered('Cur T4J')).toEqual(isOld ? [] : ['T4J']);
			await update('T4J', { name: 'Cur T4J' });
			expect(await offered('Cur T4J')).toEqual(isOld ? [] : ['T4J']);
			// The tests above made other currencies the primary one, and put EUR back
			// into the picker for the files that run after this one.
			expect(await offered('Euro')).toContain('EUR');
		});
	});

	describe('Delete', () => {
		it('deletes a currency', async () => {
			await created('T4K');
			expect(await currency({ operation: 'delete', currencyCode: code('T4K') })).toEqual([
				{ deleted: true },
			]);
			expect((await firefly.api('GET', 'currencies/T4K')).status).toBe(404);
			const again = await refused({ operation: 'delete', currencyCode: code('T4K') });
			expect(again.httpCode).toBe('404');
		});

		it('does not delete the primary currency', async () => {
			// The server's answer, without the rates the node looks for first.
			const reply = await firefly.api('DELETE', 'currencies/EUR');
			expect(reply.status).toBe(422);
			expect(JSON.stringify(reply.json)).toContain('200006: Currency in use.');

			const failure = await refused({ operation: 'delete', currencyCode: code('EUR') });
			if (isOld) {
				// 6.4.0 does not list the rates it installs, so the server refuses.
				expect(failure.httpCode).toBe('422');
				expect(failure.message).toContain('Currency in use');
			} else {
				// 6.7.17 lists them: rates from EUR to other built-in currencies.
				expect(failure.message).toMatch(/^The currency EUR has \d+ exchange rates/);
			}
			expect((await stored('EUR')).primary).toBe(true);
		});

		it('refuses a currency that has exchange rates, and deletes it once they are gone', async () => {
			const rate = await firefly.create('exchange-rates', {
				from: 'T4B',
				to: 't4c',
				rate: '2',
				date: '2026-02-01',
			});
			const failure = await refused({ operation: 'delete', currencyCode: code('t4c') });
			expect(failure.message).toBe('The currency t4c has 1 exchange rate, so it was not deleted');
			expect((await firefly.api('GET', 'currencies/t4c')).status).toBe(200);

			expect((await firefly.api('DELETE', `exchange-rates/${rate}`)).status).toBe(204);
			expect(await currency({ operation: 'delete', currencyCode: code('t4c') })).toEqual([
				{ deleted: true },
			]);
			// The list of rates still works: no rate names a currency that is gone.
			expect((await firefly.api('GET', 'exchange-rates')).status).toBe(200);
		});
	});
});
