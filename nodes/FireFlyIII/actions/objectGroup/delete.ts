import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { readRecordId, recordLocator } from '../../helpers/locators';
import { asTraceId, readCollection } from '../../helpers/params';
import { apiRequest, apiRequestAllItems, apiRequestNoContent } from '../../transport';

const show = { resource: ['objectGroup'], operation: ['delete'] };

export const description: INodeProperties[] = [
	recordLocator({
		displayName: 'Object Group',
		name: 'objectGroupId',
		searchListMethod: 'searchObjectGroups',
		description:
			'The group to delete. Its bills and piggy banks are kept and are in no group afterwards.',
		displayOptions: { show },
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
	const id = readRecordId(this, 'objectGroupId', itemIndex, 'Object Group');
	const options = readCollection(this, 'options', itemIndex);
	const traceId = asTraceId(this, options.traceId, itemIndex);

	// Firefly III takes the piggy banks out of a group it deletes, but not the
	// bills. On 6.4.0 a bill left in a deleted group makes the bill and the whole
	// list of bills answer HTTP 500, until the bill is taken out of the group.
	// So the node takes the bills out first, which every version accepts.
	const bills = await apiRequestAllItems(this, {
		method: 'GET',
		path: ['object-groups', id, 'bills'],
		itemIndex,
		traceId,
	});
	for (const bill of bills) {
		if (typeof bill.id !== 'string' && typeof bill.id !== 'number') continue;
		await apiRequest(this, {
			method: 'PUT',
			path: ['bills', bill.id],
			body: { object_group_id: null },
			itemIndex,
			traceId,
		});
	}

	await apiRequestNoContent(this, {
		method: 'DELETE',
		path: ['object-groups', id],
		itemIndex,
		traceId,
	});
	return [{ deleted: true }];
}
