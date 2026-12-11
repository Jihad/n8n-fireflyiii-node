import { beforeAll, describe, expect, it } from 'vitest';

import { connect, picked, servers } from './support.mjs';

// The Bill resource against real servers. Every expectation here was seen on
// Firefly III 6.4.0 and 6.7.17; where the two differ, the test says so.

type Json = Record<string, unknown>;

describe.each(servers)('Bill on Firefly III $version', (server) => {
	const firefly = connect(server);
	const bill = (parameters: Json) => firefly.run({ resource: 'bill', ...parameters });
	const refused = (parameters: Json) => firefly.fail({ resource: 'bill', ...parameters });
	const stored = (id: unknown) => firefly.attributes(`bills/${String(id)}`);

	// Other test files use the same servers, so every name here starts with "Bill".
	let counter = 0;
	const rent = (more: Json = {}): Json => ({
		operation: 'create',
		name: `Bill rent ${++counter}`,
		amountMin: '900',
		amountMax: 950,
		date: '2026-01-15T00:00:00',
		...more,
	});

	/** Creates a bill with the node and returns its ID. */
	async function created(parameters: Json): Promise<string> {
		const [record] = await bill(parameters);
		expect(typeof record.id).toBe('string');
		return String(record.id);
	}

	describe('Create', () => {
		it('creates a monthly bill that is in use', async () => {
			const [record] = await bill(rent());
			expect(record).toMatchObject({ repeat_freq: 'monthly', active: true, skip: 0 });
			expect(Number(record.amount_min)).toBe(900);
			expect(Number(record.amount_max)).toBe(950);
			expect(String(record.date)).toContain('2026-01-15');

			// What the node guards against: Firefly III on its own creates a bill inactive.
			const bare = await firefly.create('bills', {
				name: 'Bill made without active',
				amount_min: '1',
				amount_max: '2',
				date: '2026-01-15',
				repeat_freq: 'monthly',
			});
			expect((await stored(bare)).active).toBe(false);
		});

		it.each(['half-year', 'monthly', 'quarterly', 'weekly', 'yearly'])(
			'creates a bill that is due %s',
			async (repeatFreq) => {
				const id = await created(rent({ repeatFreq }));
				expect((await stored(id)).repeat_freq).toBe(repeatFreq);
			},
		);

		it('stores every additional field', async () => {
			const id = await created(
				rent({
					additionalFields: {
						active: false,
						currency: picked('USD', 'code'),
						endDate: '2027-01-15T00:00:00',
						extensionDate: '2026-12-15T00:00:00',
						notes: 'Paid by standing order',
						objectGroup: picked('Bill housing', 'name'),
						skip: 1,
					},
				}),
			);
			const now = await stored(id);
			expect(now).toMatchObject({
				active: false,
				currency_code: 'USD',
				notes: 'Paid by standing order',
				object_group_title: 'Bill housing',
				skip: 1,
			});
			expect(String(now.end_date)).toContain('2027-01-15');
			expect(String(now.extension_date)).toContain('2026-12-15');

			// The group now exists, and the picker finds it.
			const [group] = await firefly.search('searchObjectGroups', 'Bill hous');
			expect(group).toEqual({ name: 'Bill housing', value: now.object_group_id });
		});

		it('passes on why Firefly III refused, in its own words', async () => {
			const tooLow = await refused(rent({ amountMin: '960' }));
			expect(tooLow.httpCode).toBe('422');
			expect(tooLow.message).toContain(
				'The minimum amount cannot be larger than the maximum amount',
			);

			const first = rent();
			await created(first);
			const duplicate = await refused(first);
			expect(duplicate.httpCode).toBe('422');
			expect(duplicate.message).toContain('This name is already in use');
		});

		// A budget with such a code gets the primary currency without a word. A bill does not.
		it.each(['eur', 'XXQ'])('refuses the currency %s, which it does not know', async (code) => {
			const unknown = await refused(rent({ additionalFields: { currency: picked(code, 'code') } }));
			expect(unknown.httpCode).toBe('422');
			expect(unknown.message).toContain('The selected currency code is invalid');
		});
	});

	describe('Get and Get Many', () => {
		let paid = '';
		let grouped = '';
		let group = '';

		beforeAll(async () => {
			paid = await created(rent({ name: 'Bill paid in February', amountMin: '10', amountMax: 20 }));
			grouped = await created(
				rent({
					name: 'Bill in a group',
					additionalFields: { objectGroup: picked('Bill listed group', 'name') },
				}),
			);
			group = String((await stored(grouped)).object_group_id);

			const asset = await firefly.create('accounts', {
				name: 'Bill asset',
				type: 'asset',
				account_role: 'defaultAsset',
			});
			await firefly.create('transactions', {
				transactions: [
					{
						type: 'withdrawal',
						date: '2026-02-15',
						amount: '15',
						description: 'Bill payment',
						source_id: asset,
						destination_name: 'Bill landlord',
						bill_id: paid,
					},
				],
			});
		});

		it('gets a bill, simplified, raw or with selected fields', async () => {
			const get = { operation: 'get', billId: picked(paid) };
			const [simplified] = await bill(get);
			expect(simplified).toMatchObject({ id: paid, name: 'Bill paid in February' });
			expect(simplified).not.toHaveProperty('attributes');

			const [raw] = await bill({ ...get, output: 'raw' });
			expect(raw).toMatchObject({ id: paid, attributes: { name: 'Bill paid in February' } });

			const [selected] = await bill({ ...get, output: 'selectedFields', fields: 'name' });
			expect(selected).toEqual({ id: paid, name: 'Bill paid in February' });
		});

		it('works out when a bill is due and when it was paid in a range', async () => {
			const year = { startDate: '2026-01-01', endDate: '2026-12-31' };
			const day = { startDate: '2026-02-15', endDate: '2026-02-15' };

			const unpaid = { operation: 'get', billId: picked(grouped) };
			const [plain] = await bill(unpaid);
			expect(plain.pay_dates).toEqual([]);
			const [inYear] = await bill({ ...unpaid, options: year });
			expect(inYear.pay_dates).toHaveLength(12);
			// One day: newer versions answer 422 unless the range ends at its last second.
			const [onDay] = await bill({ ...unpaid, options: day });
			expect(onDay.pay_dates).toEqual(['2026-02-15T00:00:00+00:00']);

			// A payment in the range is listed, and the bill is due again only after it.
			const wasPaid = { operation: 'get', billId: picked(paid) };
			const [paidInYear] = await bill({ ...wasPaid, options: year });
			expect(paidInYear.paid_dates).toHaveLength(1);
			expect((paidInYear.pay_dates as string[])[0]).toBe('2026-03-15T00:00:00+00:00');
			const [paidOnDay] = await bill({ ...wasPaid, options: day });
			expect(paidOnDay.paid_dates).toHaveLength(1);
		});

		it('lists all bills, up to the limit, with payment dates when asked', async () => {
			const all = await bill({ operation: 'getAll', returnAll: true });
			expect(all.map((record) => record.id)).toEqual(expect.arrayContaining([paid, grouped]));

			expect(await bill({ operation: 'getAll', limit: 2 })).toHaveLength(2);

			const dated = await bill({
				operation: 'getAll',
				returnAll: true,
				options: { startDate: '2026-01-01', endDate: '2026-03-31' },
			});
			expect(dated.find((record) => record.id === grouped)?.pay_dates).toHaveLength(3);
		});

		it('lists the bills of an object group', async () => {
			const ofGroup = { operation: 'getAll', billFilterBy: 'objectGroup' };
			const inGroup = await bill({ ...ofGroup, objectGroupId: picked(group) });
			expect(inGroup.map((record) => record.id)).toEqual([grouped]);

			const dated = await bill({
				...ofGroup,
				objectGroupId: picked(group),
				options: { startDate: '2026-01-01', endDate: '2026-03-31' },
			});
			expect(dated[0].pay_dates).toHaveLength(3);

			const unknown = await refused({ ...ofGroup, objectGroupId: picked('99999') });
			expect(unknown.httpCode).toBe('404');
		});
	});

	describe('Update', () => {
		const update = (id: string, updateFields: Json): Json => ({
			operation: 'update',
			billId: picked(id),
			updateFields,
		});

		it('changes only the fields that were added', async () => {
			const id = await created(rent({ additionalFields: { notes: 'Keep me', skip: 2 } }));
			const [record] = await bill(update(id, { amountMax: '990' }));
			expect(record.id).toBe(id);
			const now = await stored(id);
			expect(now).toMatchObject({
				notes: 'Keep me',
				skip: 2,
				repeat_freq: 'monthly',
				active: true,
			});
			expect(Number(now.amount_min)).toBe(900);
			expect(Number(now.amount_max)).toBe(990);
		});

		it('changes every field', async () => {
			const id = await created(rent());
			await bill(
				update(id, {
					name: 'Bill renamed',
					amountMin: '100',
					amountMax: '110',
					date: '2026-06-01T00:00:00',
					repeatFreq: 'half-year',
					active: false,
					currency: picked('USD', 'code'),
					endDate: '2028-06-01T00:00:00',
					extensionDate: '2028-03-01T00:00:00',
					notes: 'Moved',
					objectGroup: picked('Bill new group', 'name'),
					order: 2,
					skip: 3,
				}),
			);
			const now = await stored(id);
			expect(now).toMatchObject({
				name: 'Bill renamed',
				repeat_freq: 'half-year',
				active: false,
				currency_code: 'USD',
				notes: 'Moved',
				object_group_title: 'Bill new group',
				order: 2,
				skip: 3,
			});
			expect(Number(now.amount_min)).toBe(100);
			expect(Number(now.amount_max)).toBe(110);
			expect(String(now.date)).toContain('2026-06-01');
			expect(String(now.end_date)).toContain('2028-06-01');
			expect(String(now.extension_date)).toContain('2028-03-01');
		});

		it('takes a bill out of its object group, and puts it into one by ID', async () => {
			const id = await created(
				rent({ additionalFields: { objectGroup: picked('Bill moving group', 'name') } }),
			);
			const group = (await stored(id)).object_group_id;
			expect(typeof group).toBe('string');

			await bill(update(id, { objectGroup: picked('', 'list') }));
			expect(await stored(id)).toMatchObject({ object_group_id: null, object_group_title: null });

			// Another bill keeps the group in existence meanwhile.
			const other = await created(rent({ additionalFields: { objectGroup: picked(group) } }));
			expect((await stored(other)).object_group_title).toBe('Bill moving group');
		});

		it('removes the notes where the server allows it', async () => {
			const id = await created(rent({ additionalFields: { notes: 'Some notes' } }));
			const clear = update(id, { notes: '' });
			if (server.version.startsWith('6.4.')) {
				// 6.4.0 has no way to remove the notes of a bill, and says so.
				const error = await refused(clear);
				expect(error.httpCode).toBe('422');
				expect((await stored(id)).notes).toBe('Some notes');
			} else {
				await bill(clear);
				expect((await stored(id)).notes).toBeNull();
			}
		});

		it('refuses to empty what Firefly III cannot clear', async () => {
			const id = await created(rent({ additionalFields: { endDate: '2027-01-15T00:00:00' } }));
			const error = await refused(update(id, { endDate: '' }));
			expect(error.message).toBe("'End Date' cannot be empty");
			// What the server would have answered to the null the node did not send.
			const direct = await firefly.api('PUT', `bills/${id}`, { end_date: null });
			expect(direct.status).toBe(422);
			expect(String((await stored(id)).end_date)).toContain('2027-01-15');
		});
	});

	describe('Delete', () => {
		it('deletes a bill and keeps the transactions that paid it', async () => {
			const id = await created(rent({ amountMin: '10', amountMax: 20 }));
			const asset = await firefly.create('accounts', {
				name: 'Bill asset for delete',
				type: 'asset',
				account_role: 'defaultAsset',
			});
			const payment = await firefly.create('transactions', {
				transactions: [
					{
						type: 'withdrawal',
						date: '2026-02-15',
						amount: '15',
						description: 'Bill payment to keep',
						source_id: asset,
						destination_name: 'Bill landlord',
						bill_id: id,
					},
				],
			});

			expect(await bill({ operation: 'delete', billId: picked(id) })).toEqual([{ deleted: true }]);
			const gone = await refused({ operation: 'get', billId: picked(id) });
			expect(gone.httpCode).toBe('404');

			// The transaction is still there. It goes on naming the bill that is gone.
			const [split] = await firefly.splits(payment);
			expect(split.description).toBe('Bill payment to keep');
		});
	});
});
