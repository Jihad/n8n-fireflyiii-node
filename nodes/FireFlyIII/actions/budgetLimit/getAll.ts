import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { listProperties, outputProperties, traceIdOption } from '../../helpers/descriptions';
import { shapeOutput } from '../../helpers/output';
import { asTraceId, readCollection, readLimit, readOption } from '../../helpers/params';
import { closeRange, readDateRange } from '../../helpers/ranges';
import { apiRequestAllItems } from '../../transport';
import { budgetPicker, limitsPath } from './fields';

const show = { resource: ['budgetLimit'], operation: ['getAll'] };

const FILTER_BY = ['budget', 'none'] as const;

export const description: INodeProperties[] = [
	{
		displayName: 'Filter By',
		// Not `filterBy`: Transaction > Get Many has one with other values, and n8n
		// keeps the value of a parameter when the resource changes.
		name: 'budgetLimitFilterBy',
		type: 'options',
		noDataExpression: true,
		default: 'none',
		description: 'Whether to return the limits of every budget or those of one',
		displayOptions: { show },
		options: [
			{ name: 'Budget', value: 'budget', description: 'The limits of one budget' },
			{ name: 'None', value: 'none', description: 'The limits of every budget' },
		],
	},
	budgetPicker({ ...show, budgetLimitFilterBy: ['budget'] }),
	...listProperties(show),
	...outputProperties(show, 'amount,start,end'),
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add filter',
		default: {},
		displayOptions: { show },
		options: [
			{
				displayName: 'End Date',
				name: 'endDate',
				type: 'dateTime',
				default: '',
				description: 'Return only the limits whose period overlaps the time up to this day',
			},
			{
				displayName: 'Start Date',
				name: 'startDate',
				type: 'dateTime',
				default: '',
				description: 'Return only the limits whose period overlaps the time from this day on',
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
	const filterBy = readOption(
		this,
		'budgetLimitFilterBy',
		itemIndex,
		'Filter By',
		FILTER_BY,
		'none',
	);
	const ofBudget = filterBy === 'budget';
	const path = ofBudget ? limitsPath(this, itemIndex) : ['budget-limits'];
	const range = readDateRange(this, readCollection(this, 'filters', itemIndex), itemIndex);
	const options = readCollection(this, 'options', itemIndex);

	// The two lists read a date range differently, and so do the two versions:
	// `/budget-limits` answers 422 to one date, on 6.4.0 to none as well, and on
	// 6.7.17 to one day at both ends. The list of a budget takes one date, and
	// then returns the limits that start after it or end before it. A range with
	// both ends means the same on both lists and both versions: the limits whose
	// period overlaps it. So that is what is sent whenever a date matters.
	const dated = range.start !== undefined || range.end !== undefined;
	const query = dated || !ofBudget ? closeRange(range) : {};

	const records = await apiRequestAllItems(
		this,
		{
			method: 'GET',
			path,
			query,
			itemIndex,
			traceId: asTraceId(this, options.traceId, itemIndex),
		},
		readLimit(this, itemIndex),
	);
	return shapeOutput(this, itemIndex, records);
}
