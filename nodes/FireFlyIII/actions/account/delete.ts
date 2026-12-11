import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { readRecordId, recordLocator } from '../../helpers/locators';
import { asTraceId, readCollection } from '../../helpers/params';
import { apiRequestNoContent } from '../../transport';

const show = { resource: ['account'], operation: ['delete'] };

export const description: INodeProperties[] = [
	recordLocator({
		displayName: 'Account',
		name: 'accountId',
		searchListMethod: 'searchAccounts',
		description:
			'The account to delete. Its transactions and piggy banks are deleted with it and cannot be recovered.',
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
	const id = readRecordId(this, 'accountId', itemIndex, 'Account');
	const options = readCollection(this, 'options', itemIndex);
	await apiRequestNoContent(this, {
		method: 'DELETE',
		path: ['accounts', id],
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	return [{ deleted: true }];
}
