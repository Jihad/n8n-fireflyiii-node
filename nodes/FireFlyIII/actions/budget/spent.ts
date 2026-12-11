import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { readDateRange } from '../../helpers/ranges';
import type { DateRange } from '../../helpers/ranges';

/**
 * The two dates Get and Get Many take. They do not narrow anything: with both,
 * Firefly III adds what was spent in the budget between them.
 */
export const spentDateOptions: INodeProperties[] = [
	{
		displayName: 'End Date',
		name: 'endDate',
		type: 'dateTime',
		default: '',
		description:
			"Report what was spent in the budget up to and including this day, in the field 'spent'. Needs 'Start Date'.",
	},
	{
		displayName: 'Start Date',
		name: 'startDate',
		type: 'dateTime',
		default: '',
		description:
			"Report what was spent in the budget from this day on, in the field 'spent'. Needs 'End Date'.",
	},
];

/**
 * Reads the two dates. One without the other is refused: Firefly III ignores
 * it and reports nothing, without saying so.
 */
export function readSpentRange(
	context: IExecuteFunctions,
	options: IDataObject,
	itemIndex: number,
): DateRange {
	const range = readDateRange(context, options, itemIndex);
	if ((range.start === undefined) !== (range.end === undefined)) {
		throw new NodeOperationError(
			context.getNode(),
			"'Start Date' and 'End Date' must be set together",
			{
				itemIndex,
				description: 'Firefly III reports what was spent only when it gets both dates.',
			},
		);
	}
	return range;
}
