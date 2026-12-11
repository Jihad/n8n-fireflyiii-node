import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { listProperties, outputProperties, traceIdOption } from '../../helpers/descriptions';
import { shapeOutput } from '../../helpers/output';
import { asTraceId, readCollection, readLimit } from '../../helpers/params';
import { apiRequestAllItems } from '../../transport';
import { rangeOptions, readRange } from './range';

const show = { resource: ['category'], operation: ['getAll'] };

export const description: INodeProperties[] = [
	...listProperties(show),
	...outputProperties(show, 'name,notes,spent'),
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: { show },
		// The range is not a filter: every category is returned, with its sums.
		// The list takes it although the API specification does not say so.
		options: [...rangeOptions, traceIdOption],
	},
];

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const options = readCollection(this, 'options', itemIndex);
	const records = await apiRequestAllItems(
		this,
		{
			method: 'GET',
			path: ['categories'],
			query: readRange(this, options, itemIndex),
			itemIndex,
			traceId: asTraceId(this, options.traceId, itemIndex),
		},
		readLimit(this, itemIndex),
	);
	return shapeOutput(this, itemIndex, records);
}
