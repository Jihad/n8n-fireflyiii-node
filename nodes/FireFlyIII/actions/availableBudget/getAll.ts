import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { listProperties, outputProperties, traceIdOption } from '../../helpers/descriptions';
import { shapeOutput } from '../../helpers/output';
import { asTraceId, readCollection, readLimit } from '../../helpers/params';
import { closeRange, readDateRange } from '../../helpers/ranges';
import { apiRequestAllItems } from '../../transport';

const show = { resource: ['availableBudget'], operation: ['getAll'] };

export const description: INodeProperties[] = [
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
				description: 'Return only the available budgets whose period ends on or before this day',
			},
			{
				displayName: 'Start Date',
				name: 'startDate',
				type: 'dateTime',
				default: '',
				description: 'Return only the available budgets whose period starts on or after this day',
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
	const range = readDateRange(this, readCollection(this, 'filters', itemIndex), itemIndex);
	const options = readCollection(this, 'options', itemIndex);

	// Without dates both versions return every available budget. With both they
	// return those whose whole period lies in the range. One date, or one day
	// at both ends, is answered with 422 by 6.7.17 and with something else than
	// was asked for by 6.4.0, so a range always goes out with both of its ends.
	const dated = range.start !== undefined || range.end !== undefined;

	const records = await apiRequestAllItems(
		this,
		{
			method: 'GET',
			path: ['available-budgets'],
			query: dated ? closeRange(range) : {},
			itemIndex,
			traceId: asTraceId(this, options.traceId, itemIndex),
		},
		readLimit(this, itemIndex),
	);
	return shapeOutput(this, itemIndex, records);
}
