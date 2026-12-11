import { describe, expect, it } from 'vitest';

import { connect, picked, servers } from './support.mjs';

// The Piggy Bank resource against real servers. Every expectation here was
// seen on Firefly III 6.4.0 and 6.7.17; where the two differ, the test says so.
//
// One difference runs through the updates. These servers keep their data in
// SQLite, and there 6.4.0 answers HTTP 500 to every update that lists an
// account the piggy bank already has. By then it has saved the name, the
// target, the dates, the notes and the order; the accounts and the object
// group come later and are lost. On PostgreSQL the same version does what
// 6.7.17 does, which was checked by hand and is not part of these tests.

type Json = Record<string, unknown>;

/** The fields a 422 names. */
function refusedFields(json: unknown): string[] {
	const errors: unknown =
		typeof json === 'object' && json !== null && 'errors' in json ? json.errors : undefined;
	return typeof errors === 'object' && errors !== null ? Object.keys(errors).sort() : [];
}

describe.each(servers)('Piggy Bank on Firefly III $version', (server) => {
	const firefly = connect(server);
	const piggy = (parameters: Json, extra?: { timezone?: string }) =>
		firefly.run({ resource: 'piggyBank', ...parameters }, extra);
	const refused = (parameters: Json) => firefly.fail({ resource: 'piggyBank', ...parameters });
	const stored = (id: unknown) => firefly.attributes(`piggy-banks/${String(id)}`);

	/** 6.4.0, which on these servers cannot update a piggy bank without failing. */
	const old = server.version.startsWith('6.4.');

	// Other test files use the same servers, so every name here starts with "Pig".
	let counter = 0;
	const named = (what: string) => `Pig ${what} ${++counter}`;

	/**
	 * Creates an asset account with 1000 in it. Newer versions let a piggy bank
	 * hold no more than its account has free.
	 */
	async function account(more: Json = {}): Promise<string> {
		return await firefly.create('accounts', {
			name: named('account'),
			type: 'asset',
			account_role: 'savingAsset',
			opening_balance: '1000',
			opening_balance_date: '2026-01-01',
			...more,
		});
	}

	/** The Accounts list as the editor saves it: `[account ID, saved amount]` per entry. */
	const accountsOf = (...entries: Array<[string, (string | number)?]>): Json => ({
		account: entries.map(([id, saved]) => ({ accountId: picked(id), savedAmount: saved ?? '' })),
	});

	/** Creates a piggy bank with the node and returns its ID. */
	async function created(parameters: Json): Promise<string> {
		const [record] = await piggy({ operation: 'create', name: named('bank'), ...parameters });
		expect(typeof record.id).toBe('string');
		return String(record.id);
	}

	/** What is saved in each account of a piggy bank, by account ID. */
	async function saved(id: string): Promise<Record<string, number>> {
		const accounts: unknown = (await stored(id)).accounts;
		if (!Array.isArray(accounts)) throw new Error(`Piggy bank ${id} has no accounts`);
		return Object.fromEntries(
			accounts.map((entry: Json) => [String(entry.account_id), Number(entry.current_amount)]),
		);
	}

	const update = (id: string, updateFields: Json): Json => ({
		operation: 'update',
		piggyBankId: picked(id),
		updateFields,
	});

	/**
	 * Updates a piggy bank that keeps an account it has. That works on 6.7.17.
	 * On 6.4.0 with SQLite the server fails once it has saved the fields named
	 * at the top of this file, so the test goes on to look at what was saved.
	 */
	async function updated(id: string, updateFields: Json): Promise<void> {
		if (!old) {
			const [record] = await piggy(update(id, updateFields));
			expect(record.id).toBe(id);
			return;
		}
		const error = await refused(update(id, updateFields));
		expect(error.httpCode).toBe('500');
		expect(error.message).toContain('bcsub()');
	}

	describe('Create', () => {
		it('creates a piggy bank from a name and an account', async () => {
			const savings = await account();
			const before = new Date().toISOString().slice(0, 10);
			const [record] = await piggy(
				{ operation: 'create', name: 'Pig bare', accounts: accountsOf([savings]) },
				{ timezone: 'UTC' },
			);
			const after = new Date().toISOString().slice(0, 10);
			expect(record).toMatchObject({ name: 'Pig bare', currency_code: 'EUR', active: true });
			expect(record).not.toHaveProperty('attributes');

			const id = String(record.id);
			const now = await stored(id);
			// No target: that is what the target of zero means that the node sent.
			expect(now).toMatchObject({
				target_amount: null,
				target_date: null,
				notes: null,
				object_group_id: null,
			});
			// It starts today.
			expect([before, after]).toContain(String(now.start_date).slice(0, 10));
			expect(Number(now.current_amount)).toBe(0);
			expect(await saved(id)).toEqual({ [savings]: 0 });

			// What the node fills in: Firefly III asks for all of it.
			const bare = await firefly.api('POST', 'piggy-banks', {
				name: 'Pig made from a name and an account',
				accounts: [{ account_id: savings }],
			});
			expect(bare.status).toBe(422);
			expect(refusedFields(bare.json)).toEqual([
				'start_date',
				'target_amount',
				'transaction_currency_code',
				'transaction_currency_id',
			]);
		});

		it('saves in several accounts, and holds the sum of what is in each', async () => {
			const first = await account();
			const second = await account();
			const id = await created({
				accounts: accountsOf([first, '100'], [second, 20.5]),
				targetAmount: '300',
				additionalFields: {
					notes: 'For the summer',
					objectGroup: picked('Pig new group', 'name'),
					order: 1,
					startDate: '2026-01-01T10:00:00',
					targetDate: '2027-01-01',
				},
			});
			const now = await stored(id);
			expect(now).toMatchObject({
				notes: 'For the summer',
				object_group_title: 'Pig new group',
				order: 1,
				active: true,
			});
			expect(Number(now.target_amount)).toBe(300);
			expect(String(now.start_date)).toContain('2026-01-01');
			expect(String(now.target_date)).toContain('2027-01-01');
			expect(await saved(id)).toEqual({ [first]: 100, [second]: 20.5 });
			expect(Number(now.current_amount)).toBe(120.5);

			// Why the node offers neither: an amount for the piggy bank as a whole
			// and `active` are ignored.
			const direct = await firefly.create('piggy-banks', {
				name: 'Pig made with an amount of its own',
				accounts: [{ account_id: first }],
				target_amount: '0',
				start_date: '2026-01-01',
				transaction_currency_code: 'EUR',
				current_amount: '50',
				active: false,
			});
			expect((await stored(direct)).active).toBe(true);
			expect(await saved(direct)).toEqual({ [first]: 0 });
		});

		it('gives a piggy bank the currency of its account', async () => {
			const dollars = await account({ currency_code: 'USD' });
			const id = await created({ accounts: accountsOf([dollars]) });
			expect((await stored(id)).currency_code).toBe('USD');

			// Why the node sends the ID of the currency. Given the code, Firefly III
			// checks it against the account and then stores its primary currency.
			const body = {
				accounts: [{ account_id: dollars }],
				target_amount: '0',
				start_date: '2026-01-01',
			};
			const byCode = await firefly.create('piggy-banks', {
				...body,
				name: 'Pig in dollars by code',
				transaction_currency_code: 'USD',
			});
			expect((await stored(byCode)).currency_code).toBe('EUR');

			// And why it offers no Currency: only that of the account is taken.
			const other = await firefly.api('POST', 'piggy-banks', {
				...body,
				name: 'Pig in euros on dollars',
				transaction_currency_code: 'EUR',
			});
			expect(other.status).toBe(422);
			expect(JSON.stringify(other.json)).toContain(
				'This account does not use the currency you have selected',
			);
		});

		it('saves in a liability, and the picker offers the accounts a piggy bank can have', async () => {
			const loan = await firefly.create('accounts', {
				name: 'Pig pick loan',
				type: 'liability',
				liability_type: 'loan',
				liability_direction: 'debit',
			});
			const savings = await account({ name: 'Pig pick savings' });
			const shop = await firefly.create('accounts', { name: 'Pig pick shop', type: 'expense' });

			const id = await created({ accounts: accountsOf([loan]) });
			expect(await saved(id)).toEqual({ [loan]: 0 });

			const found = await firefly.search('searchPiggyBankAccounts', 'Pig pick');
			expect(found).toHaveLength(2);
			expect(found).toEqual(
				expect.arrayContaining([
					{ name: 'Pig pick loan (Loan)', value: loan },
					{ name: 'Pig pick savings (Asset account)', value: savings },
				]),
			);

			// What the picker keeps away: Firefly III fails on an expense account.
			const direct = await firefly.api('POST', 'piggy-banks', {
				name: 'Pig in a shop',
				accounts: [{ account_id: shop }],
				target_amount: '0',
				start_date: '2026-01-01',
				transaction_currency_code: 'EUR',
			});
			expect(direct.status).toBe(500);
		});

		it('passes on why Firefly III refused, in its own words', async () => {
			const savings = await account();
			const create = (more: Json): Json => ({
				operation: 'create',
				name: named('refused'),
				accounts: accountsOf([savings]),
				...more,
			});

			await piggy(create({ name: 'Pig taken' }));
			const duplicate = await refused(create({ name: 'Pig taken' }));
			expect(duplicate.httpCode).toBe('422');
			expect(duplicate.message).toContain('The name of the piggy bank must be unique');

			const aboveTarget = await refused(
				create({ accounts: accountsOf([savings, '50']), targetAmount: '10' }),
			);
			expect(aboveTarget.httpCode).toBe('422');
			expect(aboveTarget.message).toContain('cannot exceed the "target_amount"');

			const backwards = await refused(
				create({ additionalFields: { startDate: '2026-06-01', targetDate: '2026-01-01' } }),
			);
			expect(backwards.httpCode).toBe('422');
			expect(backwards.message).toContain('The target date must be a date after start date');

			const dollars = await account({ currency_code: 'USD' });
			const twoCurrencies = await refused(create({ accounts: accountsOf([savings], [dollars]) }));
			expect(twoCurrencies.httpCode).toBe('422');
			expect(twoCurrencies.message).toContain(
				'This account does not use the currency you have selected',
			);

			// The node reads the first account for its currency, and stops there.
			const nowhere = await refused(create({ accounts: accountsOf(['99999']) }));
			expect(nowhere.httpCode).toBe('404');
		});

		// Where the two versions differ, and the node can do nothing about it.
		it('sets aside more than the account holds on 6.4.0 only', async () => {
			const empty = await account({ opening_balance: '0' });
			const parameters = {
				operation: 'create',
				name: 'Pig more than there is',
				accounts: accountsOf([empty, '50']),
			};
			if (old) {
				const [record] = await piggy(parameters);
				expect(await saved(String(record.id))).toEqual({ [empty]: 50 });
				return;
			}
			// Not a 422 with a reason: the server fails, and creates nothing.
			const error = await refused(parameters);
			expect(error.httpCode).toBe('500');
			const names = (await piggy({ operation: 'getAll', returnAll: true })).map(
				(record) => record.name,
			);
			expect(names).not.toContain('Pig more than there is');
		});
	});

	describe('Get and Get Many', () => {
		it('gets a piggy bank, simplified, raw or with selected fields', async () => {
			const savings = await account();
			const id = await created({
				name: 'Pig to read',
				accounts: accountsOf([savings, '40']),
				targetAmount: '200',
			});
			const get = { operation: 'get', piggyBankId: picked(id) };

			const [simplified] = await piggy(get);
			expect(simplified).toMatchObject({ id, name: 'Pig to read', currency_code: 'EUR' });
			expect(Number(simplified.current_amount)).toBe(40);
			expect(Number(simplified.target_amount)).toBe(200);
			expect(simplified.accounts).toMatchObject([{ account_id: savings }]);
			expect(simplified).not.toHaveProperty('attributes');

			const [raw] = await piggy({ ...get, output: 'raw' });
			expect(raw).toMatchObject({ id, attributes: { name: 'Pig to read' } });

			const [selected] = await piggy({ ...get, output: 'selectedFields', fields: 'name' });
			expect(selected).toEqual({ id, name: 'Pig to read' });

			const unknown = await refused({ operation: 'get', piggyBankId: picked('99999') });
			expect(unknown.httpCode).toBe('404');
		});

		it('lists all piggy banks, those of an account and those of an object group', async () => {
			const savings = await account();
			const other = await account();
			const grouped = await created({
				name: 'Pig listed in a group',
				accounts: accountsOf([savings]),
				additionalFields: { objectGroup: picked('Pig listed group', 'name') },
			});
			const loose = await created({ name: 'Pig listed alone', accounts: accountsOf([other]) });
			const ids = async (parameters: Json) =>
				(await piggy({ operation: 'getAll', returnAll: true, ...parameters })).map(
					(record) => record.id,
				);

			expect(await ids({})).toEqual(expect.arrayContaining([grouped, loose]));
			expect(await piggy({ operation: 'getAll', limit: 1 })).toHaveLength(1);
			expect(await ids({ piggyBankFilterBy: 'account', accountId: picked(savings) })).toEqual([
				grouped,
			]);
			const group = (await stored(grouped)).object_group_id;
			expect(await ids({ piggyBankFilterBy: 'objectGroup', objectGroupId: picked(group) })).toEqual(
				[grouped],
			);

			const found = await firefly.search('searchPiggyBanks', 'Pig listed');
			expect(found).toHaveLength(2);
			expect(found).toEqual(
				expect.arrayContaining([
					{ name: 'Pig listed in a group', value: grouped },
					{ name: 'Pig listed alone', value: loose },
				]),
			);

			for (const parameters of [
				{ piggyBankFilterBy: 'account', accountId: picked('99999') },
				{ piggyBankFilterBy: 'objectGroup', objectGroupId: picked('99999') },
			]) {
				expect((await refused({ operation: 'getAll', ...parameters })).httpCode).toBe('404');
			}
		});
	});

	describe('Update', () => {
		it('changes the name and keeps the accounts and what is saved in them', async () => {
			const first = await account();
			const second = await account();
			const id = await created({
				accounts: accountsOf([first, '100'], [second, '20.5']),
				targetAmount: '300',
			});

			await updated(id, { name: 'Pig renamed' });
			expect((await stored(id)).name).toBe('Pig renamed');
			expect(await saved(id)).toEqual({ [first]: 100, [second]: 20.5 });

			// Why the node sends the accounts back: 6.4.0 wants them on every update.
			const direct = await firefly.api('PUT', `piggy-banks/${id}`, { name: 'Pig renamed again' });
			if (old) {
				expect(direct.status).toBe(422);
				expect(refusedFields(direct.json)).toEqual(['accounts']);
			} else {
				expect(direct.status).toBe(200);
				expect(await saved(id)).toEqual({ [first]: 100, [second]: 20.5 });
			}
		});

		it('clears the target amount, the target date and the notes', async () => {
			const savings = await account();
			const id = await created({
				accounts: accountsOf([savings, '10']),
				targetAmount: '300',
				additionalFields: { notes: 'To be removed', targetDate: '2027-01-01' },
			});
			expect((await stored(id)).notes).toBe('To be removed');

			await updated(id, { notes: '', targetAmount: '', targetDate: '' });
			expect(await stored(id)).toMatchObject({
				notes: null,
				target_amount: null,
				target_date: null,
			});
			expect(await saved(id)).toEqual({ [savings]: 10 });
		});

		it('changes the start date, and sends the target date it has along', async () => {
			const savings = await account();
			const id = await created({
				accounts: accountsOf([savings]),
				additionalFields: { startDate: '2026-01-01', targetDate: '2027-01-01' },
			});

			await updated(id, { startDate: '2026-02-01T08:00:00' });
			const now = await stored(id);
			expect(String(now.start_date)).toContain('2026-02-01');
			expect(String(now.target_date)).toContain('2027-01-01');

			// With the target date along, every version checks the two against
			// each other, which no version does for a start date on its own.
			const backwards = await refused(update(id, { startDate: '2028-01-01' }));
			expect(backwards.httpCode).toBe('422');
			expect(backwards.message).toContain('The target date must be a date after start date');

			// What the node guards against: 6.4.0 fails on a start date that comes
			// without a target date.
			const direct = await firefly.api('PUT', `piggy-banks/${id}`, {
				start_date: '2026-03-01',
				accounts: [{ account_id: savings }],
			});
			if (old) {
				expect(direct.status).toBe(500);
				expect(JSON.stringify(direct.json)).toContain('target_date');
			} else {
				expect(direct.status).toBe(200);
			}
		});

		it('checks a new target date against the start date it has', async () => {
			const savings = await account();
			const id = await created({
				accounts: accountsOf([savings]),
				additionalFields: { startDate: '2026-06-01', targetDate: '2027-01-01' },
			});

			const backwards = await refused(update(id, { targetDate: '2026-01-01' }));
			expect(backwards.httpCode).toBe('422');
			expect(backwards.message).toContain('The target date must be a date after start date');
			expect(String((await stored(id)).target_date)).toContain('2027-01-01');

			await updated(id, { targetDate: '2026-12-01' });
			const now = await stored(id);
			expect(String(now.start_date)).toContain('2026-06-01');
			expect(String(now.target_date)).toContain('2026-12-01');

			// What the node guards against: a target date that comes alone is
			// stored, also when it lies before the start date.
			const direct = await firefly.api('PUT', `piggy-banks/${id}`, {
				target_date: '2026-01-01',
				accounts: [{ account_id: savings }],
			});
			expect(direct.status).toBe(old ? 500 : 200);
			expect(String((await stored(id)).target_date)).toContain('2026-01-01');
		});

		it('takes a piggy bank out of its group where the server allows it', async () => {
			const savings = await account();
			const id = await created({
				accounts: accountsOf([savings]),
				additionalFields: { objectGroup: picked('Pig group one', 'name') },
			});
			expect((await stored(id)).object_group_title).toBe('Pig group one');

			await updated(id, { objectGroup: picked('Pig group two', 'name') });
			// On SQLite, 6.4.0 fails before it gets to the group.
			expect((await stored(id)).object_group_title).toBe(old ? 'Pig group one' : 'Pig group two');

			const out = update(id, { objectGroup: picked('') });
			if (old) {
				// 6.4.0 has no way to take a piggy bank out of its group.
				const error = await refused(out);
				expect(error.httpCode).toBe('422');
				expect(error.message).toContain('The object group title must be at least 1 characters');
				expect((await stored(id)).object_group_title).toBe('Pig group one');
			} else {
				await piggy(out);
				expect(await stored(id)).toMatchObject({
					object_group_id: null,
					object_group_title: null,
				});
			}

			// Why the node sends an empty title: no version takes the null that
			// takes a bill out of its group.
			const direct = await firefly.api('PUT', `piggy-banks/${id}`, {
				object_group_id: null,
				accounts: [{ account_id: savings }],
			});
			expect(direct.status).toBe(422);
			expect(refusedFields(direct.json)).toEqual(['object_group_id']);
		});

		it('moves a piggy bank to another account, and what was saved stays behind', async () => {
			const first = await account();
			const second = await account();
			const id = await created({ accounts: accountsOf([first, '100']) });

			// An account the piggy bank did not have: this works on 6.4.0 too.
			const [record] = await piggy(update(id, { accounts: accountsOf([second, '40']) }));
			expect(record.id).toBe(id);
			expect(await saved(id)).toEqual({ [second]: 40 });
			expect(Number((await stored(id)).current_amount)).toBe(40);
		});

		it('changes what is saved in an account, and takes off one that is not listed', async () => {
			const first = await account();
			const second = await account();
			const id = await created({ accounts: accountsOf([first, '100'], [second, '20']) });

			await updated(id, { accounts: accountsOf([first, '150']) });
			if (old) {
				// On SQLite, 6.4.0 fails before it gets to the accounts.
				expect(await saved(id)).toEqual({ [first]: 100, [second]: 20 });
				return;
			}
			expect(await saved(id)).toEqual({ [first]: 150 });
			expect(Number((await stored(id)).current_amount)).toBe(150);

			// An account without an amount keeps what it holds, and a new one starts empty.
			await piggy(update(id, { accounts: accountsOf([first], [second]) }));
			expect(await saved(id)).toEqual({ [first]: 150, [second]: 0 });

			// Newer versions keep the amount within what the account has free.
			const tooMuch = await refused(update(id, { accounts: accountsOf([first, '5000']) }));
			expect(tooMuch.httpCode).toBe('422');
			expect(tooMuch.message).toContain('This amount cannot be added to the piggy bank');
			expect(await saved(id)).toEqual({ [first]: 150, [second]: 0 });
		});

		it('refuses to empty the name, which Firefly III cannot do', async () => {
			const savings = await account();
			const id = await created({ name: 'Pig keeps its name', accounts: accountsOf([savings]) });
			const error = await refused(update(id, { name: '' }));
			expect(error.message).toBe("'Name' cannot be empty");
			// What the server would have answered to the null the node did not send.
			const direct = await firefly.api('PUT', `piggy-banks/${id}`, {
				name: null,
				accounts: [{ account_id: savings }],
			});
			expect(direct.status).toBe(422);
			expect((await stored(id)).name).toBe('Pig keeps its name');
		});
	});

	describe('Get Events', () => {
		it('returns what transfers added and took out, by piggy bank and by transaction', async () => {
			const savings = await account();
			const checking = await account();
			const id = await created({ accounts: accountsOf([savings]), targetAmount: '500' });
			const transfer = (amount: string, source: string, destination: string) =>
				firefly.create('transactions', {
					transactions: [
						{
							type: 'transfer',
							date: '2026-03-01',
							amount,
							description: named('transfer'),
							source_id: source,
							destination_id: destination,
							piggy_bank_id: id,
						},
					],
				});
			const into = await transfer('25', checking, savings);
			const out = await transfer('10', savings, checking);
			expect(await saved(id)).toEqual({ [savings]: 15 });

			const fields = { output: 'selectedFields', fields: 'amount,transaction_group_id' };
			const events = async () =>
				await piggy({
					operation: 'getEvents',
					piggyBankId: picked(id),
					returnAll: true,
					...fields,
				});
			const amountsOf = (list: Json[], transaction: string) =>
				list
					.filter((event) => event.transaction_group_id === transaction)
					.map((event) => Number(event.amount));
			const before = await events();
			// Money that leaves the piggy bank is a negative amount.
			expect(amountsOf(before, into)).toEqual([25]);
			expect(amountsOf(before, out)).toEqual([-10]);

			const ofTransaction = await piggy({
				operation: 'getEvents',
				eventsOf: 'transaction',
				transactionId: picked(into),
			});
			expect(ofTransaction).toHaveLength(1);
			expect(Number(ofTransaction[0].amount)).toBe(25);
			expect(ofTransaction[0].transaction_group_id).toBe(into);
			expect(typeof ofTransaction[0].transaction_journal_id).toBe('string');
			const event = ofTransaction[0].id;

			// Deleting the transaction keeps its event and what was saved. The
			// event no longer says which transaction it came from.
			expect((await firefly.api('DELETE', `transactions/${into}`)).status).toBe(204);
			expect(await saved(id)).toEqual({ [savings]: 15 });
			const kept = (await events()).find((candidate) => candidate.id === event);
			expect(kept).toMatchObject({ transaction_group_id: null });
			expect(Number(kept?.amount)).toBe(25);

			const gone = await refused({
				operation: 'getEvents',
				eventsOf: 'transaction',
				transactionId: picked(into),
			});
			expect(gone.httpCode).toBe('404');
			const unknown = await refused({ operation: 'getEvents', piggyBankId: picked('99999') });
			expect(unknown.httpCode).toBe('404');
		});
	});

	describe('Delete', () => {
		it('deletes the piggy bank and leaves the money in its account', async () => {
			const savings = await account();
			const id = await created({ accounts: accountsOf([savings, '100']) });

			expect(await piggy({ operation: 'delete', piggyBankId: picked(id) })).toEqual([
				{ deleted: true },
			]);
			for (const operation of ['get', 'getEvents', 'delete']) {
				const gone = await refused({ operation, piggyBankId: picked(id) });
				expect(gone.httpCode, operation).toBe('404');
			}
			const kept = await firefly.attributes(`accounts/${savings}`);
			expect(Number(kept.current_balance)).toBe(1000);
		});
	});
});
