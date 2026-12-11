import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { outputProperties, traceIdOption } from '../../helpers/descriptions';
import { readLocatorText } from '../../helpers/locators';
import { shapeOutput } from '../../helpers/output';
import { asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { apiRequest } from '../../transport';
import { tagLocator } from './fields';
import { tagSegment } from './segment';

const show = { resource: ['tag'], operation: ['get'] };

export const description: INodeProperties[] = [
	tagLocator(show),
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
	const tag = readLocatorText(this, 'tag', itemIndex, 'Tag');
	const options = readCollection(this, 'options', itemIndex);
	const traceId = asTraceId(this, options.traceId, itemIndex);
	const reply = await apiRequest(this, {
		method: 'GET',
		path: ['tags', await tagSegment(this, tag, itemIndex, traceId)],
		itemIndex,
		traceId,
	});
	return shapeOutput(this, itemIndex, [isPlainObject(reply.data) ? reply.data : reply]);
}
