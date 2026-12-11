import type { IDataObject, IExecuteFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { asDate, describe, quoted } from './params';

/** The dates Firefly III accepts lie between these two. */
export const EARLIEST_DATE = '1970-01-03';
export const LATEST_DATE = '2038-01-16';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** A period given by its first and its last day, as `YYYY-MM-DD`. */
export interface DateRange {
	start?: string;
	end?: string;
}

/** True when both are dates and the first lies after the second. */
export function isAfter(start: string | undefined, end: string | undefined): boolean {
	if (start === undefined || end === undefined) return false;
	return DATE_ONLY.test(start) && DATE_ONLY.test(end) && start > end;
}

/** The error for a period that ends before it starts. */
export function startAfterEnd(
	context: IExecuteFunctions,
	itemIndex: number,
	description?: string,
): NodeOperationError {
	return new NodeOperationError(context.getNode(), "'Start Date' must not be after 'End Date'", {
		itemIndex,
		description,
	});
}

/**
 * A date for the query of a request. In a body Firefly III refuses a date it
 * cannot read. In a query it often does not: depending on the endpoint and the
 * version, the list comes back empty or unfiltered, without an error (seen on
 * 6.4.0 and 6.7.17). So text that is not a date is refused here.
 */
export function asQueryDate(
	context: IExecuteFunctions,
	value: unknown,
	itemIndex: number,
	label: string,
): string | undefined {
	const date = asDate(context, value, itemIndex, label);
	if (date === undefined || DATE_ONLY.test(date)) return date;
	throw new NodeOperationError(
		context.getNode(),
		`${quoted(label)} must be a date, but got ${describe(value)}`,
		{
			itemIndex,
			description: 'Use a date such as 2026-01-31, or an expression such as {{ $today }}.',
		},
	);
}

/**
 * Reads Start Date and End Date from a collection such as Filters. A start
 * after the end is refused here: depending on the endpoint and the version,
 * Firefly III swaps the two, returns nothing, or answers 422.
 */
export function readDateRange(
	context: IExecuteFunctions,
	values: IDataObject,
	itemIndex: number,
): DateRange {
	const start = asQueryDate(context, values.startDate, itemIndex, 'Start Date');
	const end = asQueryDate(context, values.endDate, itemIndex, 'End Date');
	if (isAfter(start, end)) throw startAfterEnd(context, itemIndex);
	return { start, end };
}

/**
 * Gives a range both of its ends, for the lists that answer 422 to a range
 * with one end (seen on 6.4.0 and 6.7.17). The end that is missing becomes the
 * earliest or the latest date Firefly III accepts. A range of one day gets an
 * end time, because 6.7.17 wants the end to lie after the start. An end that
 * was given and lies beyond those two dates becomes both ends, so that the
 * range is never turned around.
 */
export function closeRange(range: DateRange): Required<DateRange> {
	const start =
		range.start ??
		(range.end !== undefined && range.end < EARLIEST_DATE ? range.end : EARLIEST_DATE);
	const end =
		range.end ??
		(range.start !== undefined && range.start > LATEST_DATE ? range.start : LATEST_DATE);
	return { start, end: start === end ? `${end} 23:59:59` : end };
}
