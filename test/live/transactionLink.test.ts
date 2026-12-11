import { beforeAll, describe, expect, it } from 'vitest';

import { connect, picked, servers } from './support.mjs';

// The Transaction Link resource against real servers, which use SQLite. Every
// expectation here was seen on Firefly III 6.4.0 and 6.7.17 unless a version is
// named. The records of this file are named "Lnk ...". Each test links
// transactions of its own: two journals can be linked only once.

/** A link as the API returns it. */
interface Link {
	id: string;
	link_type_id: string;
	inward_id: string;
	outward_id: string;
	notes: string | null;
}

/** A transaction made for a test: its ID and the IDs of its splits, in the order they were created in. */
interface Made {
	id: string;
	journals: string[];
}

describe.each(servers)('Transaction Link on Firefly III $version', (server) => {
	const firefly = connect(server);
	const links = (parameters: Record<string, unknown>) =>
		firefly.run({ resource: 'transactionLink', ...parameters });
	const refused = (parameters: Record<string, unknown>) =>
		firefly.fail({ resource: 'transactionLink', ...parameters });
	const isOld = server.version === '6.4.0';

	let account: string;
	let made = 0;
	let ownType: string;

	/** A new withdrawal with as many splits as asked. */
	async function transaction(splits = 1): Promise<Made> {
		made += 1;
		const title = `Lnk transaction ${made}`;
		const id = await firefly.create('transactions', {
			apply_rules: false,
			...(splits > 1 ? { group_title: title } : {}),
			transactions: Array.from({ length: splits }, (_entry, index) => ({
				type: 'withdrawal',
				date: '2026-06-01',
				amount: '3',
				description: `${title} split ${index + 1}`,
				source_id: account,
				destination_name: 'Lnk Shop',
			})),
		});
		// The API returns the splits in another order than they were created in.
		const journals = (await firefly.splits(id))
			.map((split) => String(split.transaction_journal_id))
			.sort((a, b) => Number(a) - Number(b));
		return { id, journals };
	}

	/** A link as the API has it now, or the status it answers with. */
	async function stored(id: unknown): Promise<Link | number> {
		const reply = await firefly.api('GET', `transaction-links/${String(id)}`);
		if (reply.status !== 200) return reply.status;
		const data = (reply.json as { data: { id: string; attributes: Link } }).data;
		const { link_type_id, inward_id, outward_id, notes } = data.attributes;
		return { id: data.id, link_type_id, inward_id, outward_id, notes };
	}

	/** Creates a link with the node and returns it. */
	async function created(
		inward: Made,
		outward: Made,
		type = '2',
		additionalFields: Record<string, unknown> = {},
	) {
		const [record] = await links({
			operation: 'create',
			linkType: picked(type),
			inwardTransaction: picked(inward.id),
			outwardTransaction: picked(outward.id),
			additionalFields,
		});
		return record;
	}

	/** The IDs of the links Get Many returns for a transaction. */
	async function linksOf(target: Made): Promise<string[]> {
		const records = await links({
			operation: 'getAll',
			transactionLinkFilterBy: 'transaction',
			transactionId: picked(target.id),
			returnAll: true,
		});
		return records.map((record) => String(record.id)).sort((a, b) => Number(a) - Number(b));
	}

	beforeAll(async () => {
		account = await firefly.create('accounts', {
			name: 'Lnk Checking',
			type: 'asset',
			account_role: 'defaultAsset',
		});
		ownType = await firefly.create('link-types', {
			name: 'Lnk Settles',
			inward: 'is settled by',
			outward: 'settles',
		});
	});

	describe('Link Type picker', () => {
		it('lists the types the server comes with and those a user added', async () => {
			const found = await firefly.search('searchLinkTypes');
			expect(found).toEqual(
				expect.arrayContaining([
					{ name: 'Related: inward relates to outward', value: '1' },
					{ name: 'Refund: inward (partially) refunds outward', value: '2' },
					{ name: 'Paid: inward (partially) pays for outward', value: '3' },
					{ name: 'Reimbursement: inward (partially) reimburses outward', value: '4' },
					{ name: 'Lnk Settles: inward settles outward', value: ownType },
				]),
			);
			expect(await firefly.search('searchLinkTypes', 'settles')).toEqual([
				{ name: 'Lnk Settles: inward settles outward', value: ownType },
			]);
		});
	});

	describe('Create', () => {
		it('links the journals of two transactions, and returns the link', async () => {
			const [purchase, refund] = [await transaction(), await transaction()];
			const record = await created(purchase, refund, '2', { notes: 'Lnk returned' });
			expect(record).toMatchObject({
				link_type_id: '2',
				inward_id: purchase.journals[0],
				outward_id: refund.journals[0],
				notes: 'Lnk returned',
			});
			expect(await stored(record.id)).toEqual({
				id: record.id,
				link_type_id: '2',
				inward_id: purchase.journals[0],
				outward_id: refund.journals[0],
				notes: 'Lnk returned',
			});
		});

		it('takes a transaction on either side, in one link and the next', async () => {
			const [first, middle, last] = [await transaction(), await transaction(), await transaction()];
			const asInward = await created(middle, last, '1');
			const asOutward = await created(first, middle, '1');
			expect(asInward).toMatchObject({ inward_id: middle.journals[0] });
			expect(asOutward).toMatchObject({ outward_id: middle.journals[0] });
			expect(await linksOf(middle)).toEqual([String(asInward.id), String(asOutward.id)]);
		});

		it('takes a link type a user added', async () => {
			const [a, b] = [await transaction(), await transaction()];
			const record = await created(a, b, ownType);
			expect(record).toMatchObject({ link_type_id: ownType });
		});

		it('passes on the refusal of a second link between the same journals, either way', async () => {
			const [a, b] = [await transaction(), await transaction()];
			await created(a, b);
			for (const [inward, outward] of [
				[a, b],
				[b, a],
			]) {
				const error = await refused({
					operation: 'create',
					linkType: picked('1'),
					inwardTransaction: picked(inward.id),
					outwardTransaction: picked(outward.id),
				});
				expect(error.httpCode).toBe('422');
				expect(error.message).toContain('Already have a link between inward and outward');
			}
			expect(await linksOf(a)).toHaveLength(1);
		});

		it('passes on the refusal of a transaction linked to itself', async () => {
			const alone = await transaction();
			const error = await refused({
				operation: 'create',
				linkType: picked('1'),
				inwardTransaction: picked(alone.id),
				outwardTransaction: picked(alone.id),
			});
			expect(error.httpCode).toBe('422');
			expect(error.message).toContain('The inward id and outward id must be different');
			expect(await linksOf(alone)).toEqual([]);
		});

		it('passes on the refusal of a link type that does not exist', async () => {
			const [a, b] = [await transaction(), await transaction()];
			const error = await refused({
				operation: 'create',
				linkType: picked('999'),
				inwardTransaction: picked(a.id),
				outwardTransaction: picked(b.id),
			});
			expect(error.httpCode).toBe('422');
			expect(error.message).toContain('The selected link type id is invalid');
		});

		describe('a transaction with two splits', () => {
			it('links the split that was created first without the option, and the one named with it', async () => {
				const split = await transaction(2);
				const [one, two] = [await transaction(), await transaction()];
				const first = await created(split, one);
				expect(first).toMatchObject({ inward_id: split.journals[0] });
				const second = await created(one, split, '1', { outwardSplitId: split.journals[1] });
				expect(second).toMatchObject({ inward_id: one.journals[0], outward_id: split.journals[1] });
				// The other split's journal is free: it can be linked to `one` once more.
				const third = await created(split, two, '3', { inwardSplitId: split.journals[1] });
				expect(third).toMatchObject({ inward_id: split.journals[1] });
				expect(await linksOf(split)).toEqual(
					[first.id, second.id, third.id].map(String).sort((a, b) => Number(a) - Number(b)),
				);
			});

			it('refuses a journal that is not one of the transaction, and links nothing', async () => {
				const split = await transaction(2);
				const other = await transaction();
				const error = await refused({
					operation: 'create',
					linkType: picked('1'),
					inwardTransaction: picked(split.id),
					outwardTransaction: picked(other.id),
					additionalFields: { inwardSplitId: other.journals[0] },
				});
				expect(error.message).toBe(
					`'Inward Split ID' ${other.journals[0]} is not a split of the transaction ${split.id}`,
				);
				expect(await linksOf(other)).toEqual([]);
			});

			it('links two splits of the same transaction, and lists the link once', async () => {
				const split = await transaction(2);
				const record = await created(split, split, '1', {
					outwardSplitId: split.journals[1],
				});
				expect(record).toMatchObject({
					inward_id: split.journals[0],
					outward_id: split.journals[1],
				});
				// The list of each journal has it; Get Many of the transaction returns it once.
				for (const journal of split.journals) {
					const reply = await firefly.api('GET', `transaction-journals/${journal}/links`);
					expect((reply.json as { data: unknown[] }).data).toHaveLength(1);
				}
				expect(await linksOf(split)).toEqual([String(record.id)]);
			});
		});
	});

	describe('Get Many', () => {
		it('lists every link, page by page, up to the limit', async () => {
			const [a, b, c] = [await transaction(), await transaction(), await transaction()];
			const ids = [(await created(a, b)).id, (await created(b, c)).id].map(String);
			const all = await links({ operation: 'getAll', returnAll: true });
			expect(all.map((record) => String(record.id))).toEqual(expect.arrayContaining(ids));
			expect(all[0]).toHaveProperty('inward_id');
			expect(await links({ operation: 'getAll', limit: 1 })).toHaveLength(1);
		});

		it('is paged by the server, which is what Return All relies on', async () => {
			const [a, b, c] = [await transaction(), await transaction(), await transaction()];
			await created(a, b);
			await created(b, c);
			const pageOf = async (page: number) => {
				const reply = await firefly.api('GET', `transaction-links?limit=1&page=${page}`);
				const json = reply.json as {
					data: Array<{ id: string }>;
					meta: { pagination: { current_page: number; total_pages: number } };
				};
				return { ids: json.data.map((record) => record.id), ...json.meta.pagination };
			};
			const [first, second] = [await pageOf(1), await pageOf(2)];
			expect(first.ids).toHaveLength(1);
			expect(second.ids).toHaveLength(1);
			expect(second.ids).not.toEqual(first.ids);
			expect(second.current_page).toBe(2);
			expect(second.total_pages).toBeGreaterThanOrEqual(2);
		});

		it('lists the links of a transaction, up to the limit', async () => {
			const [a, b, c] = [await transaction(), await transaction(), await transaction()];
			await created(b, a);
			await created(a, c);
			expect(await linksOf(a)).toHaveLength(2);
			expect(await linksOf(c)).toHaveLength(1);
			const limited = await links({
				operation: 'getAll',
				transactionLinkFilterBy: 'transaction',
				transactionId: picked(a.id),
				limit: 1,
			});
			expect(limited).toHaveLength(1);
		});
	});

	describe('Get and Delete', () => {
		it('gets a link, deletes it, and answers 404 the second time', async () => {
			const [a, b] = [await transaction(), await transaction()];
			const record = await created(a, b);
			const [got] = await links({ operation: 'get', transactionLinkId: String(record.id) });
			expect(got).toMatchObject({ id: record.id, inward_id: a.journals[0] });

			expect(await links({ operation: 'delete', transactionLinkId: String(record.id) })).toEqual([
				{ deleted: true },
			]);
			expect(await stored(record.id)).toBe(404);
			// The transactions are kept.
			expect(await firefly.splits(a.id)).toHaveLength(1);
			const again = await refused({ operation: 'delete', transactionLinkId: String(record.id) });
			expect(again.httpCode).toBe('404');
		});
	});

	describe('Update', () => {
		/** A fresh link with notes, between two fresh transactions, and two spare ones. */
		async function scene() {
			const [inward, outward, spare, spare2] = [
				await transaction(),
				await transaction(),
				await transaction(),
				await transaction(),
			];
			const record = await created(inward, outward, '2', { notes: 'Lnk before' });
			const before = await stored(record.id);
			if (typeof before === 'number') throw new Error(`The link answered ${before}`);
			return { id: String(record.id), before, inward, outward, spare, spare2 };
		}
		const update = (id: string, updateFields: Record<string, unknown>) =>
			links({ operation: 'update', transactionLinkId: id, updateFields });

		it('changes the type alone and keeps the rest', async () => {
			const { id, before } = await scene();
			await update(id, { linkType: picked(ownType) });
			expect(await stored(id)).toEqual({ ...before, link_type_id: ownType });
		});

		it('changes the notes alone and keeps the rest', async () => {
			const { id, before } = await scene();
			await update(id, { notes: 'Lnk after' });
			expect(await stored(id)).toEqual({ ...before, notes: 'Lnk after' });
		});

		it('changes the inward side alone and keeps the rest', async () => {
			const { id, before, spare } = await scene();
			await update(id, { inwardTransaction: picked(spare.id) });
			expect(await stored(id)).toEqual({ ...before, inward_id: spare.journals[0] });
		});

		it('changes the outward side alone, to a split it names, and keeps the rest', async () => {
			const { id, before } = await scene();
			const split = await transaction(2);
			await update(id, {
				outwardTransaction: picked(split.id),
				outwardSplitId: split.journals[1],
			});
			expect(await stored(id)).toEqual({ ...before, outward_id: split.journals[1] });
		});

		it('leaves a side on its split when its transaction is given again without a split', async () => {
			const [split, other] = [await transaction(2), await transaction()];
			const record = await created(split, other, '2', { inwardSplitId: split.journals[1] });
			const id = String(record.id);
			const before = await stored(id);
			expect(before).toMatchObject({ inward_id: split.journals[1] });
			// As a workflow does that fills every field of the link from its data.
			await update(id, {
				inwardTransaction: picked(split.id),
				outwardTransaction: picked(other.id),
				notes: 'Lnk same split',
			});
			expect(await stored(id)).toEqual({ ...(before as Link), notes: 'Lnk same split' });
		});

		it('changes a link that has no notes, and leaves it without', async () => {
			const [a, b] = [await transaction(), await transaction()];
			const id = String((await created(a, b)).id);
			const before = await stored(id);
			expect(before).toMatchObject({ notes: null });
			await update(id, { linkType: picked('3') });
			expect(await stored(id)).toEqual({ ...(before as Link), link_type_id: '3' });
		});

		it('removes notes that were added and left empty', async () => {
			const { id, before } = await scene();
			const [record] = await update(id, { notes: '' });
			expect(record).not.toHaveProperty('notes');
			expect(await stored(id)).toEqual({ ...before, notes: null });
		});

		it('refuses a split without its transaction, and changes nothing', async () => {
			const { id, before, spare } = await scene();
			const error = await refused({
				operation: 'update',
				transactionLinkId: id,
				updateFields: { inwardSplitId: spare.journals[0] },
			});
			expect(error.message).toBe("'Inward Split ID' needs 'Inward Transaction' as well");
			expect(await stored(id)).toEqual(before);
		});

		it('refuses a side that would duplicate another link, either way', async () => {
			const { id, before, inward, outward, spare, spare2 } = await scene();
			const same = await created(spare, outward, '1');
			const other = await created(spare2, inward, '1');
			const cases: Array<[Record<string, unknown>, unknown]> = [
				[{ inwardTransaction: picked(spare.id) }, same.id],
				[{ outwardTransaction: picked(spare2.id) }, other.id],
			];
			for (const [updateFields, existing] of cases) {
				const error = await refused({ operation: 'update', transactionLinkId: id, updateFields });
				expect(error.message).toBe(
					`The transaction link ${String(existing)} joins these two splits already`,
				);
			}
			expect(await stored(id)).toEqual(before);

			// What the node guards against, sent straight to the API: with one side
			// changed, the server stores a second link between the same journals,
			// in the same direction and in the other.
			const sameWay = await firefly.api('PUT', `transaction-links/${id}`, {
				...before,
				inward_id: spare.journals[0],
			});
			expect(sameWay.status).toBe(200);
			expect(await linksOf(spare)).toEqual(
				[String(same.id), id].sort((a, b) => Number(a) - Number(b)),
			);
			const otherWay = await firefly.api('PUT', `transaction-links/${id}`, {
				...before,
				outward_id: spare2.journals[0],
			});
			expect(otherWay.status).toBe(200);
			expect(await linksOf(spare2)).toEqual(
				[String(other.id), id].sort((a, b) => Number(a) - Number(b)),
			);
		});

		it('refuses both sides changed to the pair of another link, which the server may store', async () => {
			const { id, before, spare, spare2 } = await scene();
			// The scene's link has type 2; the other link joins `spare` and `spare2`.
			const existing = await created(spare, spare2, '2');
			const error = await refused({
				operation: 'update',
				transactionLinkId: id,
				updateFields: {
					inwardTransaction: picked(spare.id),
					outwardTransaction: picked(spare2.id),
				},
			});
			expect(error.message).toBe(
				`The transaction link ${String(existing.id)} joins these two splits already`,
			);

			// What the server does with it, sent straight to the API. With the type
			// of the other link (the one stored, whatever is sent), the same direction
			// is refused on both versions, and the other direction only on 6.7.17.
			// With another type both are stored: see the test above.
			const put = async (body: Record<string, unknown>) =>
				(await firefly.api('PUT', `transaction-links/${id}`, { ...before, ...body })).status;
			expect(await put({ inward_id: spare.journals[0], outward_id: spare2.journals[0] })).toBe(422);
			expect(await stored(id)).toEqual(before);
			expect(await put({ inward_id: spare2.journals[0], outward_id: spare.journals[0] })).toBe(
				isOld ? 200 : 422,
			);
		});

		it('turns a link round', async () => {
			const { id, before, inward, outward } = await scene();
			await update(id, {
				inwardTransaction: picked(outward.id),
				outwardTransaction: picked(inward.id),
			});
			expect(await stored(id)).toEqual({
				...before,
				inward_id: before.outward_id,
				outward_id: before.inward_id,
			});
		});

		it('passes on the refusal of a link from a split to itself', async () => {
			const { id, before, outward } = await scene();
			const error = await refused({
				operation: 'update',
				transactionLinkId: id,
				updateFields: { inwardTransaction: picked(outward.id) },
			});
			expect(error.httpCode).toBe('422');
			expect(error.message).toContain('must be different');
			expect(await stored(id)).toEqual(before);
		});

		it('is needed: the server takes a part of a link differently on each version', async () => {
			// What the node guards against, sent straight to the API.
			const { id, before } = await scene();
			const reply = await firefly.api('PUT', `transaction-links/${id}`, { notes: 'Lnk part' });
			expect(reply.status).toBe(200);
			if (isOld) {
				// 6.4.0 sets both journals and the type to 0, and the link is gone for good.
				expect((reply.json as { data: { attributes: Link } }).data.attributes).toMatchObject({
					link_type_id: '0',
					inward_id: '0',
					outward_id: '0',
				});
				expect(await stored(id)).toBe(404);
				const repaired = await firefly.api('PUT', `transaction-links/${id}`, {
					link_type_id: before.link_type_id,
					inward_id: before.inward_id,
					outward_id: before.outward_id,
					notes: null,
				});
				expect(repaired.status).toBe(404);
				expect((await firefly.api('DELETE', `transaction-links/${id}`)).status).toBe(404);
				const error = await refused({
					operation: 'update',
					transactionLinkId: id,
					updateFields: { notes: 'x' },
				});
				expect(error.httpCode).toBe('404');
			} else {
				// 6.7.17 keeps what was not sent.
				expect(await stored(id)).toEqual({ ...before, notes: 'Lnk part' });
			}
		});

		it('passes on the refusal of type 0, which a broken link of 6.4.0 has', async () => {
			const { id, before } = await scene();
			const reply = await firefly.api('PUT', `transaction-links/${id}`, {
				link_type_id: '0',
				inward_id: before.inward_id,
				outward_id: before.outward_id,
				notes: null,
			});
			expect(reply.status).toBe(422);
			expect(await stored(id)).toEqual(before);
		});
	});
});
