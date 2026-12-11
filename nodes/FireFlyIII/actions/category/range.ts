import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import {
	EARLIEST_DATE,
	LATEST_DATE,
	asQueryDate,
	isAfter,
	startAfterEnd,
} from '../../helpers/ranges';
import type { QueryParams } from '../../transport';

/** Start Date and End Date, inside the Options of Get and Get Many. */
export const rangeOptions: INodeProperties[] = [
	{
		displayName: 'End Date',
		name: 'endDate',
		type: 'dateTime',
		default: '',
		description:
			"Report what was spent, earned and transferred up to this day. Without a 'Start Date', from the first day Firefly III knows.",
	},
	{
		displayName: 'Start Date',
		name: 'startDate',
		type: 'dateTime',
		default: '',
		description:
			"Report what was spent, earned and transferred from this day. Without an 'End Date', up to the last day Firefly III knows.",
	},
];

/**
 * The query that makes Firefly III report the sums of a category. It does so
 * only for a range with both ends, and ignores one end alone without saying
 * so, so a missing end is filled in. Seen on 6.4.0 and 6.7.17.
 */
export function readRange(
	context: IExecuteFunctions,
	options: IDataObject,
	itemIndex: number,
): QueryParams {
	const start = asQueryDate(context, options.startDate, itemIndex, 'Start Date');
	const end = asQueryDate(context, options.endDate, itemIndex, 'End Date');
	// Firefly III swaps the two without a word. It is more likely a mistake.
	if (isAfter(start, end)) throw startAfterEnd(context, itemIndex);
	if (start === undefined && end === undefined) return {};
	return { start: start ?? EARLIEST_DATE, end: end ?? LATEST_DATE };
}
