import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import {
	fieldProperties,
	fieldsToBody,
	readFieldValues,
	requireFields,
} from '../../helpers/fields';
import type { Field } from '../../helpers/fields';
import { simplifyRecord } from '../../helpers/output';
import { asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { apiRequest } from '../../transport';
import { UPDATE_FIELDS, asPlainDate, rateField, rateIdProperty, ratePath } from './fields';

const show = { resource: ['exchangeRate'], operation: ['update'] };

// Firefly III answers 422 to an update without a rate, so it is a required
// parameter of its own, not an Update Field.
const rate: Field = {
	...rateField,
	property: { ...rateField.property, required: true, displayOptions: { show } },
};

export const description: INodeProperties[] = [
	rateIdProperty(show),
	rate.property,
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add field',
		default: {},
		description: 'Only the fields you add are changed. The currencies of a rate cannot be changed.',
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

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const path = ratePath(this, itemIndex);
	const body = fieldsToBody(this, readFieldValues(this, [rate], itemIndex), [rate], itemIndex, {
		clearEmpty: false,
	});
	requireFields(this, body, [rate], itemIndex);
	const updates = readCollection(this, 'updateFields', itemIndex);
	Object.assign(body, fieldsToBody(this, updates, UPDATE_FIELDS, itemIndex, { clearEmpty: true }));
	if (typeof body.date === 'string') {
		body.date = asPlainDate(this, body.date, itemIndex, 'Date');
	}

	const options = readCollection(this, 'options', itemIndex);
	// `from` and `to` in the body are ignored by 6.4.0 and 6.7.17.
	const reply = await apiRequest(this, {
		method: 'PUT',
		path,
		body,
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	return [isPlainObject(reply.data) ? simplifyRecord(reply.data) : reply];
}
