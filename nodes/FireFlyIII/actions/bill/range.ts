import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { asDate } from '../../helpers/params';
import type { QueryParams } from '../../transport';

const DESCRIPTION =
	'Firefly III lists when a bill is due (pay_dates) and when it was paid (paid_dates) between Start Date and End Date. Set both, or neither.';

/** For the Options of the operations that return bills. */
export const rangeOptions: INodeProperties[] = [
	{
		displayName: 'End Date',
		name: 'endDate',
		type: 'dateTime',
		default: '',
		description: DESCRIPTION,
	},
	{
		displayName: 'Start Date',
		name: 'startDate',
		type: 'dateTime',
		default: '',
		description: DESCRIPTION,
	},
];

/**
 * The range to work out payment dates for. Firefly III 6.4.0 ignores a range
 * with one end, and newer versions answer 422 to it, so the node asks for both.
 */
export function readRange(
	context: IExecuteFunctions,
	options: IDataObject,
	itemIndex: number,
): QueryParams {
	const start = asDate(context, options.startDate, itemIndex, 'Start Date');
	const end = asDate(context, options.endDate, itemIndex, 'End Date');
	if (start === undefined && end === undefined) return {};
	if (start === undefined || end === undefined) {
		throw new NodeOperationError(
			context.getNode(),
			'Start Date and End Date must be set together',
			{
				itemIndex,
				description: 'Firefly III works out the payment dates of a bill for a range with two ends.',
			},
		);
	}
	// Newer versions answer 422 to a range that starts and ends on the same
	// day. The last second of that day as the end is taken by every version.
	return { start, end: start === end ? `${end} 23:59:59` : end };
}
