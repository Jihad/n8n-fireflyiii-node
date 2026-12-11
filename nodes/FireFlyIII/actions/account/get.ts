import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { outputProperties, traceIdOption } from '../../helpers/descriptions';
import { readRecordId, recordLocator } from '../../helpers/locators';
import { shapeOutput } from '../../helpers/output';
import { asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { asQueryDate } from '../../helpers/ranges';
import { apiRequest } from '../../transport';

const show = { resource: ['account'], operation: ['get'] };

export const description: INodeProperties[] = [
	recordLocator({
		displayName: 'Account',
		name: 'accountId',
		searchListMethod: 'searchAccounts',
		displayOptions: { show },
	}),
	...outputProperties(show, 'name,type,current_balance'),
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: { show },
		options: [
			{
				displayName: 'Balance Date',
				name: 'balanceDate',
				type: 'dateTime',
				default: '',
				description: 'Return the balance the account had on this day',
			},
			traceIdOption,
		],
	},
];

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const id = readRecordId(this, 'accountId', itemIndex, 'Account');
	const options = readCollection(this, 'options', itemIndex);
	const reply = await apiRequest(this, {
		method: 'GET',
		path: ['accounts', id],
		// A plain `date`: the server answers 422 to anything but one date value.
		query: { date: asQueryDate(this, options.balanceDate, itemIndex, 'Balance Date') },
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	return shapeOutput(this, itemIndex, [isPlainObject(reply.data) ? reply.data : reply]);
}
