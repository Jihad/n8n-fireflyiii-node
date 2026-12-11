import { beforeAll, describe, expect, it } from 'vitest';

import { connect, md5, picked, servers } from './support.mjs';

// The Attachment resource against real servers. Every expectation here was
// seen on Firefly III 6.4.0 and 6.7.17. The records of this file start with
// "Att ". Other files may attach files too, so the list of all attachments is
// only looked at for the ones of this file.
//
// The second part writes: it uploads, downloads, changes and deletes. Its
// files start with "AttUp " and belong to records of their own ("Att Up ..."),
// so that the lists the first part looks at stay as they are.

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

/** Bytes that are no text, and that Firefly III has no name for: it says application/octet-stream. */
const PATTERN = Array.from({ length: 256 }, (_value, index) => (index * 73 + 11) % 256);
const BYTES = Buffer.from(
	Array.from({ length: 256 * 1024 }, (_value, index) => PATTERN[index % 256]),
);
/** A picture of one pixel. */
const PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
	'base64',
);
const XML = Buffer.from('<?xml version="1.0" encoding="UTF-8"?>\n<root><a>1</a></root>\n');
/** Files of a type that is not in the list of Firefly III, which goes by the content. */
const REFUSED_FILES: Array<[string, string, Buffer]> = [
	['a PHP script', 'AttUp script.txt', Buffer.from('<?php echo "hi"; ?>\n')],
	[
		'a CSV file',
		'AttUp statement.csv',
		Buffer.from('id,name,amount\n1,"Rent",500.00\n2,"Food",120.50\n'),
	],
	['a ZIP archive', 'AttUp archive.zip', Buffer.from(`504b0506${'00'.repeat(18)}`, 'hex')],
];
const REFUSED = 'Firefly III refused the file (HTTP 422)';
const DELETED_AGAIN = 'The attachment that was created for the file was deleted again';

