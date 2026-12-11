import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { listProperties, outputProperties, traceIdOption } from '../../helpers/descriptions';
import { readRecordId, recordLocator } from '../../helpers/locators';
import { shapeOutput } from '../../helpers/output';
import { asTraceId, readCollection, readLimit, readOption } from '../../helpers/params';
import { apiRequestAllItems } from '../../transport';
import { rangeOptions, readRange } from './range';

const show = { resource: ['bill'], operation: ['getAll'] };

const FILTER_BY = ['none', 'objectGroup'] as const;

export const description: INodeProperties[] = [
	{
		displayName: 'Filter By',
		// A name of its own: n8n keeps the value of a parameter when the resource
		// changes to one that has a parameter of the same name, and the Filter By
		// of another resource offers other records.
		name: 'billFilterBy',
		type: 'options',
		noDataExpression: true,
		default: 'none',
		displayOptions: { show },
		options: [
			{ name: 'None', value: 'none', description: 'Return all bills' },
			{
				name: 'Object Group',
				value: 'objectGroup',
				description: 'Return the bills of one object group',
			},
		],
	},
	recordLocator({
		displayName: 'Object Group',
		name: 'objectGroupId',
		searchListMethod: 'searchObjectGroups',
		displayOptions: { show: { ...show, billFilterBy: ['objectGroup'] } },
	}),
	...listProperties(show),
	...outputProperties(show, 'name,amount_min,amount_max'),
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: { show },
		options: [...rangeOptions, traceIdOption],
	},
];

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const filterBy = readOption(this, 'billFilterBy', itemIndex, 'Filter By', FILTER_BY, 'none');
	const path =
		filterBy === 'objectGroup'
			? ['object-groups', readRecordId(this, 'objectGroupId', itemIndex, 'Object Group'), 'bills']
			: ['bills'];
	const options = readCollection(this, 'options', itemIndex);
	const records = await apiRequestAllItems(
		this,
		{
			method: 'GET',
			path,
			query: readRange(this, options, itemIndex),
			itemIndex,
			traceId: asTraceId(this, options.traceId, itemIndex),
		},
		readLimit(this, itemIndex),
	);
	return shapeOutput(this, itemIndex, records);
}
