import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { asRecordId, recordLocator } from '../../helpers/locators';
import { asAmount, describe, isPlainObject } from '../../helpers/params';

/**
 * The accounts a piggy bank saves in: a list, each entry with the account and
 * what is saved in it. Shared by Create and Update.
 *
 * Firefly III takes them as `accounts: [{ account_id, current_amount }]`. The
 * specification says `id`, which the server answers with 422.
 */

/** The Accounts list. `description` says what listing accounts means for the operation. */
export function accountsProperty(description: string): INodeProperties {
	return {
		displayName: 'Accounts',
		name: 'accounts',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		placeholder: 'Add account',
		default: {},
		description,
		options: [
			{
				displayName: 'Account',
				name: 'account',
				values: [
					recordLocator({
						displayName: 'Account',
						name: 'accountId',
						searchListMethod: 'searchPiggyBankAccounts',
						description:
							'An asset account or a liability that holds the money. The piggy bank takes the currency of its first account, and Firefly III refuses an account that uses another.',
					}),
					{
						displayName: 'Saved Amount',
						name: 'savedAmount',
						type: 'string',
						default: '',
						placeholder: 'e.g. 150.00',
						description:
							'How much of the money in this account is set aside for the piggy bank. Leave it empty to start at zero or, on an update, to keep what is saved. Newer versions of Firefly III refuse an amount above what the account has free, and for a new piggy bank they do so with HTTP 500.',
					},
				],
			},
		],
	};
}

function fail(
	context: IExecuteFunctions,
	itemIndex: number,
	message: string,
	description?: string,
): NodeOperationError {
	return new NodeOperationError(context.getNode(), message, { itemIndex, description });
}

/**
 * Reads what an Accounts list holds into the entries Firefly III takes. An
 * entry without a Saved Amount has no `current_amount`: the server answers 422
 * to an empty one.
 */
export function asAccounts(
	context: IExecuteFunctions,
	raw: unknown,
	itemIndex: number,
): IDataObject[] {
	const entries: unknown = isPlainObject(raw) ? raw.account : undefined;
	if (entries === undefined || entries === null) return [];
	const list: unknown[] = Array.isArray(entries) ? entries : [entries];
	if (!list.every(isPlainObject)) {
		throw fail(
			context,
			itemIndex,
			`Accounts must be a list of accounts, but got ${describe(entries)}`,
		);
	}

	const seen = new Set<string>();
	return list.map((entry, index) => {
		const id = asRecordId(context, entry.accountId, itemIndex, 'Account');
		if (id === undefined) {
			throw fail(context, itemIndex, `Account is required in entry ${index + 1} of Accounts`);
		}
		// Firefly III keeps the last of two entries for one account, or fails.
		if (seen.has(id)) {
			throw fail(
				context,
				itemIndex,
				`Account ${id} is listed twice in Accounts`,
				'List each account of the piggy bank once.',
			);
		}
		seen.add(id);

		const saved = asAmount(context, entry.savedAmount, itemIndex, 'Saved Amount');
		return saved === undefined ? { account_id: id } : { account_id: id, current_amount: saved };
	});
}

/**
 * The accounts of a piggy bank as Firefly III returned it, to send back on an
 * update. Without the amounts: an account that comes without one keeps what is
 * saved in it, even when a transfer changed that in the meantime.
 */
export function linkedAccounts(attributes: IDataObject): IDataObject[] {
	const accounts: unknown[] = Array.isArray(attributes.accounts) ? attributes.accounts : [];
	const linked: IDataObject[] = [];
	for (const account of accounts) {
		const id: unknown = isPlainObject(account) ? account.account_id : undefined;
		if (typeof id === 'string' || typeof id === 'number') linked.push({ account_id: String(id) });
	}
	return linked;
}
