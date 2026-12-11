import { beforeAll, describe, expect, it } from 'vitest';

import { connect, picked, servers } from './support.mjs';

// The Transaction resource against real servers. Every expectation here was
// seen on Firefly III 6.4.0 and 6.7.17; where the two differ, the test says so.

type Json = Record<string, unknown>;

/** The splits of a transaction as the node returns it. */
const splitsIn = (item: Json): Json[] =>
	Array.isArray(item.transactions) ? item.transactions : [];
const typesIn = (items: Json[]) =>
	[...new Set(items.flatMap(splitsIn).map((split) => String(split.type)))].sort();
const idsOf = (items: Json[]) => items.map((item) => String(item.id));
const sorted = (list: string[]) => [...list].sort();
/** What comes after the colon in a description such as `Tx shopping: bread`. */
const itemOf = (split: Json) => String(split.description).split(': ')[1];

describe.each(servers)('Transaction on Firefly III $version', (server) => {
	const firefly = connect(server);
	const transaction = (parameters: Json, extra?: { timezone?: string }) =>
		firefly.run({ resource: 'transaction', ...parameters }, extra);
	const refused = (parameters: Json) => firefly.fail({ resource: 'transaction', ...parameters });

	// Other test files use the same servers, so every name here starts with "Tx".
	let checking = '';
	let savings = '';
	let market = '';
	let budget = '';
	let bill = '';

	beforeAll(async () => {
		checking = await firefly.create('accounts', {
			name: 'Tx checking',
			type: 'asset',
			account_role: 'defaultAsset',
		});
		savings = await firefly.create('accounts', {
			name: 'Tx savings',
			type: 'asset',
			account_role: 'savingAsset',
		});
		market = await firefly.create('accounts', { name: 'Tx market', type: 'expense' });
		await firefly.create('accounts', { name: 'Tx employer', type: 'revenue' });
		budget = await firefly.create('budgets', { name: 'Tx food budget' });
		bill = await firefly.create('bills', {
			name: 'Tx rent',
			amount_min: '10',
			amount_max: '20',
			date: '2026-01-01',
			repeat_freq: 'monthly',
		});
		await firefly.api('POST', 'currencies/USD/enable');
	});

	let counter = 0;
	/** The parameters of a withdrawal no other test has created. */
	const withdrawal = (more: Json = {}): Json => ({
		operation: 'create',
		type: 'withdrawal',
		date: '2026-01-15T10:00:00',
		amount: '12.50',
		description: `Tx groceries ${++counter}`,
		source: picked(checking, 'list'),
		destination: picked('Tx market', 'name'),
		...more,
	});

	/**
	 * Creates a transaction with the node. Returns its ID and the IDs of its
	 * splits, in the order Firefly III returns them, which is not the order
	 * they were sent in.
	 */
	async function created(parameters: Json): Promise<{ id: string; splitIds: string[] }> {
		const [record] = await transaction(parameters);
		expect(typeof record.id).toBe('string');
		return {
			id: String(record.id),
			splitIds: splitsIn(record).map((split) => String(split.transaction_journal_id)),
		};
	}

	/** The amount of each split of a transaction, by what its description ends with. */
	const amountsOf = async (id: string) =>
		Object.fromEntries(
			(await firefly.splits(id)).map((split) => [itemOf(split), Number(split.amount)]),
		);
	/** The ID of the split whose description ends with `item`. */
	const splitIdOf = async (id: string, item: string) =>
		String(
			(await firefly.splits(id)).find((split) => itemOf(split) === item)?.transaction_journal_id,
		);

	const twoSplits = (title: string): Json => ({
		operation: 'create',
		type: 'withdrawal',
		inputMode: 'splits',
		groupTitle: title,
		splits: {
			split: [
				{
					date: '2026-02-01T09:00:00',
					amount: '5',
					description: `${title}: bread`,
					source: picked(checking),
					destination: picked(market),
				},
				{
					date: '2026-02-01T09:00:00',
					amount: '7',
					description: `${title}: cheese`,
					source: picked(checking),
					destination: picked(market),
					additionalFields: { category: picked('Tx dairy', 'name') },
				},
			],
		},
	});

	describe('Create', () => {
		it('creates a withdrawal with its additional fields', async () => {
			const { id } = await created(
				withdrawal({
					date: '2026-01-15T10:00:00+02:00',
					additionalFields: {
						bill: picked(bill),
						budget: picked('Tx food budget', 'name'),
						category: picked('Tx food', 'name'),
						currency: picked('EUR', 'code'),
						foreignCurrency: picked('USD', 'code'),
						foreignAmount: 13.75,
						externalId: 'ext-1',
						externalUrl: 'https://example.com/receipts/1',
						internalReference: 'ref-1',
						notes: 'Some notes',
						tags: 'tx-holiday, tx-shared',
						dueDate: '2026-02-02T00:00:00',
					},
				}),
			);
			const [split] = await firefly.splits(id);
			expect(split).toMatchObject({
				type: 'withdrawal',
				source_id: checking,
				destination_id: market,
				bill_id: bill,
				budget_id: budget,
				category_name: 'Tx food',
				currency_code: 'EUR',
				foreign_currency_code: 'USD',
				external_id: 'ext-1',
				external_url: 'https://example.com/receipts/1',
				internal_reference: 'ref-1',
				notes: 'Some notes',
			});
			expect(Number(split.amount)).toBe(12.5);
			expect(Number(split.foreign_amount)).toBe(13.75);
			expect([...(split.tags as string[])].sort()).toEqual(['tx-holiday', 'tx-shared']);
			expect(String(split.due_date)).toContain('2026-02-02');
			// The server runs in UTC.
			expect(split.date).toBe('2026-01-15T08:00:00+00:00');
		});

		it('creates a deposit and a transfer', async () => {
			const deposit = await created({
				operation: 'create',
				type: 'deposit',
				date: '2026-01-20T08:00:00',
				amount: 2000,
				description: 'Tx salary',
				source: picked('Tx employer', 'name'),
				destination: picked(checking),
			});
			expect((await firefly.splits(deposit.id))[0]).toMatchObject({
				type: 'deposit',
				source_name: 'Tx employer',
				destination_id: checking,
			});

			const transfer = await created({
				operation: 'create',
				type: 'transfer',
				date: '2026-01-21T08:00:00',
				amount: '300',
				description: 'Tx to savings',
				source: picked(checking),
				destination: picked(savings),
			});
			expect((await firefly.splits(transfer.id))[0]).toMatchObject({
				type: 'transfer',
				source_id: checking,
				destination_id: savings,
			});
		});

		it('pays a withdrawal without a destination to the cash account', async () => {
			const { id } = await created(withdrawal({ destination: picked('', 'list') }));
			expect((await firefly.splits(id))[0].destination_type).toBe('Cash account');
		});

		it('refuses a duplicate unless the check is turned off', async () => {
			const same = withdrawal();
			await created(same);

			const duplicate = await refused(same);
			expect(duplicate.httpCode).toBe('422');
			expect(duplicate.message).toContain('Duplicate of transaction');

			const allowed = await created({ ...same, options: { errorOnDuplicate: false } });
			expect(await firefly.splits(allowed.id)).toHaveLength(1);
		});

		it('creates several splits under one group title, from fields and from JSON', async () => {
			const fromFields = await created(twoSplits('Tx shopping'));
			expect(fromFields.splitIds).toHaveLength(2);
			expect(await amountsOf(fromFields.id)).toEqual({ bread: 5, cheese: 7 });
			const splits = await firefly.splits(fromFields.id);
			expect(splits.find((split) => itemOf(split) === 'cheese')?.category_name).toBe('Tx dairy');
			expect(await firefly.attributes(`transactions/${fromFields.id}`)).toMatchObject({
				group_title: 'Tx shopping',
			});

			const fromJson = await created({
				operation: 'create',
				inputMode: 'json',
				groupTitle: 'Tx from JSON',
				splitsJson: JSON.stringify([
					{
						type: 'withdrawal',
						date: '2026-02-03',
						amount: 4,
						description: 'Tx JSON: one',
						source_id: checking,
						destination_name: 'Tx market',
						tags: 'tx-json',
					},
					{
						type: 'withdrawal',
						date: '2026-02-03',
						amount: '6.5',
						description: 'Tx JSON: two',
						source_id: checking,
						destination_name: 'Tx market',
					},
				]),
			});
			expect(await amountsOf(fromJson.id)).toEqual({ one: 4, two: 6.5 });
			const jsonSplits = await firefly.splits(fromJson.id);
			expect(jsonSplits.find((split) => itemOf(split) === 'one')?.tags).toEqual(['tx-json']);
		});

		it('passes on why Firefly III refused, in its own words', async () => {
			const error = await refused(withdrawal({ source: picked('', 'list') }));
			expect(error.httpCode).toBe('422');
			expect(error.message).toContain('Firefly III rejected the data');
		});
	});

	describe('Update', () => {
		const update = (id: string, more: Json): Json => ({
			operation: 'update',
			transactionId: picked(id),
			...more,
		});

		it('changes only the fields that were added', async () => {
			const { id } = await created(
				withdrawal({
					additionalFields: {
						category: picked('Tx food', 'name'),
						notes: 'Keep me',
						tags: 'tx-keep',
					},
				}),
			);
			await transaction(update(id, { updateFields: { description: 'Tx renamed' } }));
			const [split] = await firefly.splits(id);
			expect(split).toMatchObject({
				description: 'Tx renamed',
				category_name: 'Tx food',
				notes: 'Keep me',
				tags: ['tx-keep'],
				source_id: checking,
			});
			expect(Number(split.amount)).toBe(12.5);
		});

		it('clears the fields that were added and left empty', async () => {
			const { id } = await created(
				withdrawal({
					additionalFields: {
						bill: picked(bill),
						budget: picked(budget),
						category: picked('Tx food', 'name'),
						externalUrl: 'https://example.com/receipts/2',
						foreignCurrency: picked('USD', 'code'),
						foreignAmount: '9',
						notes: 'Some notes',
						tags: 'tx-holiday',
						dueDate: '2026-02-02T00:00:00',
					},
				}),
			);
			const empty = picked('', 'list');
			await transaction(
				update(id, {
					updateFields: {
						bill: empty,
						budget: empty,
						category: empty,
						externalUrl: '',
						// Firefly III ignores null here. The node sends "0", which removes both.
						foreignAmount: '',
						notes: '',
						tags: '',
						dueDate: '',
					},
				}),
			);
			const [split] = await firefly.splits(id);
			expect(split).toMatchObject({
				bill_id: null,
				budget_id: null,
				category_id: null,
				external_url: null,
				foreign_amount: null,
				foreign_currency_code: null,
				notes: null,
				tags: [],
				due_date: null,
			});
		});

		it('changes the type together with the accounts that fit it', async () => {
			const { id } = await created(withdrawal());
			await transaction(
				update(id, {
					updateFields: {
						type: 'deposit',
						source: picked('Tx employer', 'name'),
						destination: picked(checking),
					},
				}),
			);
			expect((await firefly.splits(id))[0]).toMatchObject({
				type: 'deposit',
				source_name: 'Tx employer',
				destination_id: checking,
			});
		});

		it('leaves a transaction with several splits whole in Single Transaction mode', async () => {
			const { id } = await created(twoSplits('Tx whole'));
			const error = await refused(update(id, { updateFields: { description: 'Tx one' } }));
			expect(error.message).toBe(
				`Transaction ${id} has 2 splits, and Single Transaction mode can only update a transaction that has one`,
			);
			expect(await firefly.splits(id)).toHaveLength(2);
		});

		it('updates, adds and removes splits', async () => {
			const { id } = await created(twoSplits('Tx weekly shop'));
			const bread = await splitIdOf(id, 'bread');
			const cheese = await splitIdOf(id, 'cheese');

			// No group title is given: newer servers want it again, and the node looks it up.
			await transaction(
				update(id, {
					inputMode: 'splits',
					updateSplits: {
						split: [{ splitId: bread, fields: { amount: '5.5' } }, { splitId: cheese }],
					},
				}),
			);
			expect(await amountsOf(id)).toEqual({ bread: 5.5, cheese: 7 });

			// A split without an ID is new. It gets the type of the transaction.
			await transaction(
				update(id, {
					inputMode: 'splits',
					updateSplits: {
						split: [
							{ splitId: bread },
							{ splitId: cheese },
							{
								fields: {
									date: '2026-02-01T09:00:00',
									amount: 2,
									description: 'Tx weekly shop: bag',
									source: picked(checking),
									destination: picked(market),
								},
							},
						],
					},
				}),
			);
			expect(await amountsOf(id)).toEqual({ bread: 5.5, cheese: 7, bag: 2 });
			const types = (await firefly.splits(id)).map((split) => split.type);
			expect(types).toEqual(['withdrawal', 'withdrawal', 'withdrawal']);
			expect(await firefly.attributes(`transactions/${id}`)).toMatchObject({
				group_title: 'Tx weekly shop',
			});

			// A split that is not listed is deleted.
			await transaction(
				update(id, {
					inputMode: 'json',
					groupTitle: 'Tx weekly shop, shorter',
					splitsJson: [
						{ transaction_journal_id: bread, amount: 6 },
						{ transaction_journal_id: cheese },
					],
				}),
			);
			expect(await amountsOf(id)).toEqual({ bread: 6, cheese: 7 });
			expect(await firefly.attributes(`transactions/${id}`)).toMatchObject({
				group_title: 'Tx weekly shop, shorter',
			});
		});

		it('stops a new split that Firefly III would drop without a word', async () => {
			const { id, splitIds } = await created(twoSplits('Tx no drop'));
			const error = await refused(
				update(id, {
					inputMode: 'splits',
					updateSplits: {
						split: [
							{ splitId: splitIds[0] },
							{ splitId: splitIds[1] },
							{ fields: { date: '2026-02-01T09:00:00', amount: 2, description: 'Tx no account' } },
						],
					},
				}),
			);
			expect(error.message).toBe(
				"'Source Account' is required in split 3, which is a new withdrawal",
			);
			expect(await firefly.splits(id)).toHaveLength(2);
		});
	});

	describe('Get, Delete Split and Delete', () => {
		it('gets a transaction by its ID or by one of its splits', async () => {
			const { id, splitIds } = await created(twoSplits('Tx to read'));

			const [byId] = await transaction({ operation: 'get', transactionId: picked(id) });
			expect(byId).toMatchObject({ id, group_title: 'Tx to read' });
			expect(splitsIn(byId).map((split) => split.transaction_journal_id)).toEqual(splitIds);

			const [bySplit] = await transaction({
				operation: 'get',
				lookUpBy: 'splitId',
				splitId: splitIds[1],
			});
			expect(bySplit.id).toBe(id);

			const splitOut = await transaction({
				operation: 'get',
				transactionId: picked(id),
				options: { splitOut: true },
			});
			expect(splitOut.map((item) => [item.transaction_id, item.transaction_journal_id])).toEqual([
				[id, splitIds[0]],
				[id, splitIds[1]],
			]);

			const [raw] = await transaction({
				operation: 'get',
				transactionId: picked(id),
				output: 'raw',
			});
			expect(raw).toMatchObject({ id, type: 'transactions' });
			expect(raw).toHaveProperty('attributes.transactions');
		});

		it('deletes one split, and the transaction with its last split', async () => {
			const { id, splitIds } = await created(twoSplits('Tx to shrink'));
			expect(await transaction({ operation: 'deleteSplit', splitId: splitIds[1] })).toEqual([
				{ deleted: true },
			]);
			expect(await firefly.splits(id)).toHaveLength(1);

			await transaction({ operation: 'deleteSplit', splitId: splitIds[0] });
			expect((await firefly.api('GET', `transactions/${id}`)).status).toBe(404);
		});

		it('deletes a transaction, and says so when there is none', async () => {
			const { id } = await created(withdrawal());
			expect(await transaction({ operation: 'delete', transactionId: picked(id) })).toEqual([
				{ deleted: true },
			]);
			const gone = await refused({ operation: 'get', transactionId: picked(id) });
			expect(gone.httpCode).toBe('404');
		});

		it('lists the links of a split', async () => {
			const first = await created(withdrawal());
			const second = await created(withdrawal());
			const linkTypes = (await firefly.api('GET', 'link-types')).json as {
				data: Array<{ id: string }>;
			};
			await firefly.create('transaction-links', {
				link_type_id: linkTypes.data[0].id,
				inward_id: first.splitIds[0],
				outward_id: second.splitIds[0],
				notes: 'Tx linked',
			});

			const links = await transaction({ operation: 'getLinks', splitId: first.splitIds[0] });
			expect(links).toHaveLength(1);
			expect(links[0]).toMatchObject({
				inward_id: first.splitIds[0],
				outward_id: second.splitIds[0],
				notes: 'Tx linked',
			});

			const lonely = await created(withdrawal());
			expect(await transaction({ operation: 'getLinks', splitId: lonely.splitIds[0] })).toEqual([]);
		});
	});

	describe('Get Many and Search', () => {
		// An account of its own, so that the lists below hold nothing else.
		let listed = '';
		let limit = '';
		let march = '';
		let salary = '';
		let moved = '';
		let may = '';

		const post = (split: Json) =>
			firefly.create('transactions', {
				transactions: [{ source_id: listed, ...split }],
			});

		beforeAll(async () => {
			listed = await firefly.create('accounts', {
				name: 'Tx listed',
				type: 'asset',
				account_role: 'defaultAsset',
				opening_balance: '1000',
				opening_balance_date: '2026-01-01',
			});
			limit = await firefly.create(`budgets/${budget}/limits`, {
				start: '2026-03-01',
				end: '2026-03-31',
				amount: '500',
				currency_code: 'EUR',
			});
			march = await post({
				type: 'withdrawal',
				date: '2026-03-10T12:00:00+00:00',
				amount: '15',
				description: 'Tx listed march',
				destination_id: market,
				bill_id: bill,
				budget_id: budget,
				category_name: 'Tx travel',
				tags: ['#tx-vacation', 'tx with space', 'tx-trips/2026'],
			});
			salary = await firefly.create('transactions', {
				transactions: [
					{
						type: 'deposit',
						date: '2026-03-10T08:00:00+00:00',
						amount: '100',
						description: 'Tx listed salary',
						source_name: 'Tx employer',
						destination_id: listed,
					},
				],
			});
			moved = await post({
				type: 'transfer',
				date: '2026-04-05T12:00:00+00:00',
				amount: '50',
				description: 'Tx listed transfer',
				destination_id: savings,
			});
			may = await post({
				type: 'withdrawal',
				date: '2026-05-20T12:00:00+00:00',
				amount: '8',
				description: 'Tx listed may',
				destination_id: market,
			});
		});

		const many = (parameters: Json) =>
			transaction({ operation: 'getAll', returnAll: true, ...parameters });

		it('lists the transactions of an account, by type', async () => {
			const ofAccount = { filterBy: 'account', accountId: picked(listed) };

			// Without a type: withdrawals, deposits and transfers, on every version.
			const plain = await many(ofAccount);
			expect(sorted(idsOf(plain))).toEqual(sorted([march, salary, moved, may]));
			expect(typesIn(plain)).toEqual(['deposit', 'transfer', 'withdrawal']);

			const all = await many({ ...ofAccount, filters: { type: 'all' } });
			expect(all).toHaveLength(5);
			expect(typesIn(all)).toContain('opening balance');

			const opening = await many({ ...ofAccount, filters: { type: 'opening_balance' } });
			expect(typesIn(opening)).toEqual(['opening balance']);

			const deposits = await many({ ...ofAccount, filters: { type: 'deposit' } });
			expect(idsOf(deposits)).toEqual([salary]);
		});

		it('lists the transactions of an account in a date range, open at one end or one day long', async () => {
			const ofAccount = { filterBy: 'account', accountId: picked(listed) };
			const inRange = async (filters: Json) => sorted(idsOf(await many({ ...ofAccount, filters })));

			expect(await inRange({ startDate: '2026-04-01' })).toEqual(sorted([moved, may]));
			expect(await inRange({ endDate: '2026-03-31' })).toEqual(sorted([march, salary]));
			expect(await inRange({ startDate: '2026-03-10', endDate: '2026-03-10' })).toEqual(
				sorted([march, salary]),
			);
			expect(await inRange({ startDate: '2026-03-11', endDate: '2026-05-19' })).toEqual([moved]);
			expect(
				await inRange({ startDate: '2026-03-10', endDate: '2026-03-10', type: 'withdrawal' }),
			).toEqual([march]);
		});

		it('lists the transactions of a bill, a budget, a budget limit and a category', async () => {
			const ofBill = { filterBy: 'bill', billId: picked(bill) };
			expect(idsOf(await many(ofBill))).toContain(march);
			expect(idsOf(await many({ ...ofBill, filters: { startDate: '2026-03-01' } }))).toContain(
				march,
			);
			expect(
				idsOf(
					await many({ ...ofBill, filters: { startDate: '2026-05-20', endDate: '2026-05-20' } }),
				),
			).toEqual([]);

			const ofBudget = { filterBy: 'budget', budgetId: picked(budget) };
			expect(idsOf(await many(ofBudget))).toContain(march);
			expect(
				idsOf(
					await many({ ...ofBudget, filters: { startDate: '2026-03-10', endDate: '2026-03-10' } }),
				),
			).toEqual([march]);

			expect(
				idsOf(
					await many({ filterBy: 'budgetLimit', budgetId: picked(budget), budgetLimitId: limit }),
				),
			).toEqual([march]);

			const [category] = await firefly.search('searchCategories', 'Tx travel');
			expect(category.name).toBe('Tx travel');
			expect(
				idsOf(await many({ filterBy: 'category', categoryId: picked(category.value) })),
			).toEqual([march]);
		});

		it.each(['#tx-vacation', 'tx with space', 'tx-trips/2026'])(
			'lists the transactions of the tag %s',
			async (name) => {
				expect(idsOf(await many({ filterBy: 'tag', tag: picked(name, 'nameOrId') }))).toEqual([
					march,
				]);
				const [tag] = await firefly.search('searchTags', name);
				expect(tag.name).toBe(name);
				expect(idsOf(await many({ filterBy: 'tag', tag: picked(tag.value, 'list') }))).toEqual([
					march,
				]);
			},
		);

		it('says when there is no tag of a name with a slash', async () => {
			const error = await refused({
				operation: 'getAll',
				filterBy: 'tag',
				tag: picked('tx-trips/1999', 'nameOrId'),
			});
			expect(error.message).toBe('There is no tag named "tx-trips/1999"');
		});

		it('lists the transactions without a budget, and none for a recurrence that made none', async () => {
			const day = { startDate: '2026-05-20', endDate: '2026-05-20' };
			expect(idsOf(await many({ filterBy: 'withoutBudget', filters: day }))).toEqual([may]);

			const recurrence = await firefly.create('recurrences', {
				type: 'withdrawal',
				title: 'Tx recurring rent',
				first_date: '2031-06-01',
				nr_of_repetitions: 3,
				apply_rules: true,
				active: true,
				repetitions: [{ type: 'monthly', moment: '1', skip: 0, weekend: 1 }],
				transactions: [
					{ description: 'Tx rent', amount: '500', source_id: listed, destination_id: market },
				],
			});
			// 6.4.0 answers with every transaction there is. The node keeps none of them.
			expect(await many({ filterBy: 'recurrence', recurrenceId: picked(recurrence) })).toEqual([]);
		});

		it('lists all transactions, by type, up to the limit, and split out', async () => {
			const two = await transaction({ operation: 'getAll', limit: 2 });
			expect(two).toHaveLength(2);

			const transfers = await many({ filters: { type: 'transfer' } });
			expect(typesIn(transfers)).toEqual(['transfer']);
			expect(idsOf(transfers)).toContain(moved);

			const { id, splitIds } = await created(twoSplits('Tx split out'));
			const day = { startDate: '2026-02-01', endDate: '2026-02-01' };
			const items = await many({ filters: day, options: { splitOut: true } });
			const ofGroup = items.filter((item) => item.transaction_id === id);
			expect(ofGroup.map((item) => item.transaction_journal_id)).toEqual(splitIds);
			expect(ofGroup[0]).toMatchObject({ group_title: 'Tx split out', type: 'withdrawal' });
		});

		it('searches with the query language of Firefly III', async () => {
			const found = await transaction({ operation: 'search', query: '"Tx listed march"' });
			expect(idsOf(found)).toEqual([march]);

			const operators = await transaction({
				operation: 'search',
				query: 'category_is:"Tx travel" amount_more:10 date_after:2026-01-01',
				returnAll: true,
			});
			expect(idsOf(operators)).toEqual([march]);

			expect(await transaction({ operation: 'search', query: 'tx-nothing-like-this' })).toEqual([]);
		});
	});

	describe('Paging', () => {
		const TOTAL = 120;
		let bulk = '';

		beforeAll(async () => {
			bulk = await firefly.create('accounts', {
				name: 'Tx bulk',
				type: 'asset',
				account_role: 'defaultAsset',
			});
			for (let index = 0; index < TOTAL; index++) {
				await firefly.create('transactions', {
					transactions: [
						{
							type: 'withdrawal',
							date: '2026-07-01',
							amount: '1',
							description: `Tx bulk ${index}`,
							source_id: bulk,
							destination_name: 'Tx bulk shop',
						},
					],
				});
			}
		}, 300_000);

		it('reads every page of a list and of a search, and stops at the limit', async () => {
			const ofAccount = { operation: 'getAll', filterBy: 'account', accountId: picked(bulk) };

			const all = await transaction({ ...ofAccount, returnAll: true });
			expect(new Set(idsOf(all)).size).toBe(TOTAL);

			const limited = await transaction({ ...ofAccount, limit: 101 });
			expect(new Set(idsOf(limited)).size).toBe(101);

			const found = await transaction({
				operation: 'search',
				query: 'description_starts:"Tx bulk"',
				returnAll: true,
			});
			expect(new Set(idsOf(found)).size).toBe(TOTAL);
		});
	});

	describe('Pickers', () => {
		const names = async (method: string, filter: string, parameters: Json = {}, path = '') =>
			(await firefly.search(method, filter, parameters, path)).map((option) => option.name);

		it('offer the accounts that fit the type of the transaction', async () => {
			const create = { resource: 'transaction', operation: 'create', type: 'withdrawal' };
			const sources = await names('searchSourceAccounts', 'Tx', create, 'parameters.source');
			expect(sources).toContain('Tx checking (Asset account)');
			expect(sources).not.toContain('Tx market (Expense account)');

			const destinations = await names(
				'searchDestinationAccounts',
				'Tx',
				create,
				'parameters.destination',
			);
			expect(destinations).toContain('Tx market (Expense account)');
			expect(destinations).not.toContain('Tx checking (Asset account)');

			// On update the type is the one next to the picker, if there is one.
			const update = {
				resource: 'transaction',
				operation: 'update',
				updateFields: { type: 'deposit' },
			};
			const revenue = await names(
				'searchSourceAccounts',
				'Tx',
				update,
				'parameters.updateFields.source',
			);
			expect(revenue).toContain('Tx employer (Revenue account)');
			expect(revenue).not.toContain('Tx checking (Asset account)');
		});

		it('offer bills, budgets, categories, tags and transactions', async () => {
			await created(
				withdrawal({
					description: 'Tx pick this one',
					additionalFields: { category: picked('Tx food', 'name'), tags: 'tx-holiday' },
				}),
			);
			expect(await firefly.search('searchBills', 'Tx re')).toEqual([
				{ name: 'Tx rent', value: bill },
			]);
			expect(await firefly.search('searchBudgets', 'Tx food')).toEqual([
				{ name: 'Tx food budget', value: budget },
			]);
			expect(await names('searchCategories', 'Tx foo')).toEqual(['Tx food']);
			expect(await names('searchTags', 'tx-holi')).toEqual(['tx-holiday']);

			const [found] = await firefly.search('searchTransactions', 'Tx pick this');
			expect(found.name).toBe(`#${String(found.value)}: Tx pick this one`);
			expect((await firefly.splits(found.value))[0].description).toBe('Tx pick this one');
		});

		it.each([
			'searchAccounts',
			'searchBills',
			'searchBudgets',
			'searchCategories',
			'searchCurrencies',
			'searchDestinationAccounts',
			'searchLinkTypes',
			'searchObjectGroups',
			'searchPiggyBankAccounts',
			'searchPiggyBanks',
			'searchRecurrenceDestinationAccounts',
			'searchRecurrences',
			'searchRecurrenceSourceAccounts',
			'searchRuleGroups',
			'searchRules',
			'searchSourceAccounts',
			'searchTags',
			'searchTransactions',
		])('%s is answered by the server', async (method) => {
			expect(Array.isArray(await firefly.search(method, ''))).toBe(true);
		});
	});
});
