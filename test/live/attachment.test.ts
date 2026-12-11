import { beforeAll, describe, expect, it } from 'vitest';

import { connect, picked, servers } from './support.mjs';

// The Attachment resource against real servers. Every expectation here was
// seen on Firefly III 6.4.0 and 6.7.17. The records of this file start with
// "Att ". Other files may attach files too, so the list of all attachments is
// only looked at for the ones of this file.

type Json = Record<string, unknown>;

describe.each(servers)('Attachment on Firefly III $version', (server) => {
	const firefly = connect(server);
	const attachments = (parameters: Json = {}) =>
		firefly.run({ resource: 'attachment', operation: 'getAll', ...parameters });
	const fileNames = (records: Json[]) => records.map((record) => String(record.filename)).sort();

	/**
	 * Attaches a file to a record through the API and returns the attachment's
	 * ID. Without content the file is never uploaded.
	 */
	async function attached(
		attachableType: string,
		attachableId: unknown,
		filename: string,
		content?: string,
	): Promise<string> {
		const id = await firefly.create('attachments', {
			filename,
			attachable_type: attachableType,
			attachable_id: String(attachableId),
			title: `Title of ${filename}`,
		});
		if (content !== undefined) await firefly.upload(`attachments/${id}/upload`, content);
		return id;
	}

	let account: string;
	let bare: string;
	let bill: string;
	let budget: string;
	let category: string;
	let piggyBank: string;
	let tag: string;
	let slashTag: string;
	let transaction: string;
	let journals: string[];

	/** What Attached To offers besides Anything: value, picker, ID and path of the record. */
	const parents = (): Array<[string, string, string, string]> => [
		['account', 'accountId', account, 'accounts'],
		['bill', 'billId', bill, 'bills'],
		['budget', 'budgetId', budget, 'budgets'],
		['category', 'categoryId', category, 'categories'],
		['piggyBank', 'piggyBankId', piggyBank, 'piggy-banks'],
		['tag', 'tag', tag, 'tags'],
		['transaction', 'transactionId', transaction, 'transactions'],
	];
	const KINDS = ['account', 'bill', 'budget', 'category', 'piggyBank', 'tag', 'transaction'];
	const parent = (kind: string) => {
		const found = parents().find(([value]) => value === kind);
		if (found === undefined) throw new Error(`No parent ${kind}`);
		const [value, parameter, id, path] = found;
		return { value, parameter, id, path };
	};

	beforeAll(async () => {
		account = await firefly.create('accounts', {
			name: 'Att Checking',
			type: 'asset',
			account_role: 'defaultAsset',
		});
		bare = await firefly.create('accounts', {
			name: 'Att Bare',
			type: 'asset',
			account_role: 'defaultAsset',
		});
		bill = await firefly.create('bills', {
			name: 'Att Bill',
			amount_min: '1',
			amount_max: '2',
			date: '2026-01-15',
			repeat_freq: 'monthly',
			active: true,
		});
		budget = await firefly.create('budgets', { name: 'Att Budget' });
		category = await firefly.create('categories', { name: 'Att Category' });
		piggyBank = await firefly.create('piggy-banks', {
			name: 'Att Piggy',
			accounts: [{ account_id: account }],
			target_amount: '100',
			start_date: '2026-01-01',
			transaction_currency_code: 'EUR',
		});
		tag = await firefly.create('tags', { tag: 'Att tag' });
		slashTag = await firefly.create('tags', { tag: 'Att trips/2026' });
		// Two splits, so that the IDs of the splits run ahead of the transaction's.
		transaction = await firefly.create('transactions', {
			apply_rules: false,
			group_title: 'Att split',
			transactions: ['Att split a', 'Att split b'].map((description) => ({
				type: 'withdrawal',
				date: '2026-05-05',
				amount: '4',
				description,
				source_id: account,
				destination_name: 'Att Shop',
			})),
		});
		journals = (await firefly.splits(transaction)).map((split) =>
			String(split.transaction_journal_id),
		);

		// Two attachments each, the first with a file and the second without.
		const types: Record<string, string> = {
			account: 'Account',
			bill: 'Bill',
			budget: 'Budget',
			// Not in the specification, and accepted.
			category: 'Category',
			piggyBank: 'PiggyBank',
			tag: 'Tag',
		};
		for (const [kind, type] of Object.entries(types)) {
			await attached(type, parent(kind).id, `Att ${kind} 1.txt`, `File of ${kind}`);
			await attached(type, parent(kind).id, `Att ${kind} 2.txt`);
		}
		// A file is attached to a split, and listed under the transaction.
		await attached('TransactionJournal', journals[0], 'Att transaction 1.txt', 'File of split a');
		await attached('TransactionJournal', journals[1], 'Att transaction 2.txt');
		await attached('Tag', slashTag, 'Att slash.txt', 'File of a tag with a slash');
	});

	it('lists all attachments', async () => {
		const all = await attachments({ returnAll: true });
		const mine = all.filter((record) => String(record.filename).startsWith('Att '));
		expect(fileNames(mine)).toEqual(
			[
				...KINDS.flatMap((kind) => [`Att ${kind} 1.txt`, `Att ${kind} 2.txt`]),
				'Att slash.txt',
			].sort(),
		);
	});

	it.each(KINDS)('lists the attachments of one %s', async (kind) => {
		const { value, parameter, id, path } = parent(kind);
		const of = { attachedTo: value, [parameter]: picked(kind === 'tag' ? 'Att tag' : id, 'list') };

		const found = await attachments(of);
		expect(fileNames(found)).toEqual([`Att ${kind} 1.txt`, `Att ${kind} 2.txt`]);

		// The list comes in pages, which Return All and Limit rely on.
		expect(await attachments({ ...of, limit: 1 })).toHaveLength(1);
		expect(fileNames(await attachments({ ...of, returnAll: true }))).toEqual(fileNames(found));
		const pages = [];
		for (const page of [1, 2]) {
			const reply = await firefly.api('GET', `${path}/${id}/attachments?limit=1&page=${page}`);
			expect(reply.status).toBe(200);
			expect(reply.json).toMatchObject({
				meta: { pagination: { total: 2, per_page: 1, current_page: page, total_pages: 2 } },
			});
			const { data } = reply.json as { data: Array<{ attributes: Json }> };
			expect(data).toHaveLength(1);
			pages.push(data[0].attributes);
		}
		expect(fileNames(pages)).toEqual(fileNames(found));
	});

	it.each([
		['account', 'searchAccounts', 'Att Checking'],
		['bill', 'searchBills', 'Att Bill'],
		['budget', 'searchBudgets', 'Att Budget'],
		['category', 'searchCategories', 'Att Category'],
		['piggyBank', 'searchPiggyBanks', 'Att Piggy'],
		['tag', 'searchTags', 'Att tag'],
		['transaction', 'searchTransactions', 'Att split a'],
	])('takes what the record picker of a %s offers', async (kind, method, search) => {
		const { value, parameter } = parent(kind);
		const offered = await firefly.search(method, search);
		expect(offered.length).toBeGreaterThan(0);
		const found = await attachments({
			attachedTo: value,
			[parameter]: picked(offered[0].value, 'list'),
		});
		expect(fileNames(found)).toEqual([`Att ${kind} 1.txt`, `Att ${kind} 2.txt`]);
	});

	it('says what each file is, and keeps an attachment without a file', async () => {
		const [withFile, withoutFile] = (
			await attachments({ attachedTo: 'bill', billId: picked(bill) })
		).sort((a, b) => String(a.filename).localeCompare(String(b.filename)));

		expect(withFile).toMatchObject({
			id: expect.stringMatching(/^\d+$/),
			attachable_type: 'Bill',
			attachable_id: bill,
			filename: 'Att bill 1.txt',
			title: 'Title of Att bill 1.txt',
			mime: 'text/plain',
			size: 'File of bill'.length,
		});
		expect(String(withFile.download_url)).toContain(`/attachments/${String(withFile.id)}/download`);
		expect(String(withFile.hash)).toMatch(/^[0-9a-f]{32}$/);
		// Simplified leaves out what is empty.
		expect(withFile).not.toHaveProperty('notes');

		expect(withoutFile).toMatchObject({ filename: 'Att bill 2.txt', size: 0 });
		// Nothing can be downloaded for it yet.
		const download = await firefly.api('GET', `attachments/${String(withoutFile.id)}/download`);
		expect(download.status).toBe(500);
	});

	it('returns the record as it is, or only the fields asked for', async () => {
		const of = { attachedTo: 'budget', budgetId: picked(budget), limit: 1 };
		const [raw] = await attachments({ ...of, output: 'raw' });
		expect(raw).toMatchObject({
			type: 'attachments',
			attributes: { attachable_type: 'Budget', attachable_id: budget },
		});

		const [selected] = await attachments({
			...of,
			output: 'selectedFields',
			fields: 'filename,notes',
		});
		expect(selected).toEqual({
			id: raw.id,
			filename: (raw.attributes as Json).filename,
			notes: null,
		});
	});

	it('lists the files of every split under the transaction, not under a split', async () => {
		const found = await attachments({
			attachedTo: 'transaction',
			transactionId: picked(transaction),
		});
		expect(
			found.map((record) => [record.filename, record.attachable_type, record.attachable_id]),
		).toEqual(
			expect.arrayContaining([
				['Att transaction 1.txt', 'TransactionJournal', journals[0]],
				['Att transaction 2.txt', 'TransactionJournal', journals[1]],
			]),
		);

		// The ID of a split is not the ID of its transaction: at best it is another one's.
		const split = journals.find((id) => id !== transaction);
		expect(split).toBeDefined();
		const reply = await firefly.api('GET', `transactions/${split}/attachments`);
		if (reply.status === 200) {
			const { data } = reply.json as { data: Array<{ attributes: Json }> };
			const names = fileNames(data.map((entry) => entry.attributes));
			expect(names).not.toContain('Att transaction 1.txt');
			expect(names).not.toContain('Att transaction 2.txt');
		} else {
			expect(reply.status).toBe(404);
		}
	});

	it('finds a tag by its name or its ID, and one with a slash by its ID', async () => {
		const byName = await attachments({ attachedTo: 'tag', tag: picked('Att tag', 'nameOrId') });
		const byId = await attachments({ attachedTo: 'tag', tag: picked(tag, 'nameOrId') });
		expect(fileNames(byId)).toEqual(fileNames(byName));
		expect(fileNames(byName)).toEqual(['Att tag 1.txt', 'Att tag 2.txt']);

		// What the node guards against: the name does not work in the address.
		const encoded = await firefly.api('GET', 'tags/Att%20trips%2F2026/attachments');
		expect(encoded.status).toBe(404);
		const slash = await attachments({ attachedTo: 'tag', tag: picked('Att trips/2026', 'list') });
		expect(fileNames(slash)).toEqual(['Att slash.txt']);
		expect(slash[0]).toMatchObject({ attachable_type: 'Tag', attachable_id: slashTag });
	});

	it('returns no item for a record without attachments', async () => {
		expect(await attachments({ attachedTo: 'account', accountId: picked(bare) })).toEqual([]);
	});

	it.each(KINDS)('passes on that one %s does not exist', async (kind) => {
		const { value, parameter } = parent(kind);
		const missing = kind === 'tag' ? 'Att no such tag' : '99999999';
		const error = await firefly.fail({
			resource: 'attachment',
			operation: 'getAll',
			attachedTo: value,
			[parameter]: picked(missing, kind === 'tag' ? 'nameOrId' : 'id'),
		});
		expect(error.httpCode).toBe('404');
		expect(`${error.message} ${error.description}`).not.toContain(server.url);
	});
});
