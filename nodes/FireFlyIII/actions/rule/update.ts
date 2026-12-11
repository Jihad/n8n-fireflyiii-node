import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { fieldProperties, fieldsToBody } from '../../helpers/fields';
import { readRecordId, recordLocator } from '../../helpers/locators';
import { simplifyRecord } from '../../helpers/output';
import { asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { apiRequest } from '../../transport';
import { UPDATE_FIELDS } from './fields';
import { partsProperties, readParts } from './parts';

const show = { resource: ['rule'], operation: ['update'] };

export const description: INodeProperties[] = [
	recordLocator({
		displayName: 'Rule',
		name: 'ruleId',
		searchListMethod: 'searchRules',
		displayOptions: { show },
	}),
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
	// Firefly III replaces all triggers when it gets any, and all actions
	// likewise. A list that is not sent is kept, so nothing has to be read first.
	...partsProperties(show, {
		triggers:
			'The new triggers, which replace every trigger the rule has. Leave the list empty to keep them.',
		actions:
			'The new actions, which replace every action the rule has. Leave the list empty to keep them.',
	}),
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
	const id = readRecordId(this, 'ruleId', itemIndex, 'Rule');
	const body = fieldsToBody(
		this,
		readCollection(this, 'updateFields', itemIndex),
		UPDATE_FIELDS,
		itemIndex,
		{ clearEmpty: true },
	);
	const { triggers, actions } = readParts(this, itemIndex);
	if (triggers.length > 0) body.triggers = triggers;
	if (actions.length > 0) body.actions = actions;
	if (Object.keys(body).length === 0) {
		throw new NodeOperationError(
			this.getNode(),
			"Add at least one field to 'Update Fields', a trigger or an action",
			{
				itemIndex,
				description: 'Nothing was sent to Firefly III, because there is nothing to change.',
			},
		);
	}

	const options = readCollection(this, 'options', itemIndex);
	const reply = await apiRequest(this, {
		method: 'PUT',
		path: ['rules', id],
		body,
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	return [isPlainObject(reply.data) ? simplifyRecord(reply.data) : reply];
}
