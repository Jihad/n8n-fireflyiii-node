import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { outputProperties, traceIdOption } from '../../helpers/descriptions';
import { asEnteredId } from '../../helpers/locators';
import { shapeOutput } from '../../helpers/output';
import { asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { apiRequest } from '../../transport';

const show = { resource: ['availableBudget'], operation: ['get'] };

export const description: INodeProperties[] = [
	{
		// Firefly III has no search for available budgets, so one is named by its ID.
		displayName: 'Available Budget ID',
		name: 'availableBudgetId',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'e.g. 42',
		description: 'The ID of an available budget, as Get Many returns it',
		displayOptions: { show },
	},
	...outputProperties(show, 'amount,start,end'),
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
	const raw: unknown = this.getNodeParameter('availableBudgetId', itemIndex, '');
	const id = asEnteredId(this, raw, itemIndex, 'Available Budget ID');
	if (id === undefined) {
		throw new NodeOperationError(this.getNode(), "'Available Budget ID' is required", {
			itemIndex,
		});
	}
	const options = readCollection(this, 'options', itemIndex);
	const reply = await apiRequest(this, {
		method: 'GET',
		path: ['available-budgets', id],
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	return shapeOutput(this, itemIndex, [isPlainObject(reply.data) ? reply.data : reply]);
}
