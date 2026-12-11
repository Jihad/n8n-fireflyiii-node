import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { fieldProperties, fieldsToBody } from '../../helpers/fields';
import { readRecordId, recordLocator } from '../../helpers/locators';
import { simplifyRecord } from '../../helpers/output';
import { asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { apiRequest } from '../../transport';
import { checkEnds } from './ends';
import { UPDATE_FIELDS } from './fields';
import { readRepetitions, repetitionsProperty } from './repetitions';
import { changedTransactionsProperty, readTransactionChanges } from './transactions';
import type { TransactionChange } from './transactions';

const show = { resource: ['recurrence'], operation: ['update'] };

export const description: INodeProperties[] = [
	recordLocator({
		displayName: 'Recurrence',
		name: 'recurrenceId',
		searchListMethod: 'searchRecurrences',
		displayOptions: { show },
	}),
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add field',
		default: {},
		description: 'Only the fields you add are changed. A field you add and leave empty is cleared.',
		displayOptions: { show },
		options: fieldProperties(UPDATE_FIELDS),
	},
	repetitionsProperty(
		'updateRepetitions',
		'Leave empty to keep the repetitions. Listed here, they replace all the recurrence has. Firefly III 6.4.0 takes only a weekly repetition, or a monthly one on day 1 to 10, in an update.',
		{ show },
	),
	changedTransactionsProperty({ show }),
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: { show },
		options: [traceIdOption],
	},
];

function fail(
	context: IExecuteFunctions,
	itemIndex: number,
	message: string,
	description?: string,
): NodeOperationError {
	return new NodeOperationError(context.getNode(), message, { itemIndex, description });
}

interface Current {
	repetitions: IDataObject[];
	transactions: IDataObject[];
}

/** The repetitions and transactions the recurrence has now. */
async function readCurrent(
	context: IExecuteFunctions,
	itemIndex: number,
	id: string,
	traceId: string | undefined,
): Promise<Current> {
	const reply = await apiRequest(context, {
		method: 'GET',
		path: ['recurrences', id],
		itemIndex,
		traceId,
	});
	const attributes = isPlainObject(reply.data) ? reply.data.attributes : undefined;
	const listOf = (key: string): IDataObject[] => {
		const value: unknown = isPlainObject(attributes) ? attributes[key] : undefined;
		const list: unknown[] = Array.isArray(value) ? value : [];
		return list.filter(isPlainObject);
	};
	const transactions = listOf('transactions');
	// The update replaces the list. One that came back empty is not what the
	// recurrence has: Firefly III keeps none without a transaction.
	if (transactions.length === 0) {
		throw fail(
			context,
			itemIndex,
			`Firefly III returned the recurrence ${id} without its transactions`,
			'Nothing was changed: an update would have removed the transactions that were not sent back.',
		);
	}
	return { repetitions: listOf('repetitions'), transactions };
}

const idOf = (record: IDataObject) =>
	typeof record.id === 'string' || typeof record.id === 'number' ? String(record.id) : undefined;

