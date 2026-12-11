import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { listProperties, outputProperties, traceIdOption } from '../../helpers/descriptions';
import {
	asBoolean,
	asTraceId,
	readCollection,
	readLimit,
	readRequiredString,
} from '../../helpers/params';
import { apiRequestAllItems } from '../../transport';
import { FIELDS_DESCRIPTION, shapeTransactions, splitOutOption } from './output';

const show = { resource: ['transaction'], operation: ['search'] };

export const description: INodeProperties[] = [
	{
		displayName: 'Query',
		name: 'query',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'e.g. category_is:Groceries amount_more:50 date_after:2026-01-01',
		description:
			'What to search for, in the search syntax of Firefly III. Plain words search the description; operators such as tag_is: or source_account_is: narrow the result. See the <a href="https://docs.firefly-iii.org/how-to/firefly-iii/features/search/">Firefly III search documentation</a>.',
		displayOptions: { show },
	},
	...listProperties(show),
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
	const query = readRequiredString(this, 'query', itemIndex, 'Query');
	const options = readCollection(this, 'options', itemIndex);

	const records = await apiRequestAllItems(
		this,
		{
			method: 'GET',
			path: ['search', 'transactions'],
			query: { query },
			itemIndex,
			traceId: asTraceId(this, options.traceId, itemIndex),
		},
		readLimit(this, itemIndex),
	);
	const splitOut = asBoolean(this, options.splitOut, itemIndex, 'Split Out Splits') === true;
	return shapeTransactions(this, itemIndex, records, splitOut);
}
