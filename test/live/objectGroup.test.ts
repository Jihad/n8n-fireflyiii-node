import { describe, expect, it } from 'vitest';

import { connect, picked, servers } from './support.mjs';

// The Object Group resource against real servers. Every expectation here was
// seen on Firefly III 6.4.0 and 6.7.17; where the two differ, the test says so.

type Json = Record<string, unknown>;

describe.each(servers)('Object Group on Firefly III $version', (server) => {
	const firefly = connect(server);
	const group = (parameters: Json) => firefly.run({ resource: 'objectGroup', ...parameters });
	const refused = (parameters: Json) => firefly.fail({ resource: 'objectGroup', ...parameters });
	const stored = (id: unknown) => firefly.attributes(`object-groups/${String(id)}`);

	// Other test files use the same servers, so every name here starts with "Grp".
	let counter = 0;

	/** Creates a bill in the group of that title, which Firefly III creates when it is new. */
	async function billIn(title: string): Promise<string> {
		return await firefly.create('bills', {
			name: `Grp bill ${++counter}`,
			amount_min: '1',
			amount_max: '2',
			date: '2026-01-15',
			repeat_freq: 'monthly',
			object_group_title: title,
		});
	}

	/** Creates a piggy bank in the group of that title. */
	async function piggyBankIn(title: string): Promise<string> {
		const account = await firefly.create('accounts', {
			name: `Grp savings ${++counter}`,
			type: 'asset',
			account_role: 'savingAsset',
		});
		return await firefly.create('piggy-banks', {
			name: `Grp piggy bank ${++counter}`,
			accounts: [{ account_id: account }],
			transaction_currency_code: 'EUR',
			target_amount: '100',
			start_date: '2026-01-01',
			object_group_title: title,
		});
	}

	/** A new group with one bill in it. Returns the ID of the group and of the bill. */
	async function created(title: string): Promise<{ id: string; bill: string }> {
		const bill = await billIn(title);
		const id = (await firefly.attributes(`bills/${bill}`)).object_group_id;
		expect(typeof id).toBe('string');
		return { id: String(id), bill };
	}

	const titles = async () =>
		(await group({ operation: 'getAll', returnAll: true })).map((record) => record.title);

	describe('Get and Get Many', () => {
		it('gets a group, simplified, raw or with selected fields', async () => {
			const { id } = await created('Grp housing');
			const get = { operation: 'get', objectGroupId: picked(id) };

			const [simplified] = await group(get);
			expect(simplified).toMatchObject({ id, title: 'Grp housing' });
			expect(typeof simplified.order).toBe('number');
			expect(simplified).not.toHaveProperty('attributes');

			const [raw] = await group({ ...get, output: 'raw' });
			expect(raw).toMatchObject({ id, attributes: { title: 'Grp housing' } });

			const [selected] = await group({ ...get, output: 'selectedFields', fields: 'title' });
			expect(selected).toEqual({ id, title: 'Grp housing' });

			const unknown = await refused({ operation: 'get', objectGroupId: picked('99999') });
			expect(unknown.httpCode).toBe('404');
		});

		it('lists the groups, up to the limit, and the picker finds them', async () => {
			await created('Grp listed one');
			await created('Grp listed two');
			expect(await titles()).toEqual(expect.arrayContaining(['Grp listed one', 'Grp listed two']));
			expect(await group({ operation: 'getAll', limit: 1 })).toHaveLength(1);

			const found = await firefly.search('searchObjectGroups', 'Grp listed');
			expect(found.map((row) => row.name).sort()).toEqual(['Grp listed one', 'Grp listed two']);
		});

		// The audit said that a group without members is deleted. The API never
		// does that: Firefly III removes empty groups when its own web pages for
		// bills, piggy banks or object groups are opened.
		it('still lists and returns a group that has lost its last member', async () => {
			const { id, bill } = await created('Grp emptied');
			await firefly.api('PUT', `bills/${bill}`, { object_group_id: null });

			expect(await titles()).toContain('Grp emptied');
			expect((await stored(id)).title).toBe('Grp emptied');
			// It can be renamed, and deleted with the node.
			await group({
				operation: 'update',
				objectGroupId: picked(id),
				updateFields: { title: 'Grp emptied, renamed' },
			});
			expect(await group({ operation: 'delete', objectGroupId: picked(id) })).toEqual([
				{ deleted: true },
			]);
			expect(await titles()).not.toContain('Grp emptied, renamed');
		});
	});

	describe('Update', () => {
		const update = (id: string, updateFields: Json): Json => ({
			operation: 'update',
			objectGroupId: picked(id),
			updateFields,
		});

		it('changes the title and leaves the members where they are', async () => {
			const { id, bill } = await created('Grp before');
			const [record] = await group(update(id, { title: 'Grp after' }));
			expect(record).toMatchObject({ id, title: 'Grp after' });
			expect((await firefly.attributes(`bills/${bill}`)).object_group_title).toBe('Grp after');
		});

		it('moves a group to the front', async () => {
			await created('Grp ahead');
			const { id } = await created('Grp moved');
			expect((await stored(id)).order).toBeGreaterThan(1);

			const [record] = await group(update(id, { order: 1 }));
			expect(record.order).toBe(1);
			expect((await stored(id)).order).toBe(1);
			const all = await group({ operation: 'getAll', returnAll: true });
			expect(all[0]).toMatchObject({ id, order: 1 });
		});

		it('passes on why Firefly III refused, in its own words', async () => {
			await created('Grp taken');
			const { id } = await created('Grp wants a taken title');
			const duplicate = await refused(update(id, { title: 'Grp taken' }));
			expect(duplicate.httpCode).toBe('422');
			expect(duplicate.message).toContain('The group name must be unique');
		});

		it('refuses to empty the title, which Firefly III cannot do', async () => {
			const { id } = await created('Grp keeps its title');
			const error = await refused(update(id, { title: '' }));
			expect(error.message).toBe("'Title' cannot be empty");
			// What the server would have answered to the null the node did not send.
			const direct = await firefly.api('PUT', `object-groups/${id}`, { title: null });
			expect(direct.status).toBe(422);
			expect((await stored(id)).title).toBe('Grp keeps its title');
		});
	});

	describe('Delete', () => {
		it('deletes a group and keeps its bills and piggy banks, in no group', async () => {
			const { id, bill } = await created('Grp to delete');
			const other = await billIn('Grp to delete');
			const piggyBank = await piggyBankIn('Grp to delete');
			expect((await firefly.attributes(`piggy-banks/${piggyBank}`)).object_group_id).toBe(id);

			expect(await group({ operation: 'delete', objectGroupId: picked(id) })).toEqual([
				{ deleted: true },
			]);
			const gone = await refused({ operation: 'get', objectGroupId: picked(id) });
			expect(gone.httpCode).toBe('404');

			for (const kept of [bill, other]) {
				expect(await firefly.attributes(`bills/${kept}`)).toMatchObject({
					object_group_id: null,
					object_group_title: null,
				});
			}
			expect(await firefly.attributes(`piggy-banks/${piggyBank}`)).toMatchObject({
				object_group_id: null,
				object_group_title: null,
			});
			// The list of bills still works. See the next test for why it might not.
			expect((await firefly.api('GET', 'bills?limit=1')).status).toBe(200);
		});

		// What the node guards against by taking the bills out of the group first.
		it('is needed because 6.4.0 breaks the bills of a group that is deleted directly', async () => {
			const { id, bill } = await created('Grp deleted directly');
			try {
				expect((await firefly.api('DELETE', `object-groups/${id}`)).status).toBe(204);
				const one = await firefly.api('GET', `bills/${bill}`);
				const all = await firefly.api('GET', 'bills?limit=1');
				if (server.version.startsWith('6.4.')) {
					// The bill still points at the group, and every reading of it fails.
					expect([one.status, all.status]).toEqual([500, 500]);
				} else {
					expect([one.status, all.status]).toEqual([200, 200]);
				}
			} finally {
				// Taking the bill out of the group repairs it. Other test files list bills.
				await firefly.api('PUT', `bills/${bill}`, { object_group_id: null });
			}
			expect((await firefly.api('GET', 'bills?limit=1')).status).toBe(200);
			expect((await firefly.attributes(`bills/${bill}`)).object_group_id).toBeNull();
		});
	});
});
