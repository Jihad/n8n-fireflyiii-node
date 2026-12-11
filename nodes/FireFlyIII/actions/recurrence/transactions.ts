import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { fieldProperties, fieldsToBody, requireFields } from '../../helpers/fields';
import { asRecordId } from '../../helpers/locators';
import { asBoolean, describe, isPlainObject } from '../../helpers/params';
import { TRANSACTION_FIELDS, TRANSACTION_OPTIONAL, TRANSACTION_REQUIRED } from './fields';

/**
 * The transactions of a recurrence: what it creates each time it repeats.
 * Firefly III stores several, and creates them together as the splits of one
 * transaction.
 */

function fail(
	context: IExecuteFunctions,
	itemIndex: number,
	message: string,
	description?: string,
) {
	return new NodeOperationError(context.getNode(), message, { itemIndex, description });
}

/** The Transactions list of Create. */
export function newTransactionsProperty(
	displayOptions: INodeProperties['displayOptions'],
): INodeProperties {
	return {
		displayName: 'Transactions',
		name: 'transactions',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true, sortable: true },
		placeholder: 'Add transaction',
		default: {},
		required: true,
		description:
			'What the recurrence creates each time. Two or more become the splits of one transaction.',
		displayOptions,
		options: [
			{
				displayName: 'Transaction',
				name: 'transaction',
				values: [
					...TRANSACTION_REQUIRED.map((field) => ({ ...field.property, required: true })),
					{
						displayName: 'Additional Fields',
						name: 'additionalFields',
						type: 'collection',
						placeholder: 'Add field',
						default: {},
						options: fieldProperties(TRANSACTION_OPTIONAL),
					},
				],
			},
		],
	};
}

/** The Transactions list of Update. */
export function changedTransactionsProperty(
	displayOptions: INodeProperties['displayOptions'],
): INodeProperties {
	return {
		displayName: 'Transactions',
		// A name of its own: the list of Create holds other fields, and the editor
		// would carry its entries over.
		name: 'updateTransactions',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		placeholder: 'Add transaction',
		default: {},
		description:
			'The transactions to change, add or remove. Those not listed are kept as they are.',
		displayOptions,
		options: [
			{
				displayName: 'Transaction',
				name: 'transaction',
				values: [
					{
						displayName: 'Transaction ID',
						name: 'transactionId',
						type: 'string',
						default: '',
						placeholder: 'e.g. 12',
						description:
							'The ID of the transaction of the recurrence to change or remove, as Get returns it in transactions. Leave empty to add a transaction.',
					},
					{
						displayName: 'Remove',
						name: 'remove',
						type: 'boolean',
						default: false,
						description:
							'Whether to remove this transaction from the recurrence. A recurrence keeps at least one.',
					},
					{
						displayName: 'Fields',
						name: 'fields',
						type: 'collection',
						placeholder: 'Add field',
						default: {},
						description:
							'Only the fields you add are changed. A field you add and leave empty is cleared. A new transaction needs an amount, a description and both accounts.',
						displayOptions: { show: { remove: [false] } },
						options: fieldProperties(TRANSACTION_FIELDS),
					},
				],
			},
		],
	};
}

/** The entries of the list `name`, each flat with the collection `nested` merged in. */
function readEntries(
	context: IExecuteFunctions,
	itemIndex: number,
	name: string,
	nested: string,
): IDataObject[] {
	const raw: unknown = context.getNodeParameter(name, itemIndex, {});
	const entries: unknown = isPlainObject(raw) ? raw.transaction : undefined;
	if (entries === undefined || entries === null) return [];
	const list: unknown[] = Array.isArray(entries) ? entries : [entries];
	if (!list.every(isPlainObject)) {
		throw fail(
			context,
			itemIndex,
			`Transactions must be a list of transactions, but got ${describe(entries)}`,
		);
	}
	return list.map((entry) => {
		const inner = entry[nested];
		return { ...entry, ...(isPlainObject(inner) ? inner : {}) };
	});
}

const where = (index: number, count: number) => (count > 1 ? ` in transaction ${index + 1}` : '');

/** A new transaction must have all of these. Firefly III answers 500 to some that lack one. */
export function requireNewTransaction(
	context: IExecuteFunctions,
	transaction: IDataObject,
	itemIndex: number,
	at: string,
): void {
	requireFields(context, transaction, TRANSACTION_REQUIRED, itemIndex, at);
}

/** The transactions of Create, in the shape Firefly III takes them. */
export function readNewTransactions(context: IExecuteFunctions, itemIndex: number): IDataObject[] {
	const entries = readEntries(context, itemIndex, 'transactions', 'additionalFields');
	return entries.map((entry, index) => {
		const transaction = fieldsToBody(context, entry, TRANSACTION_FIELDS, itemIndex, {
			clearEmpty: false,
		});
		requireNewTransaction(context, transaction, itemIndex, where(index, entries.length));
		return transaction;
	});
}

export interface TransactionChange {
	/** The ID of the transaction to change or remove. `undefined` for a new one. */
	id: string | undefined;
	remove: boolean;
	/** The fields to send, in the API's names. */
	fields: IDataObject;
}

/** The entries of the Transactions list of Update. */
export function readTransactionChanges(
	context: IExecuteFunctions,
	itemIndex: number,
): TransactionChange[] {
	const entries = readEntries(context, itemIndex, 'updateTransactions', 'fields');
	return entries.map((entry, index) => {
		const at = where(index, entries.length);
		const id = asRecordId(context, entry.transactionId, itemIndex, `Transaction${at}`);
		const remove = asBoolean(context, entry.remove, itemIndex, `Remove${at}`) === true;
		if (remove && id === undefined) {
			throw fail(context, itemIndex, `Transaction ID is required${at} to remove a transaction`);
		}
		const fields = remove
			? {}
			: fieldsToBody(context, entry, TRANSACTION_FIELDS, itemIndex, {
					clearEmpty: id !== undefined,
				});
		if (id === undefined) {
			requireNewTransaction(
				context,
				fields,
				itemIndex,
				`${at}, which is a new transaction because it has no Transaction ID`,
			);
		}
		return { id, remove, fields };
	});
}
