import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { outputProperties, traceIdOption } from '../../helpers/descriptions';
import { shapeOutput } from '../../helpers/output';
import { asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { apiRequest } from '../../transport';
import { rateIdProperty, ratePath } from './fields';

const show = { resource: ['exchangeRate'], operation: ['get'] };

export const description: INodeProperties[] = [
	rateIdProperty(show),
	...outputProperties(show, 'from_currency_code,to_currency_code,rate'),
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
	const path = ratePath(this, itemIndex);
	const options = readCollection(this, 'options', itemIndex);
	const reply = await apiRequest(this, {
		method: 'GET',
		path,
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	return shapeOutput(this, itemIndex, [isPlainObject(reply.data) ? reply.data : reply]);
}
