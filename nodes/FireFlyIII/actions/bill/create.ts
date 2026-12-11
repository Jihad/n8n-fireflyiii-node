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
import { ADDITIONAL_FIELDS, REQUIRED_FIELDS } from './fields';

const show = { resource: ['bill'], operation: ['create'] };

const required: Field[] = REQUIRED_FIELDS.map((field) => ({
	...field,
	property: { ...field.property, required: true, displayOptions: { show } },
}));

export const description: INodeProperties[] = [
	...required.map((field) => field.property),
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
	const body = fieldsToBody(this, readFieldValues(this, required, itemIndex), required, itemIndex, {
		clearEmpty: false,
	});
	// The editor marks these as required, but an expression or an AI agent can
	// still leave one empty. Without a name Firefly III answers 500.
	requireFields(this, body, required, itemIndex);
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
	// Firefly III creates a bill inactive unless told otherwise. Its own
	// interface creates it active, and so does this node.
	body.active ??= true;

	const options = readCollection(this, 'options', itemIndex);
	const reply = await apiRequest(this, {
		method: 'POST',
		path: ['bills'],
		body,
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	return [isPlainObject(reply.data) ? simplifyRecord(reply.data) : reply];
}
