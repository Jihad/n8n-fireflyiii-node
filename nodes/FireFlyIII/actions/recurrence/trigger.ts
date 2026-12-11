import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { outputProperties, traceIdOption } from '../../helpers/descriptions';
import { readRecordId, recordLocator } from '../../helpers/locators';
import { asBoolean, asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { asQueryDate } from '../../helpers/ranges';
import { apiRequest } from '../../transport';
import { FIELDS_DESCRIPTION, shapeTransactions, splitOutOption } from '../transaction/output';

const show = { resource: ['recurrence'], operation: ['trigger'] };

export const description: INodeProperties[] = [
	recordLocator({
		displayName: 'Recurrence',
		name: 'recurrenceId',
		searchListMethod: 'searchRecurrences',
		description: 'The recurrence to create a transaction from',
		displayOptions: { show },
	}),
	{
		displayName: 'Date',
		name: 'date',
		type: 'dateTime',
		default: '',
		required: true,
		description:
			'A day on which the recurrence is due, such as one of the occurrences Get returns. Firefly III creates the transaction of that day now and dates it today; on that day it creates nothing more.',
		displayOptions: { show },
	},
	...outputProperties(show, 'amount,description,date', FIELDS_DESCRIPTION),
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: { show },
		options: [splitOutOption, traceIdOption],
	},
];

/**
 * Firefly III answers with the transaction it created. For a day on which the
 * recurrence is not due, already created its transaction, or is inactive, it
 * answers with an empty list, and so does the node. Seen on 6.4.0 and 6.7.17.
 */
export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const id = readRecordId(this, 'recurrenceId', itemIndex, 'Recurrence');
	const date = asQueryDate(this, this.getNodeParameter('date', itemIndex, ''), itemIndex, 'Date');
	if (date === undefined) {
		// 6.4.0 answers 422 without a date, newer versions 500.
		throw new NodeOperationError(this.getNode(), "'Date' is required", { itemIndex });
	}
	const options = readCollection(this, 'options', itemIndex);
	const reply = await apiRequest(this, {
		method: 'POST',
		path: ['recurrences', id, 'trigger'],
		query: { date },
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	const data: unknown = reply.data;
	const records: unknown[] = Array.isArray(data) ? data : [];
	const splitOut = asBoolean(this, options.splitOut, itemIndex, 'Split Out Splits') === true;
	return shapeTransactions(this, itemIndex, records.filter(isPlainObject), splitOut);
}