/** The text of a field of the current transaction, or `undefined` when it has none. */
function currentText(transaction: IDataObject | undefined, key: string): string | undefined {
	const value: unknown = transaction?.[key];
	return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/** Whether the current transaction has a foreign amount. A removed one is empty, or zero. */
function hasForeignAmount(transaction: IDataObject): boolean {
	const amount = currentText(transaction, 'foreign_amount');
	return amount !== undefined && Number(amount) !== 0;
}

/**
 * Firefly III takes a new foreign amount only with its currency, and a new
 * foreign currency only with its amount (422 otherwise). The part the user did
 * not change is taken from the transaction as it is.
 */
function completeForeign(fields: IDataObject, current: IDataObject): void {
	const amount = fields.foreign_amount;
	const code = fields.foreign_currency_code;
	if (typeof amount === 'string' && code === undefined) {
		// Only of a foreign amount it still has: Firefly III keeps the currency
		// of one that was removed, and would bring it back for the new amount.
		const known = hasForeignAmount(current)
			? currentText(current, 'foreign_currency_code')
			: undefined;
		if (known !== undefined) fields.foreign_currency_code = known;
	}
	if (typeof code === 'string' && amount === undefined) {
		const known = currentText(current, 'foreign_amount');
		if (known !== undefined) fields.foreign_amount = known;
	}
}

/**
 * Every update must carry the transactions of the recurrence: without them
 * Firefly III answers 422, and a transaction that is not sent back with its ID
 * is deleted. So each one goes back, with its ID and the fields that change.
 * Sending only the ID keeps all its fields. Seen on 6.4.0 and 6.7.17.
 */
function buildTransactions(
	context: IExecuteFunctions,
	itemIndex: number,
	recurrenceId: string,
	current: IDataObject[],
	changes: TransactionChange[],
): IDataObject[] {
	const known = new Map<string, IDataObject>();
	for (const transaction of current) {
		const id = idOf(transaction);
		if (id !== undefined) known.set(id, transaction);
	}
	const byId = new Map<string, TransactionChange>();
	for (const change of changes) {
		if (change.id === undefined) continue;
		if (!known.has(change.id)) {
			throw fail(
				context,
				itemIndex,
				`Transaction ${change.id} is not a transaction of recurrence ${recurrenceId}`,
				"Get the recurrence to see the IDs of its transactions, or leave 'Transaction ID' empty to add one.",
			);
		}
		if (byId.has(change.id)) {
			throw fail(context, itemIndex, `Transaction ${change.id} is listed twice`);
		}
		byId.set(change.id, change);
	}

	const kept: IDataObject[] = [];
	for (const [id, transaction] of known) {
		const change = byId.get(id);
		if (change?.remove === true) continue;
		const fields = { ...(change?.fields ?? {}) };
		completeForeign(fields, transaction);
		kept.push({ id, ...fields });
	}
	// New transactions were checked when they were read.
	const added = changes.filter((change) => change.id === undefined).map((change) => change.fields);

	const transactions = [...kept, ...added];
	if (transactions.length === 0) {
		throw fail(
			context,
			itemIndex,
			'A recurrence needs at least one transaction',
			'Remove fewer transactions, or add one in the same update.',
		);
	}
	return transactions;
}

const sameRepetition = (current: IDataObject, wanted: IDataObject) =>
	String(current.type) === wanted.type &&
	String(current.moment ?? '') === wanted.moment &&
	Number(current.skip ?? 0) === wanted.skip &&
	Number(current.weekend ?? 1) === wanted.weekend;

/**
 * Firefly III does not match repetitions by ID. When their number changes, or
 * the recurrence has one, it replaces them with those sent. When it has
 * several and gets as many, it looks each one up by every field sent, so a
 * changed one is not found and it answers 500. The node sends what the server
 * can apply, and nothing when the list is the same as before.
 */
function repetitionsToSend(
	context: IExecuteFunctions,
	itemIndex: number,
	current: IDataObject[],
	wanted: IDataObject[],
): IDataObject[] | undefined {
	if (wanted.length !== current.length || current.length === 1) return wanted;
	const unmatched = [...current];
	for (const repetition of wanted) {
		const index = unmatched.findIndex((candidate) => sameRepetition(candidate, repetition));
		if (index === -1) {
			throw fail(
				context,
				itemIndex,
				`Firefly III cannot change the repetitions of a recurrence that has ${current.length} of them, unless their number changes`,
				'It replaces them only when it gets more or fewer than it has. Add or remove a repetition in this update, or change them in two updates.',
			);
		}
		unmatched.splice(index, 1);
	}
	return undefined;
}

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const id = readRecordId(this, 'recurrenceId', itemIndex, 'Recurrence');
	const body = fieldsToBody(
		this,
		readCollection(this, 'updateFields', itemIndex),
		UPDATE_FIELDS,
		itemIndex,
		{ clearEmpty: true },
	);
	checkEnds(this, body, itemIndex);
	const repetitions = readRepetitions(this, 'updateRepetitions', itemIndex);
	const changes = readTransactionChanges(this, itemIndex);
	if (Object.keys(body).length === 0 && repetitions.length === 0 && changes.length === 0) {
		throw fail(
			this,
			itemIndex,
			'There is nothing to update',
			'Add at least one field, repetition or transaction.',
		);
	}

	const options = readCollection(this, 'options', itemIndex);
	const traceId = asTraceId(this, options.traceId, itemIndex);
	const current = await readCurrent(this, itemIndex, id, traceId);
	if (repetitions.length > 0) {
		const send = repetitionsToSend(this, itemIndex, current.repetitions, repetitions);
		if (send !== undefined) body.repetitions = send;
	}
	body.transactions = buildTransactions(this, itemIndex, id, current.transactions, changes);

	const reply = await apiRequest(this, {
		method: 'PUT',
		path: ['recurrences', id],
		body,
		itemIndex,
		traceId,
	});
	return [isPlainObject(reply.data) ? simplifyRecord(reply.data) : reply];
}
