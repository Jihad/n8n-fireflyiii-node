import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';

import type { ShowFor } from '../../helpers/descriptions';
import type { Field } from '../../helpers/fields';
import { asEnteredId, recordLocator } from '../../helpers/locators';
import { describe, isEmpty, isPlainObject, quoted } from '../../helpers/params';

/** A kind of record that can have attachments. */
export interface Parent {
	/** The value of Attached To and of Attach To. */
	value: string;
	displayName: string;
	/** The first part of the address of its list, as in `/bills/{id}/attachments`. */
	segment: string;
	/**
	 * What a new attachment names it by, in `attachable_type`. Lower case gives
	 * 422. A file belongs to one split of a transaction, which is a journal.
	 */
	attachableType: string;
	/** Name of the record picker. */
	parameter: string;
	searchListMethod: string;
	/** A tag is given by its name or its ID. */
	byName?: true;
}

/**
 * The seven kinds of record Firefly III attaches files to. Each has a list of
 * its attachments, which comes in pages. Checked on 6.4.0 and 6.7.17.
 */
export const PARENTS: Parent[] = [
	{
		value: 'account',
		displayName: 'Account',
		segment: 'accounts',
		attachableType: 'Account',
		parameter: 'accountId',
		searchListMethod: 'searchAccounts',
	},
	{
		value: 'bill',
		displayName: 'Bill',
		segment: 'bills',
		attachableType: 'Bill',
		parameter: 'billId',
		searchListMethod: 'searchBills',
	},
	{
		value: 'budget',
		displayName: 'Budget',
		segment: 'budgets',
		attachableType: 'Budget',
		parameter: 'budgetId',
		searchListMethod: 'searchBudgets',
	},
	{
		value: 'category',
		displayName: 'Category',
		segment: 'categories',
		attachableType: 'Category',
		parameter: 'categoryId',
		searchListMethod: 'searchCategories',
	},
	{
		value: 'piggyBank',
		displayName: 'Piggy Bank',
		segment: 'piggy-banks',
		attachableType: 'PiggyBank',
		parameter: 'piggyBankId',
		searchListMethod: 'searchPiggyBanks',
	},
	{
		value: 'tag',
		displayName: 'Tag',
		segment: 'tags',
		attachableType: 'Tag',
		parameter: 'tag',
		searchListMethod: 'searchTags',
		byName: true,
	},
	{
		value: 'transaction',
		displayName: 'Transaction',
		segment: 'transactions',
		// `Transaction` is taken too, but it is not the transaction of the API.
		attachableType: 'TransactionJournal',
		parameter: 'transactionId',
		searchListMethod: 'searchTransactions',
	},
];

/** The record picker of each kind, shown when `selector` holds that kind. */
export function parentPickers(show: ShowFor, selector: string): INodeProperties[] {
	return PARENTS.map((parent) =>
		recordLocator({
			displayName: parent.displayName,
			name: parent.parameter,
			searchListMethod: parent.searchListMethod,
			enterBy: parent.byName ? 'nameOrId' : 'id',
			displayOptions: { show: { ...show, [selector]: [parent.value] } },
		}),
	);
}

/**
 * The fields of an attachment that can be written, each declared once.
 *
 * Seen on 6.4.0 and 6.7.17: none of them can be cleared. `null` and an empty
 * text give 422 on create and on update, so a create leaves an empty field
 * out and an update refuses it.
 */

export const fileNameField: Field = {
	property: {
		displayName: 'File Name',
		name: 'fileName',
		type: 'string',
		default: '',
		placeholder: 'e.g. receipt.pdf',
		description:
			'The name the attachment has in Firefly III. Firefly III works out the type of the file from its content, not from this name.',
	},
	kind: 'text',
	api: 'filename',
	clear: false,
};

