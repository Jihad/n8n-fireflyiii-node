import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { fieldProperties, fieldsToBody } from '../../helpers/fields';
import { LOCATION_KEYS, checkLocation } from '../../helpers/location';
import { readLocatorText } from '../../helpers/locators';
import { simplifyRecord } from '../../helpers/output';
import { asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { apiRequest } from '../../transport';
import { UPDATE_FIELDS, tagLocator } from './fields';
import { tagSegment } from './segment';

const show = { resource: ['tag'], operation: ['update'] };

export const description: INodeProperties[] = [
	tagLocator(show),
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add field',
		default: {},
		description: 'Only the fields you add are changed. A field you add and leave empty is cleared.',
		displayOptions: { show },
		options: fieldProperties(UPDATE_FIELDS),
	},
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

/** The place a tag has now, as the three keys an update takes. Empty when it has none. */
function locationOf(record: unknown): IDataObject {
	const attributes = isPlainObject(record) ? record.attributes : undefined;
	if (!isPlainObject(attributes)) return {};
	const location: IDataObject = {};
	for (const key of LOCATION_KEYS) {
		const value = attributes[key];
		if (typeof value !== 'number') return {};
		location[key] = value;
	}
	return location;
}

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const tag = readLocatorText(this, 'tag', itemIndex, 'Tag');
	const body = fieldsToBody(
		this,
		readCollection(this, 'updateFields', itemIndex),
		UPDATE_FIELDS,
		itemIndex,
		{ clearEmpty: true },
	);
	if (Object.keys(body).length === 0) {
		throw new NodeOperationError(this.getNode(), 'Add at least one field to Update Fields', {
			itemIndex,
			description: 'Nothing was sent to Firefly III, because there is nothing to change.',
		});
	}

	checkLocation(this, body, itemIndex);

	const options = readCollection(this, 'options', itemIndex);
	const traceId = asTraceId(this, options.traceId, itemIndex);
	const segment = await tagSegment(this, tag, itemIndex, traceId);

	// Firefly III removes the place of a tag on every update that does not send
	// one (6.4.0 and 6.7.17), so the node sends back the one the tag has.
	if (body.latitude === undefined) {
		const current = await apiRequest(this, {
			method: 'GET',
			path: ['tags', segment],
			itemIndex,
			traceId,
		});
		Object.assign(body, locationOf(current.data));
	}

	const reply = await apiRequest(this, {
		method: 'PUT',
		path: ['tags', segment],
		body,
		itemIndex,
		traceId,
	});
	return [isPlainObject(reply.data) ? simplifyRecord(reply.data) : reply];
}
