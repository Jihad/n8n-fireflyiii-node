import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import type { ShowFor } from '../../helpers/descriptions';
import type { Field } from '../../helpers/fields';
import { asEnteredId, asRecordId, recordLocator } from '../../helpers/locators';
import { isPlainObject } from '../../helpers/params';
import { journalOf } from '../transaction/journals';

/**
 * A link joins two journals (splits), not two transactions. The node takes
 * the transactions, as everywhere else, and looks up the journal: the one of
 * the split that was created first, or the one a Split ID field names. See
 * `../transaction/journals.ts`.
 *
 * Which side is which: Firefly III stores `inward_id` as the source of the
 * link and `outward_id` as its destination, and on the page of the source it
 * shows the outward phrase of the type. So the inward transaction "(partially)
 * refunds" the outward one, which "is (partially) refunded by" it. Read in the
 * source of 6.4.0 and 6.7.17 (`LinkTypeRepository::storeLink`,
 * `TransactionGroupRepository::getLinks`); the specification says it the other
 * way round.
 */

export type Side = 'inward' | 'outward';

const SIDE_LABEL: Record<Side, string> = { inward: 'Inward', outward: 'Outward' };

/**
 * The link type. Always sent by ID: on 6.4.0 an update by name stores type 0.
 * Required on Create; inside Update Fields (no `show`) a picker is optional,
 * or n8n reports it as missing.
 */
export function linkTypeField(show?: ShowFor): Field {
	return {
		property: recordLocator({
			displayName: 'Link Type',
			name: 'linkType',
			searchListMethod: 'searchLinkTypes',
			description:
				'How the two transactions are related, such as Refund or Paid. The list says what the inward transaction does to the outward one.',
			required: show !== undefined,
			...(show === undefined ? {} : { displayOptions: { show } }),
		}),
		kind: 'record',
		api: 'link_type_id',
		// A link always has a type: 6.4.0 answers HTTP 500 to an update without one.
		clear: false,
	};
}

export const notesField: Field = {
	property: {
		displayName: 'Notes',
		name: 'notes',
		type: 'string',
		default: '',
		typeOptions: { rows: 2 },
		description: 'Notes on the link',
	},
	kind: 'text',
	api: 'notes',
};

/** The Transaction picker of one side. It stores the ID of the transaction. */
export function transactionPicker(side: Side, show?: ShowFor): INodeProperties {
	// Inside Update Fields (no `show`) a picker is optional, as for the link type.
	const description =
		side === 'inward'
			? 'The transaction the link starts from: the one that "refunds" or "pays for" the outward transaction'
			: 'The transaction the link points at: the one that "is refunded by" or "is paid for by" the inward transaction';
	return recordLocator({
		displayName: `${SIDE_LABEL[side]} Transaction`,
		name: `${side}Transaction`,
		searchListMethod: 'searchTransactions',
		description,
		required: show !== undefined,
		...(show === undefined ? {} : { displayOptions: { show } }),
	});
}

/**
 * The Split ID field of one side, for a transaction with several splits.
 *
 * @param onUpdate An update leaves a link on the split it is on, when that is a split of the transaction.
 */
export function splitProperty(side: Side, onUpdate = false): INodeProperties {
	const what = `For an ${side} transaction with several splits: the ID of the split to link, which Firefly III returns as 'transaction_journal_id'.`;
	return {
		displayName: `${SIDE_LABEL[side]} Split ID`,
		name: `${side}SplitId`,
		type: 'string',
		default: '',
		placeholder: 'e.g. 17',
		description: onUpdate
			? `${what} Without it, the link stays on the split it is on when that is a split of this transaction, and goes to the split that was created first otherwise.`
			: `${what} Without it, the split that was created first is linked.`,
	};
}

/** The label of a Split ID field, for errors. */
export const splitLabel = (side: Side) => `${SIDE_LABEL[side]} Split ID`;

/** One side of a link as the user gave it: a transaction and, maybe, one of its journals. */
export interface SideReference {
	side: Side;
	transactionId: string;
	wanted?: string;
}

/**
 * Reads one side without asking the server, so that every parameter is
 * checked before the first request. `undefined` when the transaction is
 * empty; a Split field without its transaction is refused.
 */
export function readSide(
	context: IExecuteFunctions,
	side: Side,
	transaction: unknown,
	split: unknown,
	itemIndex: number,
): SideReference | undefined {
	const label = `${SIDE_LABEL[side]} Transaction`;
	const transactionId = asRecordId(context, transaction, itemIndex, label);
	const wanted = asEnteredId(context, split, itemIndex, splitLabel(side));
	if (transactionId === undefined) {
		if (wanted === undefined) return undefined;
		throw new NodeOperationError(
			context.getNode(),
			`'${splitLabel(side)}' needs '${label}' as well`,
			{
				itemIndex,
				description: `A link names the splits it joins, not their transactions, so the split is looked up in the transaction you give. Add '${label}'.`,
			},
		);
	}
	return { side, transactionId, wanted };
}

/** Like `readSide`, for a side that must be given. */
export function readRequiredSide(
	context: IExecuteFunctions,
	side: Side,
	transaction: unknown,
	split: unknown,
	itemIndex: number,
): SideReference {
	const reference = readSide(context, side, transaction, split, itemIndex);
	if (reference !== undefined) return reference;
	throw new NodeOperationError(context.getNode(), `'${SIDE_LABEL[side]} Transaction' is required`, {
		itemIndex,
		description: 'Choose the transaction from the list or enter its ID.',
	});
}

/**
 * The journal of one side: the one that was created first, or the one its
 * Split ID field names when the transaction has it. One read of the transaction.
 *
 * @param current The journal the link has on that side now, for an update.
 */
export async function journalOfSide(
	context: IExecuteFunctions,
	reference: SideReference,
	itemIndex: number,
	traceId: string | undefined,
	current?: string,
): Promise<string> {
	return await journalOf(
		context,
		reference.transactionId,
		reference.wanted,
		itemIndex,
		traceId,
		splitLabel(reference.side),
		current,
	);
}

/**
 * Example fields for Selected Fields. `inward_id` and `outward_id` are split
 * IDs, the `transaction_journal_id` of a split.
 */
export const LINK_EXAMPLE_FIELDS = 'link_type_id,inward_id,outward_id';

export const LINK_FIELDS_DESCRIPTION =
	"Comma-separated names of the fields to return. The ID is always included. 'inward_id' and 'outward_id' are split IDs: the 'transaction_journal_id' of a split, not the ID of a transaction.";

/** There is no list of links to pick from, so a link is named by its ID. */
export function linkIdProperty(show: ShowFor): INodeProperties {
	return {
		displayName: 'Transaction Link ID',
		name: 'transactionLinkId',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'e.g. 42',
		description: 'The ID of the link, as Create and Get Many return it',
		displayOptions: { show },
	};
}

/** The path of one link, from the Transaction Link ID parameter. */
export function linkPath(context: IExecuteFunctions, itemIndex: number): string[] {
	const raw: unknown = context.getNodeParameter('transactionLinkId', itemIndex, '');
	const id = asEnteredId(context, raw, itemIndex, 'Transaction Link ID');
	if (id === undefined) {
		throw new NodeOperationError(context.getNode(), "'Transaction Link ID' is required", {
			itemIndex,
		});
	}
	return ['transaction-links', id];
}

/** The attributes of a link as Firefly III stores them, from a reply. */
export function storedLink(reply: IDataObject): IDataObject {
	const attributes = isPlainObject(reply.data) ? reply.data.attributes : undefined;
	return isPlainObject(attributes) ? attributes : {};
}
