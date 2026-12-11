import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import {
	fieldProperties,
	fieldsToBody,
	readFieldValues,
	requireFields,
} from '../../helpers/fields';
import type { Field } from '../../helpers/fields';
import { checkLocation } from '../../helpers/location';
import { simplifyRecord } from '../../helpers/output';
import { asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { apiRequest } from '../../transport';
import { ADDITIONAL_FIELDS, tagField } from './fields';

const show = { resource: ['tag'], operation: ['create'] };

const tag: Field = {
	...tagField,
	property: { ...tagField.property, required: true, displayOptions: { show } },
};

export const description: INodeProperties[] = [
	tag.property,
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add field',
		default: {},
		displayOptions: { show },
		options: fieldProperties(ADDITIONAL_FIELDS),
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
	const body = fieldsToBody(this, readFieldValues(this, [tag], itemIndex), [tag], itemIndex, {
		clearEmpty: false,
	});
	// The editor marks the tag as required, but an expression or an AI agent
	// can still leave it empty, and Firefly III would answer 422.
	requireFields(this, body, [tag], itemIndex);
	Object.assign(
		body,
		fieldsToBody(
			this,
			readCollection(this, 'additionalFields', itemIndex),
			ADDITIONAL_FIELDS,
			itemIndex,
			{ clearEmpty: false },
		),
	);

	checkLocation(this, body, itemIndex);

	const options = readCollection(this, 'options', itemIndex);
	const reply = await apiRequest(this, {
		method: 'POST',
		path: ['tags'],
		body,
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	return [isPlainObject(reply.data) ? simplifyRecord(reply.data) : reply];
}
