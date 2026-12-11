import { describe, expect, it } from 'vitest';

import { connect, picked, servers } from './support.mjs';

// The Account resource against real servers. Every expectation here was seen
// on Firefly III 6.4.0 and 6.7.17; where the two differ, the test says so.

describe.each(servers)('Account on Firefly III $version', (server) => {
	const firefly = connect(server);
	const account = (parameters: Record<string, unknown>) =>
		firefly.run({ resource: 'account', ...parameters });
	const refused = (parameters: Record<string, unknown>) =>
		firefly.fail({ resource: 'account', ...parameters });
	const stored = (id: unknown) => firefly.attributes(`accounts/${String(id)}`);

	/** Creates an account with the node and returns its ID. */
	async function created(parameters: Record<string, unknown>): Promise<string> {
		const [record] = await account({ operation: 'create', ...parameters });
		expect(typeof record.id).toBe('string');
		return String(record.id);
	}

	const loan = (name: string, more: Record<string, unknown> = {}) =>
		created({ name, accountType: 'liability', ...more });

	describe('Create', () => {
		it('creates an asset account from a name alone', async () => {
			const [record] = await account({ operation: 'create', name: 'Checking' });
			expect(record).toMatchObject({
				name: 'Checking',
				type: 'asset',
				account_role: 'defaultAsset',
				active: true,
			});
		});

		it('stores every additional field', async () => {
			const id = await created({
				name: 'Savings',
				accountRole: 'savingAsset',
				additionalFields: {
					accountNumber: '7009312345678',
					active: true,
					bic: 'BOFAUS3N',
					currency: picked('EUR', 'code'),
					iban: 'GB98MIDL07009312345678',
					includeNetWorth: false,
					latitude: 51.98,
					longitude: 5.9,
					zoomLevel: 6,
					notes: 'Shared with Sam',
					openingBalance: '1250.00',
					openingBalanceDate: '2026-01-01T00:00:00',
					order: 1,
					virtualBalance: '500.00',
				},
			});
			const now = await stored(id);
			expect(now).toMatchObject({
				account_role: 'savingAsset',
				account_number: '7009312345678',
				bic: 'BOFAUS3N',
				currency_code: 'EUR',
				iban: 'GB98MIDL07009312345678',
				include_net_worth: false,
				notes: 'Shared with Sam',
				zoom_level: 6,
			});
			expect(Number(now.latitude)).toBeCloseTo(51.98);
			expect(Number(now.longitude)).toBeCloseTo(5.9);
			expect(Number(now.opening_balance)).toBe(1250);
			expect(String(now.opening_balance_date)).toContain('2026-01-01');
			expect(Number(now.virtual_balance)).toBe(500);
		});

		it.each(['cashWalletAsset', 'defaultAsset', 'savingAsset', 'sharedAsset'])(
			'creates an asset account with the role %s',
			async (accountRole) => {
				const id = await created({ name: `Role ${accountRole}`, accountRole });
				expect((await stored(id)).account_role).toBe(accountRole);
			},
		);

		it('creates a credit card', async () => {
			const id = await created({
				name: 'Card',
				accountRole: 'ccAsset',
				creditCardType: 'monthlyFull',
				monthlyPaymentDate: '2026-01-15T00:00:00',
			});
			const now = await stored(id);
			expect(now.account_role).toBe('ccAsset');
			// 6.4.0 stores the two card fields and does not return them.
			if (typeof now.monthly_payment_date === 'string') {
				expect(now.credit_card_type).toBe('monthlyFull');
				expect(now.monthly_payment_date).toContain('2026-01-15');
			}
		});

		it('creates expense and revenue accounts', async () => {
			const market = await created({ name: 'Market', accountType: 'expense' });
			const employer = await created({ name: 'Employer', accountType: 'revenue' });
			expect((await stored(market)).type).toBe('expense');
			expect((await stored(employer)).type).toBe('revenue');
		});

		it.each(['half-year', 'monthly', 'quarterly', 'weekly', 'yearly'])(
			'creates a liability with interest charged %s',
			async (interestPeriod) => {
				const id = await loan(`Loan ${interestPeriod}`, { interest: '5.3', interestPeriod });
				const now = await stored(id);
				expect(now).toMatchObject({
					type: 'liabilities',
					liability_type: 'loan',
					liability_direction: 'debit',
					interest_period: interestPeriod,
				});
				expect(Number(now.interest)).toBe(5.3);
			},
		);

		it('creates a liability without interest, with the defaults n8n fills in', async () => {
			const id = await loan('Owed to me', {
				liabilityType: 'mortgage',
				liabilityDirection: 'credit',
			});
			expect(await stored(id)).toMatchObject({
				liability_type: 'mortgage',
				liability_direction: 'credit',
			});
		});

		it('passes on why Firefly III refused, in its own words', async () => {
			await created({ name: 'Taken' });
			const duplicate = await refused({ operation: 'create', name: 'Taken' });
			expect(duplicate.httpCode).toBe('422');
			expect(duplicate.message).toContain('This account name is already in use');

			const undated = await refused({
				operation: 'create',
				name: 'Undated',
				additionalFields: { openingBalance: '10' },
			});
			expect(undated.httpCode).toBe('422');
			expect(undated.message).toContain('opening_balance_date');
		});
	});

	describe('Get, Get Many and Search', () => {
		it('gets one account, simplified, raw or with selected fields', async () => {
			const id = await created({ name: 'Read me' });
			const get = { operation: 'get', accountId: picked(id) };

			const [simplified] = await account(get);
			expect(simplified).toMatchObject({ id, name: 'Read me', type: 'asset' });
			expect(simplified).not.toHaveProperty('attributes');

			const [raw] = await account({ ...get, output: 'raw' });
			expect(raw).toMatchObject({ id, type: 'accounts', attributes: { name: 'Read me' } });

			const [selected] = await account({ ...get, output: 'selectedFields', fields: 'name' });
			expect(selected).toEqual({ id, name: 'Read me' });
		});

		it.each(['asset', 'expense', 'liabilities', 'revenue'])(
			'lists the accounts of the type %s',
			async (typeFilter) => {
				await created({ name: `Listed asset for ${typeFilter}` });
				await created({ name: `Listed expense for ${typeFilter}`, accountType: 'expense' });
				await created({ name: `Listed revenue for ${typeFilter}`, accountType: 'revenue' });
				await loan(`Listed loan for ${typeFilter}`);

				const list = await account({
					operation: 'getAll',
					returnAll: true,
					filters: { typeFilter },
				});
				expect(list.length).toBeGreaterThan(0);
				expect([...new Set(list.map((record) => record.type))]).toEqual([typeFilter]);
			},
		);

		it('lists every account, the cash accounts, and stops at the limit', async () => {
			await created({ name: 'One more' });
			await created({ name: 'And another' });
			const all = await account({ operation: 'getAll', returnAll: true });
			expect(all.length).toBeGreaterThan(2);

			const two = await account({ operation: 'getAll', limit: 2 });
			expect(two).toHaveLength(2);

			const cash = await account({ operation: 'getAll', filters: { typeFilter: 'cash' } });
			expect(cash.every((record) => record.type === 'cash')).toBe(true);

			const dated = await account({
				operation: 'getAll',
				limit: 2,
				filters: { balanceDate: '2026-06-01T00:00:00' },
			});
			expect(dated).toHaveLength(2);
		});

		it('searches by name, IBAN, number and ID', async () => {
			const id = await created({
				name: 'Findable account',
				additionalFields: { iban: 'NL02ABNA0123456789', accountNumber: '998877665544' },
			});
			const search = async (query: string, searchIn: string, typeFilter = 'all') =>
				(await account({ operation: 'search', query, searchIn, typeFilter })).map(
					(record) => record.id,
				);

			expect(await search('indable acc', 'name')).toEqual([id]);
			expect(await search('indable acc', 'all')).toEqual([id]);
			expect(await search('NL02ABNA', 'iban')).toEqual([id]);
			expect(await search(id, 'id')).toEqual([id]);
			// The number is the one field that must match in full.
			expect(await search('998877665544', 'number')).toEqual([id]);
			expect(await search('9988', 'number')).toEqual([]);

			expect(await search('indable acc', 'name', 'asset')).toEqual([id]);
			expect(await search('indable acc', 'name', 'expense')).toEqual([]);
		});
	});

	describe('Update', () => {
		it('changes only the fields that were added', async () => {
			const id = await created({
				name: 'Before',
				additionalFields: { iban: 'DE89370400440532013000', notes: 'Keep me' },
			});
			const [record] = await account({
				operation: 'update',
				accountId: picked(id),
				updateFields: { name: 'After' },
			});
			expect(record).toMatchObject({ id, name: 'After' });
			expect(await stored(id)).toMatchObject({
				name: 'After',
				iban: 'DE89370400440532013000',
				notes: 'Keep me',
			});
		});

		it('clears a field that was added and left empty', async () => {
			const id = await created({
				name: 'To clear',
				additionalFields: {
					accountNumber: '111',
					bic: 'DEUTDEFF',
					iban: 'FR1420041010050500013M02606',
					notes: 'Some notes',
					openingBalance: '80',
					openingBalanceDate: '2026-01-01T00:00:00',
					virtualBalance: '25',
				},
			});
			await account({
				operation: 'update',
				accountId: picked(id),
				updateFields: {
					accountNumber: '',
					bic: '',
					iban: '',
					notes: '',
					openingBalance: '',
					virtualBalance: '',
				},
			});
			const now = await stored(id);
			expect(now).toMatchObject({ account_number: null, bic: null, iban: null, notes: null });
			expect(Number(now.virtual_balance ?? 0)).toBe(0);
			expect(Number(now.opening_balance ?? 0)).toBe(0);
		});

		it('sets a place only as a whole', async () => {
			const id = await created({ name: 'Somewhere' });
			await account({
				operation: 'update',
				accountId: picked(id),
				updateFields: { latitude: 52.37, longitude: 4.89, zoomLevel: 10 },
			});
			const now = await stored(id);
			expect(Number(now.latitude)).toBeCloseTo(52.37);
			expect(Number(now.longitude)).toBeCloseTo(4.89);
			expect(now.zoom_level).toBe(10);

			const partial = await refused({
				operation: 'update',
				accountId: picked(id),
				updateFields: { zoomLevel: 3 },
			});
			expect(partial.message).toBe("'Latitude', 'Longitude' and 'Zoom Level' must be set together");
		});

		it('changes a liability: its type, direction, interest and opening balance', async () => {
			const id = await loan('Car loan', { interest: '5', interestPeriod: 'monthly' });
			await account({
				operation: 'update',
				accountId: picked(id),
				updateFields: { liabilityType: 'debt', liabilityDirection: 'credit', interest: '1.5' },
			});
			const changed = await stored(id);
			expect(changed).toMatchObject({ liability_type: 'debt', liability_direction: 'credit' });
			expect(Number(changed.interest)).toBe(1.5);

			// Firefly III answers 500 to this unless it gets the direction again. The node sends it.
			await account({
				operation: 'update',
				accountId: picked(id),
				updateFields: { openingBalance: '500', openingBalanceDate: '2026-01-01T00:00:00' },
			});
			const withBalance = await stored(id);
			expect(Math.abs(Number(withBalance.opening_balance))).toBe(500);
			expect(withBalance.liability_direction).toBe('credit');
		});

		it.each(['daily', 'monthly', 'yearly'])(
			'changes the interest period to %s',
			async (interestPeriod) => {
				const id = await loan(`Period ${interestPeriod}`, {
					interest: '3',
					interestPeriod: 'quarterly',
				});
				await account({
					operation: 'update',
					accountId: picked(id),
					updateFields: { interestPeriod },
				});
				expect((await stored(id)).interest_period).toBe(interestPeriod);
			},
		);
	});

	describe('Delete', () => {
		it('deletes an account, and says so when there is none', async () => {
			const id = await created({ name: 'Short-lived' });
			expect(await account({ operation: 'delete', accountId: picked(id) })).toEqual([
				{ deleted: true },
			]);

			const gone = await refused({ operation: 'get', accountId: picked(id) });
			expect(gone.httpCode).toBe('404');
			const again = await refused({ operation: 'delete', accountId: picked(id) });
			expect(again.httpCode).toBe('404');
		});
	});

	describe('Pickers', () => {
		it('offer accounts and currencies', async () => {
			const id = await created({ name: 'Pick me' });
			expect(await firefly.search('searchAccounts', 'Pick m')).toEqual([
				{ name: 'Pick me (Asset account)', value: id },
			]);
			const currencies = await firefly.search('searchCurrencies', 'Euro');
			expect(currencies).toContainEqual({ name: 'Euro (EUR)', value: 'EUR' });
		});
	});
});
