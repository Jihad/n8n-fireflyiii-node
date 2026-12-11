import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { asTraceId, readCollection } from '../../helpers/params';
import { apiRequestNoContent } from '../../transport';
import { linkIdProperty, linkPath } from './fields';

const show = { resource: ['transactionLink'], operation: ['delete'] };

export const description: INodeProperties[] = [
	linkIdProperty(show),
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
	const path = linkPath(this, itemIndex);
	const options = readCollection(this, 'options', itemIndex);
	await apiRequestNoContent(this, {
		method: 'DELETE',
		path,
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	return [{ deleted: true }];
}
