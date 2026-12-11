import type { IDataObject } from 'n8n-workflow';

import { simplifyRecord } from '../helpers/output';
import { isPlainObject } from '../helpers/params';
import type { TriggerOptions } from './settings';

/**
 * What the trigger gives the workflow for one message of Firefly III.
 *
 * A message is `{ uuid, trigger, response, url, version, content, … }`. Its
 * `content` is the transaction with its splits, the budget, the budget limit,
 * a list of accounts or an empty list, none of them in the shape the API
 * returns (`{ type, id, attributes }`): the fields are at the top, and the ID is
 * a number.
 *
 * The shape is read from the content and from `trigger`, never from
 * `response`: a webhook that sends "the record" says `RELEVANT` there, whatever
 * the record is.
 */

function text(value: unknown): string | undefined {
	if (typeof value === 'string') return value;
	return typeof value === 'number' ? String(value) : undefined;
}

/** The event and the ID of the message, which every simplified item ends with. */
function messageFields(message: IDataObject): IDataObject {
	const fields: IDataObject = {};
	const event = text(message.trigger);
	const messageId = text(message.uuid);
	if (event !== undefined) fields.event = event;
	if (messageId !== undefined) fields.messageId = messageId;
	return fields;
}

/**
 * Removes the IDs that are an empty text. Where a split has no budget,
 * category, bill or foreign currency, a message says `budget_id: ""`, and the
 * API says `null`, which Simplified leaves out.
 */
function withoutEmptyIds(split: unknown): unknown {
	if (!isPlainObject(split)) return split;
	const fields: IDataObject = {};
	for (const [key, value] of Object.entries(split)) {
		if (value === '' && key.endsWith('_id')) continue;
		fields[key] = value;
	}
	return fields;
}

/**
 * A record of a message as the action node returns one: without the keys that
 * are `null`, without `links`, and with its ID as text.
 */
function simplifyContent(record: IDataObject): IDataObject {
	// A copy, so the message itself stays as it arrived.
	const fields = simplifyRecord(record);
	delete fields.links;
	if (typeof fields.id === 'number') fields.id = String(fields.id);
	if (Array.isArray(fields.transactions)) {
		fields.transactions = (fields.transactions as unknown[]).map(withoutEmptyIds) as IDataObject[];
	}
	return fields;
}

function isTransaction(message: IDataObject, content: IDataObject): boolean {
	return (
		Array.isArray(content.transactions) ||
		(typeof message.trigger === 'string' && message.trigger.endsWith('_TRANSACTION'))
	);
}

/** One object per split, each with the ID and the group title of its transaction. */
function splitOut(transaction: IDataObject): IDataObject[] {
	const { id, group_title: groupTitle, transactions } = transaction;
	const splits: unknown[] = Array.isArray(transactions) ? transactions : [];
	const group: IDataObject = { transaction_id: id };
	if (groupTitle !== undefined) group.group_title = groupTitle;
	const items = splits.filter(isPlainObject).map((split) => ({ ...group, ...split }));
	// Newer versions send a deleted transaction without its splits. The item
	// that is left says which transaction it was.
	return items.length === 0 ? [group] : items;
}

/**
 * The items of one message. Raw is the message as it arrived. Simplified is
 * one item per record, or one item with the event alone when the message
 * carries none.
 */
export function shapeMessage(
	message: IDataObject,
	options: Pick<TriggerOptions, 'output' | 'splitOut'>,
): IDataObject[] {
	if (options.output === 'raw') return [message];

	const tail = messageFields(message);
	const { content } = message;

	if (Array.isArray(content)) {
		// The accounts of a transaction, or the empty list of a message without payload.
		const records = (content as unknown[]).filter(isPlainObject);
		if (records.length === 0) return [tail];
		return records.map((record) => ({ ...simplifyContent(record), ...tail }));
	}
	if (!isPlainObject(content)) return [tail];

	const record = simplifyContent(content);
	const records = options.splitOut && isTransaction(message, content) ? splitOut(record) : [record];
	return records.map((entry) => ({ ...entry, ...tail }));
}
