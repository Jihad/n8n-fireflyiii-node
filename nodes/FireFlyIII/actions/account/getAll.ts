import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { listProperties, outputProperties, traceIdOption } from '../../helpers/descriptions';
import { shapeOutput } from '../../helpers/output';
import { asOption, asTraceId, readCollection, readLimit } from '../../helpers/params';
import { asQueryDate } from '../../helpers/ranges';
import { apiRequestAllItems } from '../../transport';
import { TYPE_FILTER_OPTIONS, valuesOf } from './types';

const show = { resource: ['account'], operation: ['getAll'] };

export const description: INodeProperties[] = [
	...listProperties(show),
	...outputProperties(show, 'name,type,current_balance'),
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add filter',
		default: {},
		displayOptions: { show },
		options: [
			{
				displayName: 'Balance Date',
				name: 'balanceDate',
				type: 'dateTime',
				default: '',
				description: 'Return the balance each account had on this day',
			},
			{
				displayName: 'Type',
				// Not `type`: the filters of a transaction list have one with other values.
				name: 'typeFilter',
				type: 'options',
				options: TYPE_FILTER_OPTIONS,
				default: 'all',
				description: 'Return only the accounts of this type',
			},
		],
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
	const filters = readCollection(this, 'filters', itemIndex);
	const options = readCollection(this, 'options', itemIndex);
	const records = await apiRequestAllItems(
		this,
		{
			method: 'GET',
			path: ['accounts'],
			query: {
				// Checked here so that the error names the field: Firefly III answers 422
				// to an unknown type.
				type: asOption(this, filters.typeFilter, itemIndex, 'Type', valuesOf(TYPE_FILTER_OPTIONS)),
				date: asQueryDate(this, filters.balanceDate, itemIndex, 'Balance Date'),
			},
			itemIndex,
			traceId: asTraceId(this, options.traceId, itemIndex),
		},
		readLimit(this, itemIndex),
	);
	return shapeOutput(this, itemIndex, records);
}
