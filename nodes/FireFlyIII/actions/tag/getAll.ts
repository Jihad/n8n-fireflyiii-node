import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { listProperties, outputProperties, traceIdOption } from '../../helpers/descriptions';
import { shapeOutput } from '../../helpers/output';
import { asTraceId, readCollection, readLimit } from '../../helpers/params';
import { apiRequestAllItems } from '../../transport';

const show = { resource: ['tag'], operation: ['getAll'] };

// No filters: the list ignores every query parameter but the paging, a date
// range among them (6.4.0 and 6.7.17).
export const description: INodeProperties[] = [
	...listProperties(show),
	...outputProperties(show, 'tag,date,description'),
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
			path: ['tags'],
			itemIndex,
			traceId: asTraceId(this, options.traceId, itemIndex),
		},
		readLimit(this, itemIndex),
	);
	return shapeOutput(this, itemIndex, records);
}
