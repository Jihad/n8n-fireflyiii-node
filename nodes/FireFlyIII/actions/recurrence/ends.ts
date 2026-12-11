import type { IDataObject, IExecuteFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

/**
 * A recurrence ends on a day (`repeat_until`), after a number of transactions
 * (`nr_of_repetitions`), or never. Firefly III answers 422 when both are set,
 * and on create when neither key is present; an update that sets one removes
 * the other. Seen on 6.4.0 and 6.7.17.
 */
export function checkEnds(context: IExecuteFunctions, body: IDataObject, itemIndex: number): void {
	if ('repeat_until' in body && 'nr_of_repetitions' in body) {
		throw new NodeOperationError(
			context.getNode(),
			'Set either Repeat Until or Number of Repetitions, not both',
			{
				itemIndex,
				description:
					'A recurrence ends on a day or after a number of transactions. Without either it repeats without end.',
			},
		);
	}
}
