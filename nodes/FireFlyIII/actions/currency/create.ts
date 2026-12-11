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
import { ADDITIONAL_FIELDS, checkPrimary, codeField, nameField, symbolField } from './fields';

const show = { resource: ['currency'], operation: ['create'] };

/** A field as a required parameter of its own. */
const ownParameter = (field: Field): Field => ({
	...field,
	property: { ...field.property, required: true, displayOptions: { show } },
});

const REQUIRED = [ownParameter(codeField), ownParameter(nameField), ownParameter(symbolField)];

export const description: INodeProperties[] = [
	...REQUIRED.map((field) => field.property),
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
	const body = fieldsToBody(this, readFieldValues(this, REQUIRED, itemIndex), REQUIRED, itemIndex, {
		clearEmpty: false,
	});
	// The editor marks these as required, but an expression or an AI agent can
	// still leave one empty, and Firefly III would answer 422.
	requireFields(this, body, REQUIRED, itemIndex);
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
	checkPrimary(this, body, itemIndex, false);

	const options = readCollection(this, 'options', itemIndex);
	const reply = await apiRequest(this, {
		method: 'POST',
		path: ['currencies'],
		body,
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	return [isPlainObject(reply.data) ? simplifyRecord(reply.data) : reply];
}
