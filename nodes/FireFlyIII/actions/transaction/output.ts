import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import {
	flattenRecord,
	readOutputChoice,
	selectFields,
	simplifyRecord,
} from '../../helpers/output';
import { isPlainObject } from '../../helpers/params';

/**
 * A transaction is a group of one or more splits. Firefly III returns the
 * group, with its splits in `transactions`. By default the node returns the
 * same: one item per transaction.
 */

export const FIELDS_DESCRIPTION =
	"Comma-separated names of the fields to return, such as 'amount', 'description' or 'group_title'. A field of a split is returned for every split. The ID is always included.";

/** For the Options collection of the operations that return transactions. */
export const splitOutOption: INodeProperties = {
	displayName: 'Split Out Splits',
	name: 'splitOut',
	type: 'boolean',
	default: false,
	description:
		"Whether to return one item per split instead of one item per transaction. Each item then has the fields of the split, the ID of its transaction as 'transaction_id', and the group title. Has no effect when 'Output' is Raw.",
};

function hasOwn(object: IDataObject, key: string): boolean {
	return Object.prototype.hasOwnProperty.call(object, key);
}

function splitsOf(transaction: IDataObject): IDataObject[] | undefined {
	const splits: unknown = transaction.transactions;
	if (!Array.isArray(splits)) return undefined;
	const list: unknown[] = splits;
	return list.every(isPlainObject) ? list : undefined;
}

/** One object per split, each with the ID and the group title of its transaction. */
function toSplitItems(transaction: IDataObject): IDataObject[] {
	const splits = splitsOf(transaction);
	if (splits === undefined) return [transaction];
	return splits.map((split) => ({
		transaction_id: transaction.id,
		group_title: transaction.group_title ?? null,
		...split,
	}));
}

/**
 * The named fields of a transaction that keeps its splits. A name that is a
 * field of the transaction is taken from it; any other name is looked for in
 * each split.
 */
function selectNested(transaction: IDataObject, fields: string[]): IDataObject {
	const own = fields.filter((field) => field !== 'transactions' && hasOwn(transaction, field));
	const selected = selectFields(transaction, own);

	const splits = splitsOf(transaction);
	if (fields.includes('transactions')) {
		selected.transactions = transaction.transactions;
	} else if (splits !== undefined) {
		const ofSplit = fields.filter((field) => !own.includes(field));
		if (ofSplit.length > 0) {
			selected.transactions = splits.map((split) => selectFields(split, ofSplit));
		}
	}
	return selected;
}

/**
 * Applies the Output parameter and the Split Out Splits option to transaction
 * records as Firefly III returned them.
 */
export function shapeTransactions(
	context: IExecuteFunctions,
	itemIndex: number,
	records: IDataObject[],
	splitOut: boolean,
): IDataObject[] {
	const { mode, fields } = readOutputChoice(context, itemIndex);
	if (mode === 'raw') return records;

	const transactions = records.map(flattenRecord);
	if (!splitOut) {
		return mode === 'simplified'
			? transactions.map(simplifyRecord)
			: transactions.map((transaction) => selectNested(transaction, fields));
	}

	const splits = transactions.flatMap(toSplitItems);
	if (mode === 'simplified') return splits.map(simplifyRecord);
	// Both IDs stay, so an item can always be traced back to its split.
	return splits.map((split) =>
		selectFields(split, ['transaction_id', 'transaction_journal_id', ...fields]),
	);
}

/** A created or updated transaction, simplified, with its splits. */
export function simplifyTransaction(reply: IDataObject): IDataObject {
	return simplifyRecord(isPlainObject(reply.data) ? reply.data : reply);
}
