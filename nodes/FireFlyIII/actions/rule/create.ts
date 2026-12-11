import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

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
import { ADDITIONAL_FIELDS, firesOnField, ruleGroupField, titleField } from './fields';
import { partsProperties, readParts } from './parts';

const show = { resource: ['rule'], operation: ['create'] };

const required: Field[] = [titleField, ruleGroupField, firesOnField].map((field) => ({
	...field,
	property: { ...field.property, required: true, displayOptions: { show } },
}));

export const description: INodeProperties[] = [
	...required.map((field) => field.property),
	...partsProperties(show, {
		triggers: 'What the rule looks for in a transaction. A rule needs at least one trigger.',
		actions: 'What the rule does to a transaction that matches. A rule needs at least one action.',
	}),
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
	// still leave one empty.
	requireFields(this, body, required, itemIndex);

	const { triggers, actions } = readParts(this, itemIndex);
	for (const [list, part] of [
		[triggers, 'trigger'],
		[actions, 'action'],
	] as const) {
		if (list.length > 0) continue;
		throw new NodeOperationError(this.getNode(), `Add at least one ${part}`, {
			itemIndex,
			description: `Firefly III does not store a rule without ${part}s.`,
		});
	}
	Object.assign(
		body,
		{ triggers, actions },
		fieldsToBody(
			this,
			readCollection(this, 'additionalFields', itemIndex),
			ADDITIONAL_FIELDS,
			itemIndex,
			{ clearEmpty: false },
		),
	);
	// The API creates a rule that fires when any one trigger matches. Firefly
	// III's own interface creates it strict, and so does this node.
	body.strict ??= true;

	const options = readCollection(this, 'options', itemIndex);
	const reply = await apiRequest(this, {
		method: 'POST',
		path: ['rules'],
		body,
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	return [isPlainObject(reply.data) ? simplifyRecord(reply.data) : reply];
}
