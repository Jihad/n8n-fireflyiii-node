import type { IExecuteFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { quoted } from '../../helpers/params';
import { asQueryDate, isAfter, startAfterEnd } from '../../helpers/ranges';

/** One end of the range of a report. Firefly III has no answer without either of them. */
function readDay(
	context: IExecuteFunctions,
	name: string,
	itemIndex: number,
	label: string,
	why: string,
): string {
	const value: unknown = context.getNodeParameter(name, itemIndex, '');
	const day = asQueryDate(context, value, itemIndex, label);
	if (day === undefined) {
		throw new NodeOperationError(context.getNode(), `${quoted(label)} is required`, {
			itemIndex,
			description: why,
		});
	}
	return day;
}

/**
 * The Start Date and the End Date of a report that needs both, as days.
 *
 * A start after the end is refused here. The servers refuse it too, each
 * report in words of its own, and one of them with `validation.after_or_equal`.
 *
 * @param why What the range is for, as the description of the error for a missing end.
 */
export function readDays(
	context: IExecuteFunctions,
	itemIndex: number,
	why: string,
): { start: string; end: string } {
	const start = readDay(context, 'startDate', itemIndex, 'Start Date', why);
	const end = readDay(context, 'endDate', itemIndex, 'End Date', why);
	if (isAfter(start, end)) throw startAfterEnd(context, itemIndex);
	return { start, end };
}

/** The end of a range of one day, in the form the servers take where they refuse the same day twice. */
export function endOfDay(day: string): string {
	return `${day} 23:59:59`;
}
