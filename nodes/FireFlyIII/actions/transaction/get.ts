import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { outputProperties, traceIdOption } from '../../helpers/descriptions';
import { readRecordId, recordLocator } from '../../helpers/locators';
import {
	asBoolean,
	asTraceId,
	isPlainObject,
	readCollection,
	readOption,
} from '../../helpers/params';
import { apiRequest } from '../../transport';
import { FIELDS_DESCRIPTION, shapeTransactions, splitOutOption } from './output';
import { readSplitId, splitIdProperty } from './splits';

const show = { resource: ['transaction'], operation: ['get'] };
const LOOK_UP_BY = ['transactionId', 'splitId'] as const;

export const description: INodeProperties[] = [
	{
		displayName: 'Look Up By',
		name: 'lookUpBy',
		type: 'options',
		noDataExpression: true,
		default: 'transactionId',
		displayOptions: { show },
		options: [
			{
				name: 'Split ID',
				value: 'splitId',
				description: 'Find the transaction that one of its splits belongs to',
			},
			{
				name: 'Transaction ID',
				value: 'transactionId',
			},
		],
	},
	recordLocator({
		displayName: 'Transaction',
		name: 'transactionId',
		searchListMethod: 'searchTransactions',
		displayOptions: { show: { ...show, lookUpBy: ['transactionId'] } },
	}),
	splitIdProperty({ ...show, lookUpBy: ['splitId'] }),
	...outputProperties(show, 'amount,description,date', FIELDS_DESCRIPTION),
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: { show },
		options: [splitOutOption, traceIdOption],
	},
];

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const lookUpBy = readOption(
		this,
		'lookUpBy',
		itemIndex,
		'Look Up By',
		LOOK_UP_BY,
		'transactionId',
	);
	const path =
		lookUpBy === 'splitId'
			? ['transaction-journals', readSplitId(this, itemIndex)]
			: ['transactions', readRecordId(this, 'transactionId', itemIndex, 'Transaction')];
	const options = readCollection(this, 'options', itemIndex);

	const reply = await apiRequest(this, {
		method: 'GET',
		path,
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	const splitOut = asBoolean(this, options.splitOut, itemIndex, 'Split Out Splits') === true;
	return shapeTransactions(
		this,
		itemIndex,
		[isPlainObject(reply.data) ? reply.data : reply],
		splitOut,
	);
}
