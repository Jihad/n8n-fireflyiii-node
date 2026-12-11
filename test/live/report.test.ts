import { beforeAll, describe, expect, it } from 'vitest';

import { connect, picked, servers } from './support.mjs';

// The Report resource against real servers. Every expectation here was seen on
// Firefly III 6.4.0 and 6.7.17; where the two differ, the test says so. The
// records of this file start with "Rep ", and its transactions lie in years no
// other file uses. An export and an insight cover the records of other files
// too, so every expectation is about a row of this file.

type Json = Record<string, unknown>;

describe.each(servers)('Report on Firefly III $version', (server) => {
	const firefly = connect(server);
	const old = server.version.startsWith('6.4.');

	let checking: string;
	let savings: string;
	let loan: string;
	let shop: string;
	let employer: string;
	let food: string;
	let fun: string;
	let budget: string;
	let bill: string;
	let unusedBill: string;
	let tagA: string;
	let tagB: string;

	/** A day that is surely within the last twelve months, whatever the time zone. */
	const lastMonth = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);

	/** Books one transaction and returns its first split, as Firefly III stored it. */
	async function booked(split: Json): Promise<Json> {
		const id = await firefly.create('transactions', {
			apply_rules: false,
			transactions: [split],
		});
		return (await firefly.splits(id))[0];
	}

	beforeAll(async () => {
		checking = await firefly.create('accounts', {
			name: 'Rep Checking',
			type: 'asset',
			account_role: 'defaultAsset',
		});
		savings = await firefly.create('accounts', {
			name: 'Rep Savings',
			type: 'asset',
			account_role: 'savingAsset',
		});
		loan = await firefly.create('accounts', {
			name: 'Rep Loan',
			type: 'liability',
			liability_type: 'loan',
			liability_direction: 'debit',
			interest: '0',
			interest_period: 'monthly',
		});
		shop = await firefly.create('accounts', { name: 'Rep Shop', type: 'expense' });
		food = await firefly.create('categories', { name: 'Rep Food' });
		fun = await firefly.create('categories', { name: 'Rep Fun' });
		budget = await firefly.create('budgets', { name: 'Rep Budget' });
		await firefly.create('budgets', { name: 'Rep Budget without limit' });
		await firefly.create(`budgets/${budget}/limits`, {
			start: '2031-02-01',
			end: '2031-02-28',
			amount: '50',
			currency_code: 'EUR',
		});
		bill = await firefly.create('bills', {
			name: 'Rep Bill',
			amount_min: '5',
			amount_max: '15',
			date: '2031-01-10',
			repeat_freq: 'monthly',
			active: true,
		});
		unusedBill = await firefly.create('bills', {
			name: 'Rep Bill not in use',
			amount_min: '5',
			amount_max: '15',
			date: '2031-01-10',
			repeat_freq: 'monthly',
			active: false,
		});
		tagA = await firefly.create('tags', { tag: 'Rep tag a' });
		tagB = await firefly.create('tags', { tag: 'Rep tag b' });
		const group = await firefly.create('rule-groups', { title: 'Rep Rules' });
		await firefly.create('rules', {
			title: 'Rep Rule',
			rule_group_id: group,
			trigger: 'store-journal',
			active: true,
			triggers: [{ type: 'description_contains', value: 'Rep never' }],
			actions: [{ type: 'add_tag', value: 'Rep tag a' }],
		});
		await firefly.create('recurrences', {
			type: 'withdrawal',
			title: 'Rep Recurrence',
			first_date: '2031-03-01',
			repeat_until: '2031-12-31',
			repetitions: [{ type: 'monthly', moment: '1' }],
			transactions: [
				// 6.4.0 answers 500 to a destination that is given by name.
				{ description: 'Rep rent', amount: '5', source_id: checking, destination_id: shop },
			],
		});

		await booked({
			type: 'withdrawal',
			date: '2031-02-10',
			amount: '10',
			description: 'Rep lunch',
			notes: 'Rep first line\nRep second line',
			source_id: checking,
			destination_name: 'Rep Shop',
			category_id: food,
			budget_id: budget,
			bill_id: bill,
			tags: ['Rep tag a'],
		});
		// In the middle of a day, to see whether a range includes its last day.
		await booked({
			type: 'withdrawal',
			date: '2031-02-12T15:00:00+00:00',
			amount: '7',
			description: 'Rep cinema',
			source_id: checking,
			destination_name: 'Rep Cinema',
			category_id: fun,
		});
		const salary = await booked({
			type: 'deposit',
			date: '2031-02-15',
			amount: '100',
			description: 'Rep salary',
			source_name: 'Rep Employer',
			destination_id: checking,
			category_name: 'Rep Salary',
			tags: ['Rep tag b'],
		});
		employer = String(salary.source_id);
		await booked({
			type: 'transfer',
			date: '2031-02-20',
			amount: '25',
			description: 'Rep to savings',
			source_id: checking,
			destination_id: savings,
		});
		await booked({
			type: 'withdrawal',
			date: '2031-02-21',
			amount: '2',
			description: 'Rep on credit',
			source_id: loan,
			destination_name: 'Rep Shop',
		});
		await booked({
			type: 'deposit',
			date: '2031-02-22',
			amount: '1',
			description: 'Rep interest',
			source_name: 'Rep Bank',
			destination_id: savings,
		});
		await booked({
			type: 'withdrawal',
			date: '2031-02-23',
			amount: '1',
			description: 'Rep old bill',
			source_id: savings,
			destination_id: shop,
			bill_id: unusedBill,
		});
		for (const [date, description] of [
			['2019-05-05', 'Rep long ago'],
			['2033-03-03', 'Rep far ahead'],
			[lastMonth, 'Rep last month'],
		]) {
			await booked({
				type: 'withdrawal',
				date,
				amount: '3',
				description,
				source_id: checking,
				destination_name: 'Rep Shop',
			});
		}
	});

	describe('Export Data', () => {
		const exported = async (parameters: Json) => {
			const items = await firefly.runItems({
				resource: 'report',
				operation: 'exportData',
				...parameters,
			});
			expect(items).toHaveLength(1);
			return items[0];
		};

		/** The descriptions of this file that a transaction export holds, sorted. */
		const descriptionsIn = (csv: string) =>
			[...new Set([...csv.matchAll(/"?(Rep [a-z ]+?)"?,/g)].map((match) => match[1]))]
				.filter((text) => DESCRIPTIONS.includes(text))
				.sort();
		const DESCRIPTIONS = [
			'Rep cinema',
			'Rep far ahead',
			'Rep interest',
			'Rep last month',
			'Rep long ago',
			'Rep lunch',
			'Rep old bill',
			'Rep on credit',
			'Rep salary',
			'Rep to savings',
		];
		const transactions = async (filters: Json) => {
			const item = await exported({ dataToExport: 'transactions', filters });
			return descriptionsIn(String(item.files?.data.content));
		};

		it.each([
			['accounts', 'accounts', 'Rep Checking'],
			['bills', 'bills', 'Rep Bill'],
			['budgets', 'budgets', 'Rep Budget'],
			['categories', 'categories', 'Rep Food'],
			['recurring', 'recurrences', 'Rep Recurrence'],
			['rules', 'rules', 'Rep Rule'],
			['tags', 'tags', 'Rep tag a'],
			['transactions', 'transactions', 'Rep last month'],
		])('exports %s as a CSV file', async (dataToExport, nameInFile, ownRecord) => {
			const item = await exported({ dataToExport });

			const file = item.files?.data;
			expect(file).toMatchObject({ mimeType: 'text/csv', fileExtension: 'csv' });
			// Firefly III names the file after the moment of the export.
			expect(file?.fileName).toMatch(new RegExp(`^\\d{4}.+-export-${nameInFile}\\.csv$`));
			const csv = String(file?.content);
			expect(csv.split('\n')[0]).toMatch(/^user_id,/);
			expect(csv).toContain(ownRecord);

			// The item says what was exported, and the text is only in the file.
			expect(item.json).toEqual({
				exported: dataToExport,
				fileName: file?.fileName,
				mimeType: 'text/csv',
				size: file?.content.length,
				rows: expect.any(Number),
			});
			expect(item.json.rows).toBeGreaterThan(0);
		});

		it('leaves a budget without a limit out of the export, as Firefly III does', async () => {
			const item = await exported({ dataToExport: 'budgets' });
			const csv = String(item.files?.data.content);
			expect(csv).toMatch(/"Rep Budget",.*2031-02-01,2031-02-28,EUR,50/);
			expect(csv).not.toContain('Rep Budget without limit');
		});

		it('exports a bill that is not in use on 6.4.0 only', async () => {
			const item = await exported({ dataToExport: 'bills' });
			const csv = String(item.files?.data.content);
			expect(csv).toContain('"Rep Bill",');
			expect(csv.includes('Rep Bill not in use')).toBe(old);
		});

		it('exports a recurring transaction with its repetitions and transactions', async () => {
			const item = await exported({ dataToExport: 'recurring' });
			const csv = String(item.files?.data.content);
			expect(csv).toMatch(/,recurrence,.*"Rep Recurrence"/);
			expect(csv).toMatch(/,repetition,.*monthly/);
			expect(csv).toMatch(/,transaction,.*"Rep Checking","Asset account","Rep Shop"/);
		});

		it('puts the file in the field that was asked for', async () => {
			const item = await exported({
				dataToExport: 'tags',
				options: { binaryPropertyName: 'tagsFile' },
			});
			expect(Object.keys(item.files ?? {})).toEqual(['tagsFile']);
		});

		it('counts the rows, not the lines: notes can have several lines', async () => {
			const item = await exported({
				dataToExport: 'transactions',
				filters: { accountIds: checking, startDate: '2031-02-01', endDate: '2031-02-28' },
			});
			const csv = String(item.files?.data.content);
			expect(descriptionsIn(csv)).toEqual([
				'Rep cinema',
				'Rep lunch',
				'Rep salary',
				'Rep to savings',
			]);
			expect(csv).toContain('Rep first line\nRep second line');
			expect(item.json.rows).toBe(4);
			expect(csv.trim().split('\n').length).toBeGreaterThan(5);
		});

		it('counts the rows when a text has a quote after a backslash', async () => {
			const texts = [
				'Rep say "hi"',
				'Rep back\\"slash',
				'Rep ends with a backslash\\',
				'Rep plain',
			];
			for (const [index, description] of texts.entries()) {
				await booked({
					type: 'withdrawal',
					date: `2032-06-0${index + 1}`,
					amount: '3',
					description,
					notes: index === 2 ? 'Rep one\nwith \\" inside\nRep three' : undefined,
					source_id: checking,
					destination_name: 'Rep Shop',
				});
			}
			const item = await exported({
				dataToExport: 'transactions',
				filters: { accountIds: checking, startDate: '2032-06-01', endDate: '2032-06-30' },
			});
			const csv = String(item.files?.data.content);
			// Firefly III writes a quote twice, but once when it follows a backslash.
			expect(csv).toContain('"Rep say ""hi"""');
			expect(csv).toContain('"Rep back\\"slash"');
			expect(csv).toContain('"Rep ends with a backslash\\",');
			expect(csv).toContain('"Rep one\nwith \\" inside\nRep three"');
			expect(item.json.rows).toBe(4);
		});

		it('exports from a Start Date later than the End Date the node would add', async () => {
			// No transaction can be that late, and the export is empty, not refused.
			const item = await exported({
				dataToExport: 'transactions',
				filters: { accountIds: checking, startDate: '2040-01-01' },
			});
			expect(item.json.rows).toBe(0);
			// What the node guards against: the end it adds to other ranges lies before this start.
			const bare = await firefly.api(
				'GET',
				`data/export/transactions?accounts=${checking}&start=2040-01-01&end=2038-01-16`,
			);
			expect(bare.status).toBe(422);
		});

		it('exports the last twelve months when no date is given', async () => {
			expect(await transactions({ accountIds: checking })).toEqual(['Rep last month']);
		});

		it('exports from the Start Date on when there is no End Date', async () => {
			expect(await transactions({ accountIds: checking, startDate: '2031-02-11' })).toEqual([
				'Rep cinema',
				'Rep far ahead',
				'Rep salary',
				'Rep to savings',
			]);
			// What the node guards against: on its own, Firefly III refuses a start without an end.
			const bare = await firefly.api(
				'GET',
				`data/export/transactions?accounts=${checking}&start=2031-02-11`,
			);
			expect(bare.status).toBe(422);
		});

		it('exports up to the End Date when there is no Start Date', async () => {
			expect(await transactions({ accountIds: checking, endDate: '2031-02-11' })).toEqual([
				'Rep last month',
				'Rep long ago',
				'Rep lunch',
			]);
			// What the node guards against: on its own, Firefly III starts a year before today.
			const bare = await firefly.api(
				'GET',
				`data/export/transactions?accounts=${checking}&end=2031-02-11`,
			);
			expect(bare.status).toBe(200);
			expect(descriptionsIn(bare.text)).toEqual(['Rep last month', 'Rep lunch']);
		});

		it('includes the whole End Date', async () => {
			expect(
				await transactions({
					accountIds: checking,
					startDate: '2031-02-10',
					endDate: '2031-02-12',
				}),
			).toEqual(['Rep cinema', 'Rep lunch']);
		});

		it('exports one day', async () => {
			const day = { accountIds: checking, startDate: '2031-02-12', endDate: '2031-02-12' };
			expect(await transactions(day)).toEqual(['Rep cinema']);
			// What the node guards against: Firefly III refuses the same day at both ends.
			const bare = await firefly.api(
				'GET',
				`data/export/transactions?accounts=${checking}&start=2031-02-12&end=2031-02-12`,
			);
			expect(bare.status).toBe(422);
		});

		it('takes dates as n8n hands them over, with a time', async () => {
			expect(
				await transactions({
					accountIds: checking,
					startDate: '2031-02-10T00:00:00',
					endDate: '2031-02-10T00:00:00',
				}),
			).toEqual(['Rep lunch']);
		});

		it('passes on why Firefly III refused a Start Date after the End Date', async () => {
			const error = await firefly.fail({
				resource: 'report',
				operation: 'exportData',
				dataToExport: 'transactions',
				filters: { startDate: '2031-03-01', endDate: '2031-02-01' },
			});
			expect(error.httpCode).toBe('422');
			expect(`${error.message} ${error.description}`).toContain('must be a date before end');
		});

		it('exports the transactions of several asset accounts', async () => {
			const february = { startDate: '2031-02-01', endDate: '2031-02-28' };
			expect(await transactions({ ...february, accountIds: savings })).toEqual([
				'Rep interest',
				'Rep old bill',
				'Rep to savings',
			]);
			expect(await transactions({ ...february, accountIds: `${checking}, ${savings}` })).toEqual([
				'Rep cinema',
				'Rep interest',
				'Rep lunch',
				'Rep old bill',
				'Rep salary',
				'Rep to savings',
			]);
		});

		it('gets every account when an ID is not an asset account, as the field says', async () => {
			const february = { startDate: '2031-02-01', endDate: '2031-02-28' };
			// An ID that is not an asset account is dropped: here one remains.
			expect(await transactions({ ...february, accountIds: `${shop},${savings}` })).toEqual([
				'Rep interest',
				'Rep old bill',
				'Rep to savings',
			]);
			// None remains: Firefly III exports every account.
			for (const accountIds of [shop, loan, '99999999']) {
				const found = await transactions({ ...february, accountIds });
				expect(found, accountIds).toEqual(
					expect.arrayContaining(['Rep cinema', 'Rep interest', 'Rep lunch', 'Rep salary']),
				);
			}
		});

		it('is not offered for piggy banks, which Firefly III cannot export', async () => {
			await firefly.create('piggy-banks', {
				name: 'Rep Piggy',
				accounts: [{ account_id: savings }],
				target_amount: '100',
				start_date: '2031-01-01',
				transaction_currency_code: 'EUR',
			});
			// When this starts to answer 200, the node can offer the export.
			const bare = await firefly.api('GET', 'data/export/piggy-banks');
			expect(bare.status).toBe(500);
			expect(JSON.stringify(bare.json)).toContain('Piggy bank repetitions are EOL');

			const error = await firefly.fail({
				resource: 'report',
				operation: 'exportData',
				dataToExport: 'piggy-banks',
			});
			expect(error.message).toContain('Data to Export');
			expect(error.httpCode).toBeUndefined();
		});
	});

	describe('Get Insight', () => {
		const february = { startDate: '2031-02-01', endDate: '2031-02-28' };
		const insight = (scope: string, groupBy: string, filters: Json = {}, range: Json = february) =>
			firefly.run({
				resource: 'report',
				operation: 'getInsight',
				insightScope: scope,
				[`${scope}GroupBy`]: groupBy,
				...range,
				filters,
			});
		/** The rows as name → amount, which is all most expectations need. */
		const sums = (rows: Json[]) =>
			Object.fromEntries(rows.map((row) => [String(row.name), Number(row.difference_float)]));
		const bare = (path: string, query = 'start=2031-02-01&end=2031-02-28') =>
			firefly.api('GET', `insight/${path}?${query}`);

		const GROUPS = {
			expense: [
				'asset',
				'bill',
				'budget',
				'category',
				'expense',
				'noBill',
				'noBudget',
				'noCategory',
				'noTag',
				'tag',
				'total',
			],
			income: ['asset', 'category', 'noCategory', 'noTag', 'revenue', 'tag', 'total'],
			transfer: ['asset', 'category', 'noCategory', 'noTag', 'tag', 'total'],
		};
		const SEGMENTS = [
			'asset',
			'bill',
			'budget',
			'category',
			'expense',
			'no-bill',
			'no-budget',
			'no-category',
			'no-tag',
			'revenue',
			'tag',
			'total',
		];
		const segmentOf = (group: string) => group.replace(/^no(?=[A-Z])/, 'no-').toLowerCase();

		it.each(
			Object.entries(GROUPS).flatMap(([scope, groups]) => groups.map((group) => [scope, group])),
		)('answers for %s grouped by %s', async (scope, group) => {
			const rows = await insight(scope, group, { accountIds: `${checking},${savings}` });
			for (const row of rows) {
				expect(row).toMatchObject({
					difference: expect.any(String),
					difference_float: expect.any(Number),
					currency_code: 'EUR',
				});
			}
		});

		it('offers every insight Firefly III has, and no other', async () => {
			for (const [scope, groups] of Object.entries(GROUPS)) {
				const offered = groups.map(segmentOf);
				for (const segment of SEGMENTS) {
					const reply = await bare(`${scope}/${segment}`);
					expect(reply.status, `${scope}/${segment}`).toBe(offered.includes(segment) ? 200 : 404);
				}
			}
			const error = await firefly.fail({
				resource: 'report',
				operation: 'getInsight',
				insightScope: 'income',
				incomeGroupBy: 'bill',
				...february,
			});
			expect(error.message).toContain('Group By');
			expect(error.httpCode).toBeUndefined();
		});

		it('sums the expenses per category, budget, bill, tag and account', async () => {
			const mine = { accountIds: checking };

			const perCategory = await insight('expense', 'category', mine);
			expect(sums(perCategory)).toEqual({ 'Rep Food': -10, 'Rep Fun': -7 });
			expect(perCategory.find((row) => row.name === 'Rep Food')).toEqual({
				id: food,
				name: 'Rep Food',
				difference: expect.stringMatching(/^-10(\.0+)?$/),
				difference_float: -10,
				currency_id: expect.any(String),
				currency_code: 'EUR',
			});

			expect(sums(await insight('expense', 'budget', mine))).toEqual({ 'Rep Budget': -10 });
			expect(sums(await insight('expense', 'bill', mine))).toEqual({ 'Rep Bill': -10 });
			expect(sums(await insight('expense', 'tag', mine))).toEqual({ 'Rep tag a': -10 });
			expect(sums(await insight('expense', 'expense', mine))).toEqual({
				'Rep Cinema': -7,
				'Rep Shop': -10,
			});
			expect(sums(await insight('expense', 'asset', mine))).toEqual({ 'Rep Checking': -17 });
		});

		it('sums up the expenses, and those without a budget, bill, tag or category', async () => {
			const mine = { accountIds: checking };
			const amounts = async (group: string) =>
				(await insight('expense', group, mine)).map((row) => row.difference_float);

			const total = await insight('expense', 'total', mine);
			// A sum has no record: neither an ID nor a name.
			expect(total).toEqual([
				{
					difference: expect.stringMatching(/^-17(\.0+)?$/),
					difference_float: -17,
					currency_id: expect.any(String),
					currency_code: 'EUR',
				},
			]);
			expect(await amounts('noBudget')).toEqual([-7]);
			expect(await amounts('noBill')).toEqual([-7]);
			expect(await amounts('noTag')).toEqual([-7]);
			// Both expenses have a category: nothing to sum up, and no item.
			expect(await amounts('noCategory')).toEqual([]);
		});

		it('sums the income', async () => {
			const mine = { accountIds: checking };
			expect(sums(await insight('income', 'category', mine))).toEqual({ 'Rep Salary': 100 });
			expect(sums(await insight('income', 'revenue', mine))).toEqual({ 'Rep Employer': 100 });
			expect(sums(await insight('income', 'tag', mine))).toEqual({ 'Rep tag b': 100 });
			expect(sums(await insight('income', 'asset', mine))).toEqual({ 'Rep Checking': 100 });
			const [total] = await insight('income', 'total', mine);
			expect(total.difference_float).toBe(100);
			expect(await insight('income', 'noCategory', mine)).toEqual([]);
			expect(await insight('income', 'noTag', mine)).toEqual([]);
		});

		it('sums the transfers, with what came in and went out of each account', async () => {
			const mine = { accountIds: `${checking},${savings}` };
			const perAccount = await insight('transfer', 'asset', mine);
			expect(perAccount.find((row) => row.name === 'Rep Checking')).toMatchObject({
				id: checking,
				difference_float: -25,
				in_float: 0,
				out_float: -25,
			});
			expect(perAccount.find((row) => row.name === 'Rep Savings')).toMatchObject({
				id: savings,
				difference_float: 25,
				in_float: 25,
				out_float: 0,
			});
			const [total] = await insight('transfer', 'total', mine);
			expect(total.difference_float).toBe(25);
			const [uncategorised] = await insight('transfer', 'noCategory', mine);
			expect(uncategorised.difference_float).toBe(25);
			expect(await insight('transfer', 'category', mine)).toEqual([]);
		});

		it('has a row for a bill that is not in use on 6.4.0 only', async () => {
			const perBill = sums(await insight('expense', 'bill', { accountIds: savings }));
			expect(perBill).toEqual(old ? { 'Rep Bill not in use': -1 } : {});
			const [withoutBill] = await insight('expense', 'noBill', { accountIds: savings });
			expect(withoutBill).toBeUndefined();
		});

		it('counts the transactions of a liability', async () => {
			expect(sums(await insight('expense', 'asset', { accountIds: loan }))).toEqual({
				'Rep Loan': -2,
			});
			const [total] = await insight('expense', 'total', { accountIds: loan });
			expect(total.difference_float).toBe(-2);
		});

		it('narrows the rows to the records asked for', async () => {
			const mine = { accountIds: checking };
			expect(sums(await insight('expense', 'category', { ...mine, categoryIds: food }))).toEqual({
				'Rep Food': -10,
			});
			expect(
				sums(await insight('expense', 'category', { ...mine, categoryIds: `${food}, ${fun}` })),
			).toEqual({ 'Rep Food': -10, 'Rep Fun': -7 });
			expect(sums(await insight('expense', 'budget', { ...mine, budgetIds: budget }))).toEqual({
				'Rep Budget': -10,
			});
			expect(sums(await insight('expense', 'bill', { ...mine, billIds: bill }))).toEqual({
				'Rep Bill': -10,
			});
			expect(sums(await insight('expense', 'tag', { ...mine, tagIds: tagA }))).toEqual({
				'Rep tag a': -10,
			});
			expect(sums(await insight('income', 'tag', { ...mine, tagIds: tagA }))).toEqual({});
			expect(sums(await insight('income', 'tag', { ...mine, tagIds: tagB }))).toEqual({
				'Rep tag b': 100,
			});
		});

		it('takes the ID of an expense or revenue account where the rows are those accounts', async () => {
			expect(sums(await insight('expense', 'expense', { accountIds: shop }))).toEqual({
				'Rep Shop': -13,
			});
			expect(sums(await insight('income', 'revenue', { accountIds: employer }))).toEqual({
				'Rep Employer': 100,
			});
		});

		it('gets every record when Firefly III knows none of the IDs, as the fields say', async () => {
			const unknown = await insight('expense', 'category', {
				accountIds: checking,
				categoryIds: '99999999',
			});
			expect(sums(unknown)).toEqual({ 'Rep Food': -10, 'Rep Fun': -7 });

			const everyAccount = sums(await insight('expense', 'asset', { accountIds: '99999999' }));
			expect(everyAccount).toMatchObject({ 'Rep Checking': -17, 'Rep Loan': -2 });
		});

		it('refuses the name of a tag, which Firefly III would ignore', async () => {
			// What the node guards against: the name is ignored, and every tag comes back.
			const reply = await bare(
				'expense/tag',
				`start=2031-02-01&end=2031-02-28&accounts[]=${checking}&tags[]=Rep%20tag%20b`,
			);
			expect(reply.status).toBe(200);
			expect(JSON.stringify(reply.json)).toContain('Rep tag a');

			const error = await firefly.fail({
				resource: 'report',
				operation: 'getInsight',
				insightScope: 'expense',
				expenseGroupBy: 'tag',
				...february,
				filters: { tagIds: 'Rep tag b' },
			});
			expect(error.message).toContain('Tag IDs');
			expect(error.httpCode).toBeUndefined();
		});

		it('covers one day, and the whole End Date', async () => {
			const mine = { accountIds: checking };
			const day = { startDate: '2031-02-12', endDate: '2031-02-12' };
			expect(sums(await insight('expense', 'category', mine, day))).toEqual({ 'Rep Fun': -7 });
			const days = { startDate: '2031-02-10T00:00:00', endDate: '2031-02-12T00:00:00' };
			expect(sums(await insight('expense', 'category', mine, days))).toEqual({
				'Rep Food': -10,
				'Rep Fun': -7,
			});
		});

		it('returns no item for a range in which nothing happened', async () => {
			const quiet = { startDate: '2040-01-01', endDate: '2040-01-31' };
			expect(await insight('expense', 'category', { accountIds: checking }, quiet)).toEqual([]);
			expect(await insight('expense', 'total', { accountIds: checking }, quiet)).toEqual([]);
		});

		it('needs both dates, and refuses a Start Date after the End Date itself', async () => {
			// What the node guards against.
			expect((await bare('expense/total', 'end=2031-02-28')).status).toBe(422);
			expect((await bare('expense/total', 'start=2031-02-01')).status).toBe(422);
			const backwards = await bare('expense/total', 'start=2031-03-01&end=2031-02-01');
			expect(backwards.status).toBe(422);
			expect(JSON.stringify(backwards.json)).toContain('validation.after_or_equal');

			const get = { resource: 'report', operation: 'getInsight', insightScope: 'expense' };
			const noEnd = await firefly.fail({ ...get, startDate: '2031-02-01' });
			expect(noEnd.message).toBe("'End Date' is required");
			const error = await firefly.fail({ ...get, startDate: '2031-03-01', endDate: '2031-02-01' });
			expect(error.message).toBe("'Start Date' must not be after 'End Date'");
			expect(error.httpCode).toBeUndefined();
		});
	});

	describe('Get Summary', () => {
		const get = { resource: 'report', operation: 'getSummary' };
		const summary = async (more: Json = {}) => {
			const items = await firefly.run({
				...get,
				startDate: '2031-02-01',
				endDate: '2031-02-28',
				...more,
			});
			expect(items).toHaveLength(1);
			return items[0] as Record<string, Json>;
		};
		/** The figures as key → number. */
		const values = (figures: Record<string, Json>) =>
			Object.fromEntries(
				Object.entries(figures).map(([key, figure]) => [key, Number(figure.monetary_value)]),
			);
		const bare = (query: string) => firefly.api('GET', `summary/basic?${query}`);

		it('returns the figures of the range as one item, each under its key', async () => {
			const figures = await summary();
			// What was spent and earned in the month of this file. The net worth
			// and the bills cover the records of other files too.
			expect(values(figures)).toMatchObject({
				'spent-in-EUR': -20,
				'earned-in-EUR': 101,
				'balance-in-EUR': 81,
			});
			expect(Object.keys(figures)).toEqual(
				expect.arrayContaining(['bills-paid-in-EUR', 'left-to-spend-in-EUR', 'net-worth-in-EUR']),
			);
			expect(figures['spent-in-EUR']).toMatchObject({
				key: 'spent-in-EUR',
				title: 'Spent (€)',
				monetary_value: '-20.000000000000',
				currency_code: 'EUR',
				currency_symbol: '€',
				currency_decimal_places: 2,
				value_parsed: '-€20.00',
			});
		});

		it('covers one day as a whole', async () => {
			// The cinema was paid at three in the afternoon of that day.
			const day = { startDate: '2031-02-12T09:00:00', endDate: '2031-02-12T10:00:00' };
			expect(values(await summary(day))).toMatchObject({
				'spent-in-EUR': -7,
				'earned-in-EUR': 0,
			});
			// What the node guards against: 6.4.0 refuses the same day at both ends.
			const direct = await bare('start=2031-02-12&end=2031-02-12');
			expect(direct.status).toBe(old ? 422 : 200);
		});

		it('includes the last day of a range of several days', async () => {
			// Lunch on the first day, the cinema in the afternoon of the last.
			const range = { startDate: '2031-02-10', endDate: '2031-02-12' };
			expect(values(await summary(range))).toMatchObject({ 'spent-in-EUR': -17 });
		});

		it('narrows the figures to a currency on every version', async () => {
			const euros = await summary({ options: { currency: picked('EUR', 'code') } });
			expect(values(euros)).toMatchObject({ 'spent-in-EUR': -20, 'earned-in-EUR': 101 });
			expect(Object.keys(euros).every((key) => key.endsWith('-in-EUR'))).toBe(true);

			// Nothing of this month is in dollars, and a code in lower case is another code.
			for (const code of ['USD', 'eur']) {
				const figures = await summary({ options: { currency: picked(code, 'code') } });
				expect(Object.keys(figures).filter((key) => key.endsWith('-in-EUR'))).toEqual([]);
			}

			// What the node guards against: newer versions ignore the currency.
			const direct = await bare('start=2031-02-01&end=2031-02-28&currency_code=eur');
			expect(direct.status).toBe(200);
			expect(Object.keys((direct.json ?? {}) as Json).includes('spent-in-EUR')).toBe(!old);
		});

		it('needs both dates, and refuses a Start Date after the End Date itself', async () => {
			// What the node guards against.
			expect((await bare('start=2031-02-01')).status).toBe(422);
			expect((await bare('')).status).toBe(old ? 500 : 422);
			expect((await bare('start=2031-03-01&end=2031-02-01')).status).toBe(422);

			const noEnd = await firefly.fail({ ...get, startDate: '2031-02-01' });
			expect(noEnd.message).toBe("'End Date' is required");
			const error = await firefly.fail({ ...get, startDate: '2031-03-01', endDate: '2031-02-01' });
			expect(error.message).toBe("'Start Date' must not be after 'End Date'");
			expect(error.httpCode).toBeUndefined();
		});

		it('passes on why Firefly III refused, as for a date it does not take', async () => {
			const error = await firefly.fail({ ...get, startDate: '2040-01-01', endDate: '2040-01-31' });
			expect(error.httpCode).toBe('422');
			expect(error.message).toContain('The start must be a date before 2038-01-17');
		});
	});

	describe('Get Chart', () => {
		const get = { resource: 'report', operation: 'getChart' };
		const chart = (name: string, more: Json = {}) =>
			firefly.run({
				...get,
				chart: name,
				startDate: '2031-02-01',
				endDate: '2031-02-28',
				...more,
			});
		const bare = (path: string, query: string) => firefly.api('GET', `chart/${path}?${query}`);
		const labels = (sets: Json[]) => sets.map((set) => String(set.label));
		/** The sets of the records of this file, as label → entries. */
		const entriesOf = (sets: Json[]) =>
			Object.fromEntries(
				sets
					.filter((set) => String(set.label).startsWith('Rep '))
					.map((set) => [String(set.label), set.entries]),
			);
		const numbers = (entries: unknown) =>
			Object.fromEntries(
				Object.entries(entries as Json).map(([key, value]) => [key.slice(0, 10), Number(value)]),
			);

		it('returns the balance of each account that was asked for, one item per account', async () => {
			const sets = await chart('accountBalances', {
				options: { accountIds: `${checking},${savings}` },
			});
			expect(labels(sets)).toEqual(['Rep Checking', 'Rep Savings']);
			for (const set of sets) {
				expect(set).toMatchObject({ currency_code: 'EUR', type: 'line' });
				// 6.4.0 gives a number per day, newer versions one per month.
				expect(set.period).toBe(old ? '1D' : '1M');
				expect(Object.keys(set.entries as Json)).toHaveLength(old ? 28 : 1);
				expect(Object.keys(set.entries as Json)[0]).toBe('2031-02-01T00:00:00+00:00');
			}
		});

		it('groups the balances by the period, where the server does', async () => {
			const sets = await chart('accountBalances', {
				options: { accountIds: checking, chartPeriod: '1W' },
			});
			expect(labels(sets)).toEqual(['Rep Checking']);
			// 6.4.0 gives days, whatever is asked for.
			expect(sets[0].period).toBe(old ? '1D' : '1W');
			expect(Object.keys(sets[0].entries as Json)).toHaveLength(old ? 28 : 4);
		});

		it('covers a kind of account', async () => {
			const sets = await chart('accountBalances', {
				options: { preselectedAccounts: 'liabilities' },
			});
			expect(labels(sets)).toContain('Rep Loan');
			expect(labels(sets)).not.toContain('Rep Checking');

			// Why the node refuses the two together: the kind wins, and the IDs are ignored.
			const direct = await bare(
				'account/overview',
				`start=2031-02-01&end=2031-02-28&preselected=liabilities&accounts[]=${checking}`,
			);
			expect(direct.status).toBe(200);
			const reached = labels(direct.json as Json[]);
			expect(reached).toContain('Rep Loan');
			expect(reached).not.toContain('Rep Checking');
			const error = await firefly.fail({
				...get,
				startDate: '2031-02-01',
				endDate: '2031-02-28',
				options: { accountIds: checking, preselectedAccounts: 'liabilities' },
			});
			expect(error.message).toBe("'Account IDs' and 'Accounts to Include' cannot be used together");

			// The specification lists a fourth kind, which the servers refuse.
			const empty = await bare(
				'account/overview',
				'start=2031-02-01&end=2031-02-28&preselected=empty',
			);
			expect(empty.status).toBe(422);
		});

		it('returns what an account earned and spent, per period', async () => {
			const month = await chart('earnedAndSpent', { options: { accountIds: checking } });
			expect(month.map((set) => [set.label, set.currency_code, set.period])).toEqual([
				['earned', 'EUR', '1M'],
				['spent', 'EUR', '1M'],
			]);
			// A transfer to another account counts as spent.
			expect(month.map((set) => numbers(set.entries))).toEqual([
				{ '2031-02-01': 100 },
				{ '2031-02-01': -42 },
			]);

			const weeks = await chart('earnedAndSpent', {
				options: { accountIds: checking, chartPeriod: '1W' },
			});
			expect(weeks.map((set) => [set.label, set.period])).toEqual([
				['earned', '1W'],
				['spent', '1W'],
			]);
			expect(weeks.map((set) => numbers(set.entries))).toEqual([
				{ '2031-02-01': 0, '2031-02-08': 0, '2031-02-15': 100, '2031-02-22': 0 },
				{ '2031-02-01': 0, '2031-02-08': 0, '2031-02-15': -17, '2031-02-22': -25 },
			]);
		});

		it('returns what was budgeted, spent and left of each budget', async () => {
			const sets = await chart('budgets');
			expect(sets.find((set) => set.label === 'Rep Budget')).toMatchObject({
				currency_code: 'EUR',
				type: 'bar',
				period: null,
			});
			expect(numbers(entriesOf(sets)['Rep Budget'])).toEqual({
				budgeted: 50,
				spent: -10,
				left: 40,
				overspent: 0,
			});
		});

		it('returns what was spent and earned in each category', async () => {
			const sets = entriesOf(await chart('categories'));
			expect(numbers(sets['Rep Food'])).toEqual({ spent: 10, earned: 0 });
			expect(numbers(sets['Rep Fun'])).toEqual({ spent: 7, earned: 0 });
			expect(numbers(sets['Rep Salary'])).toEqual({ spent: 0, earned: 100 });
		});

		it('includes the last day of a range of several days', async () => {
			// The cinema was paid in the afternoon of the last day.
			const range = { startDate: '2031-02-10', endDate: '2031-02-12' };
			expect(Object.keys(entriesOf(await chart('categories', range)))).toContain('Rep Fun');
			const spent = await chart('earnedAndSpent', {
				...range,
				options: { accountIds: checking, chartPeriod: '1D' },
			});
			expect(numbers(spent[1].entries)).toMatchObject({ '2031-02-10': -10, '2031-02-12': -7 });
		});

		it('covers one day with every chart', async () => {
			const day = { startDate: '2031-02-12', endDate: '2031-02-12' };
			const categories = entriesOf(await chart('categories', day));
			expect(Object.keys(categories)).toEqual(['Rep Fun']);
			const budgets = await chart('budgets', { startDate: '2031-02-10', endDate: '2031-02-10' });
			expect(labels(budgets)).toContain('Rep Budget');
			const balances = await chart('accountBalances', {
				...day,
				options: { accountIds: checking },
			});
			expect(balances.map((set) => Object.keys(set.entries as Json))).toEqual([
				['2031-02-12T00:00:00+00:00'],
			]);
			const spent = await chart('earnedAndSpent', {
				...day,
				options: { accountIds: checking, chartPeriod: '1D' },
			});
			expect(spent.map((set) => numbers(set.entries))).toEqual([
				{ '2031-02-12': 0 },
				{ '2031-02-12': -7 },
			]);

			// What the node guards against. Newer versions refuse the same day twice
			// for two of the charts, and 6.4.0 fails on an end with a time for the other two.
			const sameDay = 'start=2031-02-12&end=2031-02-12';
			expect((await bare('budget/overview', sameDay)).status).toBe(old ? 200 : 422);
			expect((await bare('category/overview', sameDay)).status).toBe(old ? 200 : 422);
			const withTime = `${sameDay}%2023:59:59`;
			expect((await bare('account/overview', withTime)).status).toBe(old ? 500 : 200);
			expect((await bare('balance/balance', withTime)).status).toBe(old ? 500 : 200);
		});

		it('returns no item where nothing happened, except for what was earned and spent', async () => {
			const quiet = { startDate: '2031-07-01', endDate: '2031-07-31' };
			expect(entriesOf(await chart('categories', quiet))).toEqual({});
			expect(entriesOf(await chart('budgets', quiet))).toEqual({});
			const sets = await chart('earnedAndSpent', { ...quiet, options: { accountIds: checking } });
			expect(sets.map((set) => numbers(set.entries))).toEqual([
				{ '2031-07-01': 0 },
				{ '2031-07-01': 0 },
			]);
		});

		it('passes on why Firefly III refused, as for an account it does not know', async () => {
			const error = await firefly.fail({
				...get,
				startDate: '2031-02-01',
				endDate: '2031-02-28',
				options: { accountIds: '999999' },
			});
			expect(error.httpCode).toBe('422');
			expect(error.message).toContain('The selected accounts.0 is invalid');
		});

		it('needs both dates, and refuses a Start Date after the End Date itself', async () => {
			// What the node guards against.
			expect((await bare('account/overview', 'start=2031-02-01')).status).toBe(422);
			expect((await bare('budget/overview', '')).status).toBe(old ? 422 : 500);
			expect((await bare('category/overview', 'start=2031-03-01&end=2031-02-01')).status).toBe(422);

			const noStart = await firefly.fail({ ...get, chart: 'budgets', endDate: '2031-02-28' });
			expect(noStart.message).toBe("'Start Date' is required");
			const error = await firefly.fail({ ...get, startDate: '2031-03-01', endDate: '2031-02-01' });
			expect(error.message).toBe("'Start Date' must not be after 'End Date'");
			expect(error.httpCode).toBeUndefined();
		});
	});
});
