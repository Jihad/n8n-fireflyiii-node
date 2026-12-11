import { accountTypesFor } from '../transaction/types';

/**
 * The value of `types` that narrows an account search to the accounts a
 * recurrence of this type can use on that side. Withdrawals and deposits take
 * what a transaction of their type takes. A transfer takes asset accounts only:
 * 6.4.0 and 6.7.17 refuse a liability on either side, which a transaction
 * allows. `undefined` when the type is not known, which leaves the search
 * unrestricted.
 */
export function recurrenceAccountTypesFor(
	side: 'source' | 'destination',
	type: unknown,
): string | undefined {
	if (type === 'transfer') return 'Asset account';
	if (type === 'withdrawal' || type === 'deposit') return accountTypesFor(side, type);
	return undefined;
}
