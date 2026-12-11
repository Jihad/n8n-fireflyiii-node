import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';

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

/**
 * A delete that fails halfway leaves the group where it is, with some of its
 * bills no longer in it. The server's answer does not say so, so the error does.
 */
function withProgress(error: unknown, takenOut: number, total: number): unknown {
	if (takenOut === 0 || !(error instanceof NodeApiError)) return error;
	const done = `The object group was not deleted, but ${takenOut} of its ${total} bills ${takenOut === 1 ? 'was' : 'were'} already taken out of it.`;
	error.description =
		typeof error.description === 'string' && error.description !== ''
			? `${error.description} ${done}`
			: done;
	return error;
}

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
	const billIds = bills.map((bill) => bill.id);
	if (!billIds.every((billId) => typeof billId === 'string' || typeof billId === 'number')) {
		// Deleting the group anyway would leave that bill in it.
		throw new NodeOperationError(
			this.getNode(),
			'Firefly III returned a bill of the object group without an ID',
			{ itemIndex, description: 'Nothing was changed.' },
		);
	}
	let takenOut = 0;
	try {
		for (const billId of billIds) {
			await apiRequest(this, {
				method: 'PUT',
				path: ['bills', billId],
				body: { object_group_id: null },
				itemIndex,
				traceId,
			});
			takenOut++;
		}
		await apiRequestNoContent(this, {
			method: 'DELETE',
			path: ['object-groups', id],
			itemIndex,
			traceId,
		});
	} catch (error) {
		const explained = withProgress(error, takenOut, bills.length);
		throw explained;
	}
	return [{ deleted: true }];
}
