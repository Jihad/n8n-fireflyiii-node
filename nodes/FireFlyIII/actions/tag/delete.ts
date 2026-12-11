import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { readLocatorText } from '../../helpers/locators';
import { asTraceId, readCollection } from '../../helpers/params';
import { apiRequestNoContent } from '../../transport';
import { tagLocator } from './fields';
import { tagSegment } from './segment';

const show = { resource: ['tag'], operation: ['delete'] };

export const description: INodeProperties[] = [
	tagLocator(
		show,
		'The tag to delete, by name or ID. Its transactions are kept, without the tag. Firefly III looks for a tag of that name first, then for one of that ID.',
	),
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
	await apiRequestNoContent(this, {
		method: 'DELETE',
		path: ['tags', await tagSegment(this, tag, itemIndex, traceId)],
		itemIndex,
		traceId,
	});
	return [{ deleted: true }];
}
