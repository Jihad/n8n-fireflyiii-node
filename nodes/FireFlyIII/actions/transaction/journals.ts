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
				? asRecordId(context, String(raw), itemIndex, 'Journal ID')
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
 * The journal of a transaction that an operation works on: the one of its
 * first split, or the one that was asked for when the transaction has it.
 *
 * @param wanted A journal ID the user gave, for a transaction with several splits.
 * @param label The name of the field that holds `wanted`, for the error.
 */
export async function journalOf(
	context: IExecuteFunctions,
	transactionId: string,
	wanted: string | undefined,
	itemIndex: number,
	traceId: string | undefined,
	label: string,
): Promise<string> {
	const ids = await journalIdsOf(context, transactionId, itemIndex, traceId);
	if (wanted === undefined) return ids[0];
	if (ids.includes(wanted)) return wanted;
	throw new NodeOperationError(
		context.getNode(),
		`${label} ${wanted} is not a split of the transaction ${transactionId}`,
		{
			itemIndex,
			description: `The transaction has the ${ids.length === 1 ? 'journal ID' : 'journal IDs'} ${ids.join(', ')}. A journal ID is the transaction_journal_id of a split, not the ID of the transaction.`,
		},
	);
}
