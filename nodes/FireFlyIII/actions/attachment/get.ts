import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { outputProperties, traceIdOption } from '../../helpers/descriptions';
import { shapeOutput } from '../../helpers/output';
import { asTraceId, readCollection } from '../../helpers/params';
import { apiRequest } from '../../transport';
import { attachmentIdProperty, readAttachmentId, recordOf } from './fields';

const show = { resource: ['attachment'], operation: ['get'] };

export const description: INodeProperties[] = [
	attachmentIdProperty(show),
	...outputProperties(show, 'filename,title,size'),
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

/** What Firefly III knows about one attachment. The file itself comes with Download. */
export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const id = readAttachmentId(this, itemIndex);
	const options = readCollection(this, 'options', itemIndex);
	const reply = await apiRequest(this, {
		method: 'GET',
		path: ['attachments', id],
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	return shapeOutput(this, itemIndex, [recordOf(reply)]);
}