export const titleField: Field = {
	property: {
		displayName: 'Title',
		name: 'title',
		type: 'string',
		default: '',
		placeholder: 'e.g. Receipt of the hardware store',
		description: 'What Firefly III shows in place of the file name',
	},
	kind: 'text',
	api: 'title',
	clear: false,
};

export const notesField: Field = {
	property: {
		displayName: 'Notes',
		name: 'notes',
		type: 'string',
		typeOptions: { rows: 4 },
		default: '',
	},
	kind: 'text',
	api: 'notes',
	clear: false,
};

/** What a create and an update send as JSON. The file goes in a request of its own. */
export const TEXT_FIELDS: Field[] = [fileNameField, titleField, notesField];

/** There is no search for attachments, so an attachment is named by its ID. */
export function attachmentIdProperty(show: ShowFor): INodeProperties {
	return {
		displayName: 'Attachment ID',
		name: 'attachmentId',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'e.g. 42',
		description: 'The ID of the attachment, as Get Many returns it',
		displayOptions: { show },
	};
}

/** The ID in the Attachment ID parameter. */
export function readAttachmentId(context: IExecuteFunctions, itemIndex: number): string {
	const raw: unknown = context.getNodeParameter('attachmentId', itemIndex, '');
	const id = asEnteredId(context, raw, itemIndex, 'Attachment ID');
	if (id === undefined) {
		throw new NodeOperationError(context.getNode(), "'Attachment ID' is required", { itemIndex });
	}
	return id;
}

/** The record in a reply, or the reply itself when it is not one. */
export function recordOf(reply: IDataObject): IDataObject {
	return isPlainObject(reply.data) ? reply.data : reply;
}

/** A file of the input item: its bytes, and the name n8n has for it. */
export interface InputFile {
	data: Buffer;
	fileName?: string;
}

/**
 * Reads the file in a binary field of the input item, whole and into memory.
 *
 * An empty file is refused here, before any request: n8n would leave the empty
 * body out, and Firefly III answers 422 without a reason to an upload without
 * a body (6.4.0 and 6.7.17).
 *
 * @param field What the parameter holds: the name of the binary field.
 * @param label The name of the parameter, for the error.
 */
export async function readInputFile(
	context: IExecuteFunctions,
	field: unknown,
	itemIndex: number,
	label: string,
): Promise<InputFile> {
	if (isEmpty(field)) {
		throw new NodeOperationError(context.getNode(), `${quoted(label)} is required`, {
			itemIndex,
			description: 'Enter the name of the binary field of the input item that holds the file.',
		});
	}
	if (typeof field !== 'string') {
		throw new NodeOperationError(
			context.getNode(),
			`${quoted(label)} must be the name of a binary field, but got ${describe(field)}`,
			{ itemIndex },
		);
	}
	const name = field.trim();
	// Fails with n8n's own message when the item has no such field.
	const { fileName } = context.helpers.assertBinaryData(itemIndex, name);
	const data = await context.helpers.getBinaryDataBuffer(itemIndex, name);
	if (data.length === 0) {
		throw new NodeOperationError(
			context.getNode(),
			`The file in the binary field "${name}" is empty`,
			{ itemIndex, description: 'Firefly III takes no empty file. Nothing was sent.' },
		);
	}
	return {
		data,
		fileName: typeof fileName === 'string' && fileName.trim() !== '' ? fileName.trim() : undefined,
	};
}

/**
 * Adds to the error of a request what it left behind, where the reply of the
 * server cannot know it. The sentence goes into the message, which is all that
 * an AI agent and a continue-on-fail item get to see.
 */
export function withOutcome(error: unknown, outcome: string, advice?: string): unknown {
	if (!(error instanceof NodeApiError) && !(error instanceof NodeOperationError)) return error;
	error.message = `${error.message.replace(/\.\s*$/, '')}. ${outcome}`;
	if (advice !== undefined) {
		error.description =
			typeof error.description === 'string' && error.description !== ''
				? `${error.description} ${advice}`
				: advice;
	}
	return error;
}