describe.each(servers)('Attachment files on Firefly III $version', (server) => {
	const firefly = connect(server);
	const old = server.version.startsWith('6.4.');
	const node = (operation: string, parameters: Json = {}) => ({
		resource: 'attachment',
		operation,
		...parameters,
	});
	const file = (data: Buffer, fileName?: string) => ({ files: [{ data: { data, fileName } }] });

	let account: string;
	let bill: string;
	let budget: string;
	let category: string;
	let piggyBank: string;
	let tag: string;
	let slashTag: string;
	let transaction: string;
	let journals: string[];
	let other: string;
	let otherJournal: string;

	/** Attach To: value, picker, what the picker holds, and the type and ID Firefly III stores. */
	const targets = (): Record<string, [string, unknown, string, string]> => ({
		account: ['accountId', account, 'Account', account],
		bill: ['billId', bill, 'Bill', bill],
		budget: ['budgetId', budget, 'Budget', budget],
		category: ['categoryId', category, 'Category', category],
		piggyBank: ['piggyBankId', piggyBank, 'PiggyBank', piggyBank],
		// The picker of a tag holds its name.
		tag: ['tag', 'Att Up tag', 'Tag', tag],
		// A file belongs to a split: without a word about it, to the first.
		transaction: ['transactionId', transaction, 'TransactionJournal', journals[0]],
	});
	const KINDS = ['account', 'bill', 'budget', 'category', 'piggyBank', 'tag', 'transaction'];
	const attachTo = (kind: string, mode = 'list') => {
		const [parameter, value] = targets()[kind];
		return { attachTo: kind, [parameter]: picked(value, mode) };
	};
	const attachedTo = (kind: string) => {
		const [parameter, value] = targets()[kind];
		return { attachedTo: kind, [parameter]: picked(value, 'list') };
	};
	const toAccount = () => attachTo('account', 'id');
	/** The file names of the attachments of the account, which the tests add to and take from. */
	const ofAccount = async () =>
		(await firefly.run(node('getAll', { ...attachedTo('account'), returnAll: true }))).map(
			(record) => String(record.filename),
		);

	beforeAll(async () => {
		account = await firefly.create('accounts', {
			name: 'Att Up account',
			type: 'asset',
			account_role: 'defaultAsset',
		});
		bill = await firefly.create('bills', {
			name: 'Att Up bill',
			amount_min: '1',
			amount_max: '2',
			date: '2026-01-15',
			repeat_freq: 'monthly',
			active: true,
		});
		budget = await firefly.create('budgets', { name: 'Att Up budget' });
		category = await firefly.create('categories', { name: 'Att Up category' });
		piggyBank = await firefly.create('piggy-banks', {
			name: 'Att Up piggy',
			accounts: [{ account_id: account }],
			target_amount: '100',
			start_date: '2026-01-01',
			transaction_currency_code: 'EUR',
		});
		tag = await firefly.create('tags', { tag: 'Att Up tag' });
		slashTag = await firefly.create('tags', { tag: 'Att Up trips/2027' });
		const withdrawal = (description: string) => ({
			type: 'withdrawal',
			date: '2026-06-06',
			amount: '5',
			description,
			source_id: account,
			destination_name: 'Att Up shop',
		});
		transaction = await firefly.create('transactions', {
			apply_rules: false,
			group_title: 'Att Up split',
			transactions: [withdrawal('Att Up first'), withdrawal('Att Up second')],
		});
		// In the order they were created in, which is not the order of the reply.
		journals = (await firefly.splits(transaction))
			.map((split) => String(split.transaction_journal_id))
			.sort((a, b) => Number(a) - Number(b));
		other = await firefly.create('transactions', {
			apply_rules: false,
			transactions: [withdrawal('Att Up other')],
		});
		otherJournal = String((await firefly.splits(other))[0].transaction_journal_id);
	});

	it.each(KINDS)('attaches a file to one %s, and downloads the same bytes', async (kind) => {
		const [, , type, id] = targets()[kind];
		const fileName = `AttUp ${kind}.bin`;
		const [created] = await firefly.run(
			node('create', {
				...attachTo(kind),
				additionalFields: { title: `Title of ${kind}`, notes: 'Line one\nLine two' },
			}),
			file(BYTES, fileName),
		);
		// The record as it is after the upload: Firefly III works out the type and the hash.
		expect(created).toMatchObject({
			id: expect.stringMatching(/^\d+$/),
			attachable_type: type,
			attachable_id: id,
			filename: fileName,
			title: `Title of ${kind}`,
			notes: 'Line one\nLine two',
			mime: 'application/octet-stream',
			size: BYTES.length,
			hash: md5(BYTES),
		});

		expect(await firefly.run(node('get', { attachmentId: created.id }))).toEqual([created]);
		const listed = await firefly.run(node('getAll', attachedTo(kind)));
		expect(listed.map((record) => record.id)).toContain(created.id);

		const [item] = await firefly.runItems(node('download', { attachmentId: created.id }));
		expect(item.json).toEqual(created);
		expect(Object.keys(item.files ?? {})).toEqual(['data']);
		expect(item.files?.data).toMatchObject({ fileName, mimeType: 'application/octet-stream' });
		expect(item.files?.data.content.equals(BYTES)).toBe(true);
	});

	it('attaches to a tag whose name has a slash, by the ID the node looks up', async () => {
		// What the node guards against: a new attachment takes no name for a tag.
		const byName = await firefly.api('POST', 'attachments', {
			filename: 'AttUp by name.txt',
			attachable_type: 'Tag',
			attachable_id: 'Att Up tag',
		});
		expect(byName.status).toBe(422);

		const [created] = await firefly.run(
			node('create', { attachTo: 'tag', tag: picked('Att Up trips/2027', 'list') }),
			file(PNG, 'AttUp slash.png'),
		);
		expect(created).toMatchObject({ attachable_type: 'Tag', attachable_id: slashTag });
		// By its ID as well, which the other mode of the picker takes.
		const [byId] = await firefly.run(
			node('create', { attachTo: 'tag', tag: picked(tag, 'nameOrId') }),
			file(PNG, 'AttUp by id.png'),
		);
		expect(byId).toMatchObject({ attachable_type: 'Tag', attachable_id: tag });
	});

	it('attaches to the split of a transaction that was created first, or to the one that is named', async () => {
		const ofTransaction = (additionalFields: Json = {}) =>
			node('create', {
				attachTo: 'transaction',
				transactionId: picked(transaction),
				additionalFields,
			});
		const [first] = await firefly.run(ofTransaction(), file(PNG, 'AttUp split 1.png'));
		expect(first).toMatchObject({
			attachable_type: 'TransactionJournal',
			attachable_id: journals[0],
		});
		const [second] = await firefly.run(
			ofTransaction({ splitId: journals[1] }),
			file(PNG, 'AttUp split 2.png'),
		);
		expect(second).toMatchObject({
			attachable_type: 'TransactionJournal',
			attachable_id: journals[1],
		});
		// Both show under the transaction.
		const listed = await firefly.run(
			node('getAll', { attachedTo: 'transaction', transactionId: picked(transaction) }),
		);
		expect(listed.map((record) => record.id)).toEqual(
			expect.arrayContaining([first.id, second.id]),
		);

		// A split of another transaction is refused by the node, before a record is made.
		const before = await firefly.run(node('getAll', { returnAll: true }));
		const error = await firefly.fail(
			ofTransaction({ splitId: otherJournal }),
			file(PNG, 'AttUp wrong split.png'),
		);
		expect(error.message).toBe(
			`'Split ID' ${otherJournal} is not a split of the transaction ${transaction}`,
		);
		for (const journal of journals) expect(error.description).toContain(journal);
		expect(await firefly.run(node('getAll', { returnAll: true }))).toHaveLength(before.length);
	});

	it('shows what the node guards against: Firefly III takes any journal, and its own names only', async () => {
		const create = (attachableType: string, attachableId: string) =>
			firefly.api('POST', 'attachments', {
				filename: 'AttUp guard.txt',
				attachable_type: attachableType,
				attachable_id: attachableId,
			});
		const attributesOf = (reply: { json: unknown }) =>
			(reply.json as { data: { id: string; attributes: Json } }).data;

		// The ID of a transaction is taken for the ID of a journal without a word.
		// Two splits came before this transaction, so its ID is not the ID of its
		// split: it is the ID of a split of an earlier transaction, or of none.
		expect(otherJournal).not.toBe(other);
		const mistaken = await create('TransactionJournal', other);
		expect([200, 422]).toContain(mistaken.status);
		if (mistaken.status === 200) {
			expect(attributesOf(mistaken).attributes.attachable_id).toBe(other);
			// The file is not with the transaction it was meant for.
			const own = await firefly.run(
				node('getAll', { attachedTo: 'transaction', transactionId: picked(other) }),
			);
			expect(own.map((record) => record.id)).not.toContain(attributesOf(mistaken).id);
			await firefly.api('DELETE', `attachments/${attributesOf(mistaken).id}`);
		}

		// `Transaction` is stored as a journal; it is not the transaction of the API.
		const asTransaction = await create('Transaction', journals[0]);
		expect(asTransaction.status).toBe(200);
		expect(attributesOf(asTransaction).attributes.attachable_type).toBe('TransactionJournal');
		await firefly.api('DELETE', `attachments/${attributesOf(asTransaction).id}`);

		expect((await create('TransactionGroup', transaction)).status).toBe(422);
		expect((await create('account', account)).status).toBe(422);
		expect((await create('Account', '99999999')).status).toBe(422);
	});

	it('names a download as its record says, not as the reply does', async () => {
		const [created] = await firefly.run(
			node('create', {
				...toAccount(),
				// A name with a folder, and with letters a header cannot carry.
				additionalFields: { fileName: 'AttUp folder/Bïld 日本.png' },
			}),
			file(PNG, 'ignored.png'),
		);
		// Firefly III keeps the folder, and knows a picture when it sees one.
		expect(created).toMatchObject({
			filename: 'AttUp folder/Bïld 日本.png',
			mime: 'image/png',
			size: PNG.length,
			hash: md5(PNG),
		});

		// What the reply says: one type for every file, and a name that cannot be read back.
		const reply = await firefly.file(`attachments/${String(created.id)}/download`);
		expect(reply.status).toBe(200);
		expect(reply.contentType).toBe('application/octet-stream');
		expect(reply.disposition).toMatch(/^attachment/);
		expect(reply.disposition).not.toContain('日本');
		expect(reply.bytes.equals(PNG)).toBe(true);
		// And it wants a client that takes JSON: for the errors.
		const octets = await firefly.file(
			`attachments/${String(created.id)}/download`,
			'application/octet-stream',
		);
		expect(octets.status).toBe(406);

		const [item] = await firefly.runItems(
			node('download', {
				attachmentId: created.id,
				output: 'selectedFields',
				fields: 'filename,mime',
				options: { binaryPropertyName: 'picture' },
			}),
		);
		expect(item.json).toEqual({
			id: created.id,
			filename: 'AttUp folder/Bïld 日本.png',
			mime: 'image/png',
		});
		expect(Object.keys(item.files ?? {})).toEqual(['picture']);
		// Without the folder, so that the name stays in the folder a workflow writes to.
		expect(item.files?.picture).toMatchObject({
			fileName: 'Bïld 日本.png',
			mimeType: 'image/png',
			fileExtension: 'png',
		});
		expect(item.files?.picture.content.equals(PNG)).toBe(true);
	});

	it.each(REFUSED_FILES)(
		'deletes the record again when Firefly III refuses %s',
		async (_what, fileName, content) => {
			// Firefly III goes by the content, whatever the name says, and gives no reason.
			const id = await firefly.create('attachments', {
				filename: fileName,
				attachable_type: 'Account',
				attachable_id: account,
			});
			const reply = await firefly.uploadReply(`attachments/${id}/upload`, content);
			expect([reply.status, reply.text]).toEqual([422, '[]']);
			await firefly.api('DELETE', `attachments/${id}`);

			const before = await ofAccount();
			const error = await firefly.fail(node('create', toAccount()), file(content, fileName));
			expect(error).toMatchObject({
				name: 'NodeApiError',
				message: `${REFUSED}. ${DELETED_AGAIN}`,
				httpCode: '422',
			});
			expect(error.description).toContain('works the type out from the content');
			expect(`${error.message} ${error.description}`).not.toContain(server.url);
			// Nothing is left of it.
			expect(await ofAccount()).toEqual(before);
		},
	);

	it('takes XML on newer versions only', async () => {
		const create = node('create', toAccount());
		if (old) {
			const error = await firefly.fail(create, file(XML, 'AttUp data.xml'));
			expect(error.message).toBe(`${REFUSED}. ${DELETED_AGAIN}`);
		} else {
			const [created] = await firefly.run(create, file(XML, 'AttUp data.xml'));
			expect(created).toMatchObject({ mime: 'text/xml', size: XML.length });
		}
	});

	it('refuses an empty file itself, which Firefly III refuses without a reason', async () => {
		const id = await firefly.create('attachments', {
			filename: 'AttUp empty.txt',
			attachable_type: 'Account',
			attachable_id: account,
		});
		const reply = await firefly.uploadReply(`attachments/${id}/upload`, '');
		expect([reply.status, reply.text]).toEqual([422, '[]']);
		// A record without a file: it shows in the lists, and nothing can be downloaded.
		expect(await ofAccount()).toContain('AttUp empty.txt');
		const download = await firefly.fail(node('download', { attachmentId: id }));
		expect(download).toMatchObject({ name: 'NodeApiError', httpCode: '500' });
		expect(download.message).toContain('File has not been uploaded');
		await firefly.api('DELETE', `attachments/${id}`);

		const before = await ofAccount();
		const error = await firefly.fail(
			node('create', toAccount()),
			file(Buffer.alloc(0), 'AttUp nothing.txt'),
		);
		expect(error).toMatchObject({
			name: 'NodeOperationError',
			message: 'The file in the binary field "data" is empty',
		});
		expect(await ofAccount()).toEqual(before);
	});

	// The Docker image takes 100 MB: nginx and PHP are both set to that.
	it('says that a file over the limit of the server is too large, and leaves no record', async () => {
		const megabyte = 1024 * 1024;
		const before = await ofAccount();
		const error = await firefly.fail(
			node('create', toAccount()),
			file(Buffer.alloc(100 * megabyte + 1024, 'a'), 'AttUp too large.txt'),
		);
		// On 6.4.0 nginx lets the file through and PHP refuses it: Firefly III
		// answers HTTP 500 "The POST data is too large." Newer images have nginx
		// refuse it, with 413 and a page of its own.
		const status = old ? 500 : 413;
		expect(error).toMatchObject({
			name: 'NodeApiError',
			message: `The file is too large for the server (HTTP ${status}). ${DELETED_AGAIN}`,
			httpCode: String(status),
		});
		expect(await ofAccount()).toEqual(before);
	});

	it('takes an upload of any content type on newer versions only', async () => {
		const id = await firefly.create('attachments', {
			filename: 'AttUp type.txt',
			attachable_type: 'Account',
			attachable_id: account,
		});
		// The node always says application/octet-stream.
		const reply = await firefly.uploadReply(`attachments/${id}/upload`, 'text', 'text/plain');
		expect(reply.status).toBe(old ? 415 : 204);
		await firefly.api('DELETE', `attachments/${id}`);
	});

	describe('Update and Delete', () => {
		let attachment: string;
		const update = (updateFields: Json) =>
			node('update', { attachmentId: attachment, updateFields });

		beforeAll(async () => {
			const [created] = await firefly.run(
				node('create', { ...toAccount(), additionalFields: { title: 'Before', notes: 'Before' } }),
				file(BYTES, 'AttUp before.bin'),
			);
			attachment = String(created.id);
		});

		it('changes the file name, the title and the notes, and leaves the file', async () => {
			const [changed] = await firefly.run(
				update({ fileName: 'AttUp after.bin', title: 'After', notes: 'After\ntwo lines' }),
			);
			expect(changed).toMatchObject({
				id: attachment,
				filename: 'AttUp after.bin',
				title: 'After',
				notes: 'After\ntwo lines',
				mime: 'application/octet-stream',
				size: BYTES.length,
				hash: md5(BYTES),
			});

			// One field alone leaves the others.
			const [titled] = await firefly.run(update({ title: 'Only the title' }));
			expect(titled).toMatchObject({
				filename: 'AttUp after.bin',
				title: 'Only the title',
				notes: 'After\ntwo lines',
			});
			const [item] = await firefly.runItems(node('download', { attachmentId: attachment }));
			expect(item.files?.data.fileName).toBe('AttUp after.bin');
			expect(item.files?.data.content.equals(BYTES)).toBe(true);
		});

		it('replaces the file, and keeps the name of the attachment', async () => {
			const [replaced] = await firefly.run(
				update({ replaceFileFrom: 'data' }),
				file(PNG, 'new.png'),
			);
			expect(replaced).toMatchObject({
				id: attachment,
				filename: 'AttUp after.bin',
				title: 'Only the title',
				mime: 'image/png',
				size: PNG.length,
				hash: md5(PNG),
			});
			const [item] = await firefly.runItems(node('download', { attachmentId: attachment }));
			expect(item.files?.data).toMatchObject({
				fileName: 'AttUp after.bin',
				mimeType: 'image/png',
			});
			expect(item.files?.data.content.equals(PNG)).toBe(true);
		});

		it('changes the texts and the file together', async () => {
			const [both] = await firefly.run(
				update({ fileName: 'AttUp both.bin', notes: 'Both', replaceFileFrom: 'scan' }),
				{ files: [{ scan: { data: BYTES, fileName: 'scan.bin' } }] },
			);
			expect(both).toMatchObject({
				filename: 'AttUp both.bin',
				title: 'Only the title',
				notes: 'Both',
				mime: 'application/octet-stream',
				size: BYTES.length,
				hash: md5(BYTES),
			});
		});

		it('keeps the file it has when the new one is refused, and says what was changed', async () => {
			const [, fileName, content] = REFUSED_FILES[0];
			const alone = await firefly.fail(
				update({ replaceFileFrom: 'data' }),
				file(content, fileName),
			);
			expect(alone).toMatchObject({ message: REFUSED, httpCode: '422' });

			const withTitle = await firefly.fail(
				update({ title: 'Changed anyway', replaceFileFrom: 'data' }),
				file(content, fileName),
			);
			expect(withTitle.message).toBe(
				`${REFUSED}. The other fields were changed, but the file was not replaced`,
			);
			expect(await firefly.attributes(`attachments/${attachment}`)).toMatchObject({
				title: 'Changed anyway',
				size: BYTES.length,
				hash: md5(BYTES),
			});
		});

		it('cannot clear a field, which is why the node refuses to', async () => {
			for (const key of ['filename', 'title', 'notes']) {
				for (const empty of [null, '']) {
					const reply = await firefly.api('PUT', `attachments/${attachment}`, { [key]: empty });
					expect(reply.status, `${key}: ${JSON.stringify(empty)}`).toBe(422);
				}
			}
			// Nor can a new attachment have an empty title or empty notes.
			const create = await firefly.api('POST', 'attachments', {
				filename: 'AttUp empty title.txt',
				attachable_type: 'Account',
				attachable_id: account,
				title: '',
				notes: null,
			});
			expect(create.status).toBe(422);
			// An update that changes nothing is taken.
			expect((await firefly.api('PUT', `attachments/${attachment}`, {})).status).toBe(200);

			const error = await firefly.fail(update({ notes: '' }));
			expect(error).toMatchObject({
				name: 'NodeOperationError',
				message: "'Notes' cannot be empty",
			});
			expect(await firefly.attributes(`attachments/${attachment}`)).toMatchObject({
				notes: 'Both',
			});
		});

		it('deletes the attachment with its file, once', async () => {
			expect(await firefly.run(node('delete', { attachmentId: attachment }))).toEqual([
				{ deleted: true },
			]);
			expect(await ofAccount()).not.toContain('AttUp both.bin');
			for (const operation of ['delete', 'get', 'download']) {
				const error = await firefly.fail(node(operation, { attachmentId: attachment }));
				expect(error, operation).toMatchObject({ name: 'NodeApiError', httpCode: '404' });
				expect(`${error.message} ${error.description}`).not.toContain(server.url);
			}
			const update404 = await firefly.fail(update({ replaceFileFrom: 'data' }), file(PNG, 'x.png'));
			expect(update404).toMatchObject({ httpCode: '404' });
		});
	});
});
