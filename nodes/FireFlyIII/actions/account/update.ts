import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { fieldProperties, fieldsToBody } from '../../helpers/fields';
import { checkLocation } from '../../helpers/location';
import { readRecordId, recordLocator } from '../../helpers/locators';
import { simplifyRecord } from '../../helpers/output';
import { asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { apiRequest } from '../../transport';
import { UPDATE_FIELDS } from './fields';

const show = { resource: ['account'], operation: ['update'] };

export const description: INodeProperties[] = [
	recordLocator({
		displayName: 'Account',
		name: 'accountId',
		searchListMethod: 'searchAccounts',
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
	const id = readRecordId(this, 'accountId', itemIndex, 'Account');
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

	checkLocation(this, body, itemIndex);

	const options = readCollection(this, 'options', itemIndex);
	const traceId = asTraceId(this, options.traceId, itemIndex);

	// Firefly III answers 500 when the opening balance of a liability is set
	// without its direction, so the node sends back the one the account has.
	if (typeof body.opening_balance === 'string' && body.liability_direction === undefined) {
		const current = await apiRequest(this, {
			method: 'GET',
			path: ['accounts', id],
			itemIndex,
			traceId,
		});
		const attributes = isPlainObject(current.data) ? current.data.attributes : undefined;
		const direction: unknown = isPlainObject(attributes)
			? attributes.liability_direction
			: undefined;
		if (typeof direction === 'string' && direction !== '') body.liability_direction = direction;
	}

	const reply = await apiRequest(this, {
		method: 'PUT',
		path: ['accounts', id],
		body,
		itemIndex,
		traceId,
	});
	return [isPlainObject(reply.data) ? simplifyRecord(reply.data) : reply];
}
