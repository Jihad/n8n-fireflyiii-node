import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { readRecordId, recordLocator } from '../../helpers/locators';
import { asTraceId, readCollection } from '../../helpers/params';
import { apiRequestNoContent } from '../../transport';

const show = { resource: ['piggyBank'], operation: ['delete'] };

export const description: INodeProperties[] = [
	recordLocator({
		displayName: 'Piggy Bank',
		name: 'piggyBankId',
		searchListMethod: 'searchPiggyBanks',
		description:
			'The piggy bank to delete, with its events. The money stays in its accounts, and the transactions that named the piggy bank are kept.',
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
	const id = readRecordId(this, 'piggyBankId', itemIndex, 'Piggy Bank');
	const options = readCollection(this, 'options', itemIndex);
	await apiRequestNoContent(this, {
		method: 'DELETE',
		path: ['piggy-banks', id],
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	return [{ deleted: true }];
}
