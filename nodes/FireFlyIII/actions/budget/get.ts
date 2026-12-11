import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { outputProperties, traceIdOption } from '../../helpers/descriptions';
import { readRecordId, recordLocator } from '../../helpers/locators';
import { shapeOutput } from '../../helpers/output';
import { asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { apiRequest } from '../../transport';
import { readSpentRange, spentDateOptions } from './spent';

const show = { resource: ['budget'], operation: ['get'] };

export const description: INodeProperties[] = [
	recordLocator({
		displayName: 'Budget',
		name: 'budgetId',
		searchListMethod: 'searchBudgets',
		displayOptions: { show },
	}),
	...outputProperties(show, 'name,active,spent'),
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: { show },
		options: [...spentDateOptions, traceIdOption],
	},
];

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const id = readRecordId(this, 'budgetId', itemIndex, 'Budget');
	const options = readCollection(this, 'options', itemIndex);
	const reply = await apiRequest(this, {
		method: 'GET',
		path: ['budgets', id],
		query: { ...readSpentRange(this, options, itemIndex) },
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	return shapeOutput(this, itemIndex, [isPlainObject(reply.data) ? reply.data : reply]);
}
