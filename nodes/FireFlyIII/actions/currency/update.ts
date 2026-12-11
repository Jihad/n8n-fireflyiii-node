import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { fieldProperties, fieldsToBody } from '../../helpers/fields';
import { readLocatorText } from '../../helpers/locators';
import { simplifyRecord } from '../../helpers/output';
import { asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { apiRequest } from '../../transport';
import { UPDATE_FIELDS, checkPrimary, currencyPicker } from './fields';

const show = { resource: ['currency'], operation: ['update'] };

export const description: INodeProperties[] = [
	currencyPicker(show),
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add field',
		default: {},
		description: 'Only the fields you add are changed. No field of a currency can be cleared.',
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

/**
 * Firefly III answers 409 with an empty list, and no message, when it will not
 * disable a currency: the primary one, one in use, or the only enabled one.
 * The transport would take that reply for one from a proxy.
 */
function explainRefusal(
	context: IExecuteFunctions,
	error: unknown,
	body: IDataObject,
	itemIndex: number,
): unknown {
	if (!(error instanceof NodeApiError) || error.httpCode !== '409') return error;
	// Its own 409 comes with an empty list. One with a message is another refusal.
	if (body.enabled !== false || error.context.data !== undefined) return error;
	const message = 'Firefly III refused to disable the currency (HTTP 409)';
	return new NodeApiError(
		context.getNode(),
		{ message },
		{
			message,
			description:
				'It is the primary currency, it is in use, or it is the only enabled currency. Nothing was changed.',
			httpCode: '409',
			itemIndex,
		},
	);
}

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const code = readLocatorText(this, 'currencyCode', itemIndex, 'Currency');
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
	checkPrimary(this, body, itemIndex, true);

	const options = readCollection(this, 'options', itemIndex);
	// On 6.4.0 every create and every update clears a flag of the currency, and
	// the currency pickers of 6.4.0 search only the currencies that have it.
	// 6.7.17 searches another list.
	let reply: IDataObject;
	try {
		reply = await apiRequest(this, {
			method: 'PUT',
			path: ['currencies', code],
			body,
			itemIndex,
			traceId: asTraceId(this, options.traceId, itemIndex),
		});
	} catch (error) {
		const explained = explainRefusal(this, error, body, itemIndex);
		throw explained;
	}
	return [isPlainObject(reply.data) ? simplifyRecord(reply.data) : reply];
}
