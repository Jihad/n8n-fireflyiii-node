import { beforeAll, describe, expect, it } from 'vitest';

import { connect, picked, servers } from './support.mjs';

// The Category resource against real servers. Every expectation here was seen
// on Firefly III 6.4.0 and 6.7.17. The records of this file start with "Cat ".

describe.each(servers)('Category on Firefly III $version', (server) => {
	const firefly = connect(server);
	const category = (parameters: Record<string, unknown>) =>
		firefly.run({ resource: 'category', ...parameters });
	const refused = (parameters: Record<string, unknown>) =>
		firefly.fail({ resource: 'category', ...parameters });
	const stored = (id: unknown) => firefly.attributes(`categories/${String(id)}`);

	/** Creates a category with the node and returns its ID. */
	async function created(name: string, notes?: string): Promise<string> {
		const additionalFields = notes === undefined ? {} : { notes };
		const [record] = await category({ operation: 'create', name, additionalFields });
		expect(typeof record.id).toBe('string');
		return String(record.id);
	}

	/** The sum of the first currency in a list of sums, as Firefly III reports them. */
	const sumOf = (sums: unknown) =>
		Array.isArray(sums) && sums.length > 0 ? Number((sums[0] as { sum: unknown }).sum) : 0;

	let checking: string;

	beforeAll(async () => {
		checking = await firefly.create('accounts', {
			name: 'Cat Checking',
			type: 'asset',
			account_role: 'defaultAsset',
		});
	});

	/** A withdrawal of `amount` on `date`, or a deposit when the amount is negative. */
	async function booked(categoryId: string, date: string, amount: number): Promise<string> {
		const split =
			amount > 0
				? { type: 'withdrawal', source_id: checking, destination_name: 'Cat Market' }
				: { type: 'deposit', source_name: 'Cat Employer', destination_id: checking };
		return firefly.create('transactions', {
			transactions: [
				{
					...split,
					date,
					amount: String(Math.abs(amount)),
					description: `Cat booking ${date}`,
					category_id: categoryId,
				},
			],
		});
	}

	describe('Create', () => {
		it('creates a category with notes', async () => {
			const [record] = await category({
				operation: 'create',
				name: 'Cat Groceries',
				additionalFields: { notes: 'Food and drinks' },
			});
			expect(record).toMatchObject({ name: 'Cat Groceries', notes: 'Food and drinks' });
			expect(await stored(record.id)).toMatchObject({
				name: 'Cat Groceries',
				notes: 'Food and drinks',
			});
		});

		it('passes on why Firefly III refused a name that is taken', async () => {
			await created('Cat Taken');
			const duplicate = await refused({ operation: 'create', name: 'Cat Taken' });
			expect(duplicate.httpCode).toBe('422');
			expect(duplicate.message).toContain('This name is already in use');
		});
	});

	describe('Get and Get Many', () => {
		let id: string;

		beforeAll(async () => {
			id = await created('Cat Summed');
			await booked(id, '2026-03-10', 12.5);
			await booked(id, '2026-04-10', -100);
		});

		it('gets one category, simplified, raw or with selected fields', async () => {
			const get = { operation: 'get', categoryId: picked(id) };

			const [simplified] = await category(get);
			expect(simplified).toMatchObject({ id, name: 'Cat Summed' });
			// Without a range there are no sums, and Simplified drops what is null.
			expect(simplified).not.toHaveProperty('spent');

			const [raw] = await category({ ...get, output: 'raw' });
			expect(raw).toMatchObject({ id, type: 'categories', attributes: { name: 'Cat Summed' } });
			expect(raw.attributes).toMatchObject({ spent: null, earned: null });

			const [selected] = await category({ ...get, output: 'selectedFields', fields: 'name' });
			expect(selected).toEqual({ id, name: 'Cat Summed' });
		});

		it('reports what was spent and earned in a range', async () => {
			const range = (options: Record<string, unknown>) =>
				category({ operation: 'get', categoryId: picked(id), options });

			const [year] = await range({ startDate: '2026-01-01', endDate: '2026-12-31' });
			expect(sumOf(year.spent)).toBe(-12.5);
			expect(sumOf(year.earned)).toBe(100);

			const [march] = await range({ startDate: '2026-03-01', endDate: '2026-03-31' });
			expect(sumOf(march.spent)).toBe(-12.5);
			expect(march.earned).toEqual([]);

			// One day: both ends on the same day count that day.
			const [day] = await range({ startDate: '2026-03-10', endDate: '2026-03-10' });
			expect(sumOf(day.spent)).toBe(-12.5);
		});

		it('fills in the end of a range that has one, which Firefly III would ignore', async () => {
			const [from] = await category({
				operation: 'get',
				categoryId: picked(id),
				options: { startDate: '2026-04-01' },
			});
			expect(from.spent).toEqual([]);
			expect(sumOf(from.earned)).toBe(100);

			const [until] = await category({
				operation: 'get',
				categoryId: picked(id),
				options: { endDate: '2026-03-31' },
			});
			expect(sumOf(until.spent)).toBe(-12.5);
			expect(until.earned).toEqual([]);

			// What the node prevents: one end alone is ignored without a word.
			const alone = await firefly.api('GET', `categories/${id}?start=2026-04-01`);
			expect(alone.json).toMatchObject({ data: { attributes: { spent: null, earned: null } } });
		});

		it('lists every category with its sums for a range, and stops at the limit', async () => {
			await created('Cat Listed');
			const all = await category({
				operation: 'getAll',
				returnAll: true,
				options: { startDate: '2026-03-01', endDate: '2026-03-31' },
			});
			const summed = all.find((record) => record.id === id);
			expect(sumOf(summed?.spent)).toBe(-12.5);
			expect(all.find((record) => record.name === 'Cat Listed')?.spent).toEqual([]);

			const two = await category({ operation: 'getAll', limit: 2 });
			expect(two).toHaveLength(2);
		});
	});

	describe('Update', () => {
		it('renames a category and keeps its notes', async () => {
			const id = await created('Cat Before', 'Keep me');
			const [record] = await category({
				operation: 'update',
				categoryId: picked(id),
				updateFields: { name: 'Cat After' },
			});
			expect(record).toMatchObject({ id, name: 'Cat After' });
			expect(await stored(id)).toMatchObject({ name: 'Cat After', notes: 'Keep me' });
		});

		it('sets the notes, then clears them when added and left empty', async () => {
			const id = await created('Cat Notes');
			await category({
				operation: 'update',
				categoryId: picked(id),
				updateFields: { notes: 'Set' },
			});
			expect((await stored(id)).notes).toBe('Set');

			await category({ operation: 'update', categoryId: picked(id), updateFields: { notes: '' } });
			expect(await stored(id)).toMatchObject({ name: 'Cat Notes', notes: null });
		});

		it('refuses an empty name, which Firefly III answers with 422', async () => {
			const id = await created('Cat Named');
			const empty = await refused({
				operation: 'update',
				categoryId: picked(id),
				updateFields: { name: '' },
			});
			expect(empty.message).toBe("'Name' cannot be empty");

			const direct = await firefly.api('PUT', `categories/${id}`, { name: null });
			expect(direct.status).toBe(422);
			expect((await stored(id)).name).toBe('Cat Named');
		});
	});

	describe('Delete', () => {
		it('deletes a category and keeps its transactions, without a category', async () => {
			const id = await created('Cat Short-lived');
			const transaction = await booked(id, '2026-05-01', 3);
			expect(await category({ operation: 'delete', categoryId: picked(id) })).toEqual([
				{ deleted: true },
			]);

			const [split] = await firefly.splits(transaction);
			expect(split.category_id).toBeNull();

			const gone = await refused({ operation: 'get', categoryId: picked(id) });
			expect(gone.httpCode).toBe('404');
			const again = await refused({ operation: 'delete', categoryId: picked(id) });
			expect(again.httpCode).toBe('404');
		});
	});

	describe('Picker', () => {
		it('offers categories by name', async () => {
			const id = await created('Cat Pick me');
			expect(await firefly.search('searchCategories', 'Cat Pick m')).toEqual([
				{ name: 'Cat Pick me', value: id },
			]);
		});
	});
});
