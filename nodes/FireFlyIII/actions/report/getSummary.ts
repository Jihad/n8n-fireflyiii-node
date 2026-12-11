import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { asLocatorText, recordLocator } from '../../helpers/locators';
import { asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { apiRequest } from '../../transport';
import type { QueryParams } from '../../transport';
import { endOfDay, readDays } from './days';

const show = { resource: ['report'], operation: ['getSummary'] };

export const description: INodeProperties[] = [
	{
		displayName: 'Start Date',
		name: 'startDate',
		type: 'dateTime',
		default: '',
		required: true,
		description: 'The first day the summary covers',
		displayOptions: { show },
	},
	{
		displayName: 'End Date',
		name: 'endDate',
		type: 'dateTime',
		default: '',
		required: true,
		description: 'The last day the summary covers, as a whole',
		displayOptions: { show },
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: { show },
		options: [
			recordLocator({
				displayName: 'Currency',
				name: 'currency',
				searchListMethod: 'searchCurrencies',
				enterBy: 'code',
				required: false,
				description:
					'Return only the figures in this currency. Without it, the summary has the figures of every currency that is in use.',
			}),
			traceIdOption,
		],
	},
];

/**
 * The figures of Firefly III's dashboard for a range of days: the balance,
 * what was spent and earned, bills paid and unpaid, what is left to spend and
 * the net worth, each per currency.
 *
 * The server answers with one object, with a key per figure and currency such
 * as `net-worth-in-EUR`. It is returned as one item and as it is, so that a
 * figure is read by its key. It is not a record: there is no Output to choose.
 *
 * Seen on 6.4.0 and 6.7.17: both ends of the range are needed (422, or HTTP
 * 500 on 6.4.0 without any). The same day at both ends is refused by 6.4.0
 * and taken with the last second of the day as the end by both. 6.4.0 narrows
 * the answer to `currency_code` and answers `[]` for a currency that is not in
 * use; newer versions ignore it. So the node narrows the answer as well.
 */
export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const { start, end } = readDays(
		this,
		itemIndex,
		"A summary covers the days between a 'Start Date' and an 'End Date'.",
	);
	const options = readCollection(this, 'options', itemIndex);
	const currency = asLocatorText(this, options.currency, itemIndex, 'Currency');

	const query: QueryParams = { start, end: start === end ? endOfDay(end) : end };
	if (currency !== undefined) query.currency_code = currency;

	const reply: unknown = await apiRequest(this, {
		method: 'GET',
		path: ['summary', 'basic'],
		query,
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	const figures: IDataObject = {};
	for (const [key, figure] of Object.entries(isPlainObject(reply) ? reply : {})) {
		if (!isPlainObject(figure)) continue;
		if (currency !== undefined && figure.currency_code !== currency) continue;
		figures[key] = figure;
	}
	return [figures];
}
