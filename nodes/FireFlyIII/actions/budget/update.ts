import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { fieldProperties, fieldsToBody } from '../../helpers/fields';
import { readRecordId, recordLocator } from '../../helpers/locators';
import { simplifyRecord } from '../../helpers/output';
import { asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { apiRequest } from '../../transport';
import { UPDATE_FIELDS, completeAutoBudget } from './fields';

const show = { resource: ['budget'], operation: ['update'] };

export const description: INodeProperties[] = [
	recordLocator({
		displayName: 'Budget',
		name: 'budgetId',
		searchListMethod: 'searchBudgets',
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
	const id = readRecordId(this, 'budgetId', itemIndex, 'Budget');
	const body = fieldsToBody(
		this,
		readCollection(this, 'updateFields', itemIndex),
		UPDATE_FIELDS,
		itemIndex,
		{ clearEmpty: true },
	);
	if (Object.keys(body).length === 0) {
		throw new NodeOperationError(this.getNode(), "Add at least one field to 'Update Fields'", {
			itemIndex,
			description: 'Nothing was sent to Firefly III, because there is nothing to change.',
		});
	}

	const options = readCollection(this, 'options', itemIndex);
	const traceId = asTraceId(this, options.traceId, itemIndex);
	await completeAutoBudget(this, id, body, itemIndex, traceId);

	const reply = await apiRequest(this, {
		method: 'PUT',
		path: ['budgets', id],
		body,
		itemIndex,
		traceId,
	});
	return [isPlainObject(reply.data) ? simplifyRecord(reply.data) : reply];
}
