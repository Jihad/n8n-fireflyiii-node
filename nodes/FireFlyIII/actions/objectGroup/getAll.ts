import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { listProperties, outputProperties, traceIdOption } from '../../helpers/descriptions';
import { shapeOutput } from '../../helpers/output';
import { asTraceId, readCollection, readLimit } from '../../helpers/params';
import { apiRequestAllItems } from '../../transport';

const show = { resource: ['objectGroup'], operation: ['getAll'] };

// The list takes a page and a page size and nothing else: no filter, no dates.
export const description: INodeProperties[] = [
	...listProperties(show),
	...outputProperties(show, 'title,order'),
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
	const options = readCollection(this, 'options', itemIndex);
	const records = await apiRequestAllItems(
		this,
		{
			method: 'GET',
			path: ['object-groups'],
			itemIndex,
			traceId: asTraceId(this, options.traceId, itemIndex),
		},
		readLimit(this, itemIndex),
	);
	return shapeOutput(this, itemIndex, records);
}
