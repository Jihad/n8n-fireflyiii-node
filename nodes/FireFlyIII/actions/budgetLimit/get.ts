import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { outputProperties, traceIdOption } from '../../helpers/descriptions';
import { shapeOutput } from '../../helpers/output';
import { asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { apiRequest } from '../../transport';
import { budgetPicker, limitIdProperty, limitPath } from './fields';

const show = { resource: ['budgetLimit'], operation: ['get'] };

export const description: INodeProperties[] = [
	budgetPicker(show, 'The budget the limit belongs to'),
	limitIdProperty(show),
	...outputProperties(show, 'amount,start,end'),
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
	const path = limitPath(this, itemIndex);
	const options = readCollection(this, 'options', itemIndex);
	const reply = await apiRequest(this, {
		method: 'GET',
		path,
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	return shapeOutput(this, itemIndex, [isPlainObject(reply.data) ? reply.data : reply]);
}
