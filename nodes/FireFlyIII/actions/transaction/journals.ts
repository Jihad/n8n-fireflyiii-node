import type { IExecuteFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { asRecordId } from '../../helpers/locators';
import { isPlainObject } from '../../helpers/params';
import { apiRequest } from '../../transport';

/**
 * The journal IDs of a transaction, in the order of its splits.
 *
 * A transaction holds one or more splits, and each split is a journal with an
 * ID of its own. An attachment and a link belong to a journal, while the node
 * names a transaction by the ID of the transaction everywhere. Both are small
 * numbers, and Firefly III cannot tell when one is sent in place of the other.
 * So the operations that need a journal take the transaction and ask here.
 */
export async function journalIdsOf(
	context: IExecuteFunctions,
	transactionId: string,
	itemIndex: number,
	traceId: string | undefined,
): Promise<string[]> {
	const reply = await apiRequest(context, {
		method: 'GET',
		path: ['transactions', transactionId],
		itemIndex,
		traceId,
	});
	const attributes = isPlainObject(reply.data) ? reply.data.attributes : undefined;
	const splits: unknown = isPlainObject(attributes) ? attributes.transactions : undefined;
	const ids: string[] = [];
	for (const split of Array.isArray(splits) ? splits : []) {
		const raw: unknown = isPlainObject(split) ? split.transaction_journal_id : undefined;
		const id =
			typeof raw === 'string' || typeof raw === 'number'
				? asRecordId(context, String(raw), itemIndex, 'Split')
				: undefined;
		if (id !== undefined) ids.push(id);
	}
	if (ids.length === 0) {
		throw new NodeOperationError(
			context.getNode(),
			`Firefly III returned the transaction ${transactionId} without its splits`,
			{ itemIndex },
		);
	}
	return ids;
}

/**
 * The journal of a transaction that an operation works on: the one of the
 * split that was created first, or the one that was asked for when the
 * transaction has it.
 *
 * The first is the one with the lowest ID, not the first in the reply: Firefly
 * III returns the splits in another order than they were created in (seen on
 * 6.4.0 and 6.7.17).
 *
 * @param wanted A split ID the user gave, for a transaction with several splits.
 * @param label The name of the field that holds `wanted`, for the error.
 * @param current The journal a record is on now, for an update. It stays when
 *   no split was asked for and the transaction has it: naming the transaction
 *   of a record again must not move the record to another split.
 */
export async function journalOf(
	context: IExecuteFunctions,
	transactionId: string,
	wanted: string | undefined,
	itemIndex: number,
	traceId: string | undefined,
	label: string,
	current?: string,
): Promise<string> {
	const ids = await journalIdsOf(context, transactionId, itemIndex, traceId);
	if (wanted === undefined) {
		if (current !== undefined && ids.includes(current)) return current;
		return ids.reduce((first, id) => (Number(id) < Number(first) ? id : first));
	}
	if (ids.includes(wanted)) return wanted;
	throw new NodeOperationError(
		context.getNode(),
		`'${label}' ${wanted} is not a split of the transaction ${transactionId}`,
		{
			itemIndex,
			description: `The transaction has the ${ids.length === 1 ? 'split' : 'splits'} ${ids.join(', ')}. A split ID is the 'transaction_journal_id' of a split, not the ID of the transaction.`,
		},
	);
}
