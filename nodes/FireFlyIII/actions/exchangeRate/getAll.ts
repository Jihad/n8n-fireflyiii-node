import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { listProperties, outputProperties, traceIdOption } from '../../helpers/descriptions';
import { shapeOutput } from '../../helpers/output';
import { asTraceId, readCollection, readLimit, readOption } from '../../helpers/params';
import { apiRequestAllItems } from '../../transport';
import { currencyPicker, readFrom, readTo } from './fields';

const show = { resource: ['exchangeRate'], operation: ['getAll'] };

const FILTER_BY = ['none', 'pair'] as const;

export const description: INodeProperties[] = [
	{
		displayName: 'Filter By',
		// Not `filterBy`: Transaction > Get Many has one with other values, and n8n
		// keeps the value of a parameter when the resource changes.
		name: 'exchangeRateFilterBy',
		type: 'options',
		noDataExpression: true,
		default: 'none',
		description: 'Whether to return every rate or those between two currencies',
		displayOptions: { show },
		options: [
			{
				name: 'None',
				value: 'none',
				description:
					'Every rate. Firefly III 6.4.0 leaves out the rates it installs itself, and newer versions list them.',
			},
			{
				name: 'Pair',
				value: 'pair',
				description:
					"The rates between two currencies, in both directions: 'From Currency' to 'To Currency' and 'To Currency' to 'From Currency'",
			},
		],
	},
	currencyPicker({ ...show, exchangeRateFilterBy: ['pair'] }, 'from', 'One currency of the pair'),
	currencyPicker(
		{ ...show, exchangeRateFilterBy: ['pair'] },
		'to',
		'The other currency of the pair',
	),
	...listProperties(show),
	...outputProperties(show, 'from_currency_code,to_currency_code,rate'),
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
		'exchangeRateFilterBy',
		itemIndex,
		'Filter By',
		FILTER_BY,
		'none',
	);
	// The list of a pair ignores `start`, `end` and `date`, so there is no date filter.
	const path =
		filterBy === 'pair'
			? ['exchange-rates', readFrom(this, itemIndex), readTo(this, itemIndex)]
			: ['exchange-rates'];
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
