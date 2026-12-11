import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { listProperties, outputProperties, traceIdOption } from '../../helpers/descriptions';
import { readRecordId, recordLocator } from '../../helpers/locators';
import { shapeOutput } from '../../helpers/output';
import { asTraceId, readCollection, readLimit, readOption } from '../../helpers/params';
import { apiRequestAllItems } from '../../transport';

const show = { resource: ['piggyBank'], operation: ['getEvents'] };

const EVENTS_OF = ['piggyBank', 'transaction'] as const;

// An event is one change of what a piggy bank holds. Its amount is negative
// when money was taken out. A transaction that names the piggy bank makes one,
// and the event then carries the IDs of the transaction and of its split;
// when that transaction is deleted the event stays, without the IDs.
export const description: INodeProperties[] = [
	{
		displayName: 'Events Of',
		name: 'eventsOf',
		type: 'options',
		noDataExpression: true,
		default: 'piggyBank',
		displayOptions: { show },
		options: [
			{
				name: 'Piggy Bank',
				value: 'piggyBank',
				description: 'Return each time money was added to one piggy bank or taken from it',
			},
			{
				name: 'Transaction',
				value: 'transaction',
				description: 'Return what one transaction added to piggy banks or took from them',
			},
		],
	},
	recordLocator({
		displayName: 'Piggy Bank',
		name: 'piggyBankId',
		searchListMethod: 'searchPiggyBanks',
		displayOptions: { show: { ...show, eventsOf: ['piggyBank'] } },
	}),
	recordLocator({
		displayName: 'Transaction',
		name: 'transactionId',
		searchListMethod: 'searchTransactions',
		displayOptions: { show: { ...show, eventsOf: ['transaction'] } },
	}),
	...listProperties(show),
	...outputProperties(show, 'amount,transaction_group_id'),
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
	const eventsOf = readOption(this, 'eventsOf', itemIndex, 'Events Of', EVENTS_OF, 'piggyBank');
	const path =
		eventsOf === 'transaction'
			? [
					'transactions',
					readRecordId(this, 'transactionId', itemIndex, 'Transaction'),
					'piggy-bank-events',
				]
			: ['piggy-banks', readRecordId(this, 'piggyBankId', itemIndex, 'Piggy Bank'), 'events'];
	const options = readCollection(this, 'options', itemIndex);
	const records = await apiRequestAllItems(
		this,
		{
			method: 'GET',
			path,
			itemIndex,
			traceId: asTraceId(this, options.traceId, itemIndex),
		},
		readLimit(this, itemIndex),
	);
	return shapeOutput(this, itemIndex, records);
}
