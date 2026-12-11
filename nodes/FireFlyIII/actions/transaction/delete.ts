import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { readRecordId, recordLocator } from '../../helpers/locators';
import { asTraceId, readCollection } from '../../helpers/params';
import { apiRequestNoContent } from '../../transport';

const show = { resource: ['transaction'], operation: ['delete'] };

export const description: INodeProperties[] = [
	recordLocator({
		displayName: 'Transaction',
		name: 'transactionId',
		searchListMethod: 'searchTransactions',
		description: 'The transaction to delete, with all its splits',
		displayOptions: { show },
	}),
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

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const id = readRecordId(this, 'transactionId', itemIndex, 'Transaction');
	const options = readCollection(this, 'options', itemIndex);
	await apiRequestNoContent(this, {
		method: 'DELETE',
		path: ['transactions', id],
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	return [{ deleted: true }];
}
