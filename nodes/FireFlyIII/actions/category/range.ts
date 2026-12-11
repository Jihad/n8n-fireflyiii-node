import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { asDate, describe } from '../../helpers/params';
import { EARLIEST_DATE, LATEST_DATE, isAfter, startAfterEnd } from '../../helpers/ranges';
import type { QueryParams } from '../../transport';

const PLAIN_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Start Date and End Date, inside the Options of Get and Get Many. */
export const rangeOptions: INodeProperties[] = [
	{
		displayName: 'End Date',
		name: 'endDate',
		type: 'dateTime',
		default: '',
		description:
			'Report what was spent, earned and transferred up to this day. Without a Start Date, from the first day Firefly III knows.',
	},
	{
		displayName: 'Start Date',
		name: 'startDate',
		type: 'dateTime',
		default: '',
		description:
			'Report what was spent, earned and transferred from this day. Without an End Date, up to the last day Firefly III knows.',
	},
];

function plainDate(
	context: IExecuteFunctions,
	value: unknown,
	itemIndex: number,
	label: string,
): string | undefined {
	const date = asDate(context, value, itemIndex, label);
	if (date === undefined || PLAIN_DATE.test(date)) return date;
	// Firefly III ignores a date it cannot read, and the sums come back empty.
	throw new NodeOperationError(
		context.getNode(),
		`${label} must be a date, but got ${describe(value)}`,
		{
			itemIndex,
			description: 'Use a date such as 2026-01-31, or an expression such as {{ $today }}.',
		},
	);
}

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
	const start = plainDate(context, options.startDate, itemIndex, 'Start Date');
	const end = plainDate(context, options.endDate, itemIndex, 'End Date');
	// Firefly III swaps the two without a word. It is more likely a mistake.
	if (isAfter(start, end)) throw startAfterEnd(context, itemIndex);
	if (start === undefined && end === undefined) return {};
	return { start: start ?? EARLIEST_DATE, end: end ?? LATEST_DATE };
}
