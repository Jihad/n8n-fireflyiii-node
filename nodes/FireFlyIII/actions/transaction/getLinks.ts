import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { listProperties, outputProperties, traceIdOption } from '../../helpers/descriptions';
import { shapeOutput } from '../../helpers/output';
import { asTraceId, readCollection, readLimit } from '../../helpers/params';
import { apiRequestAllItems } from '../../transport';
import { readSplitId, splitIdProperty } from './splits';

const show = { resource: ['transaction'], operation: ['getLinks'] };

export const description: INodeProperties[] = [
	splitIdProperty(show),
	...listProperties(show),
	...outputProperties(show, 'inward_id,outward_id,notes'),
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
	const id = readSplitId(this, itemIndex);
	const options = readCollection(this, 'options', itemIndex);
	const records = await apiRequestAllItems(
		this,
		{
			method: 'GET',
			path: ['transaction-journals', id, 'links'],
			itemIndex,
			traceId: asTraceId(this, options.traceId, itemIndex),
		},
		readLimit(this, itemIndex),
	);
	return shapeOutput(this, itemIndex, records);
}
