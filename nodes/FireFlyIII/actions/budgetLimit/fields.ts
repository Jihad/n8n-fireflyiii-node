import type { IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import type { ShowFor } from '../../helpers/descriptions';
import type { Field } from '../../helpers/fields';
import { asEnteredId, readRecordId, recordLocator } from '../../helpers/locators';

/**
 * The fields of a budget limit, each declared once: the parameter the user
 * sees and the key Firefly III takes. Create and update are built from these.
 *
 * What an empty value does was seen on 6.4.0 and 6.7.17. Only the notes can be
 * cleared.
 */

export const amountField: Field = {
	property: {
		displayName: 'Amount',
		name: 'amount',
		type: 'string',
		default: '',
		placeholder: 'e.g. 250.00',
		description: 'What may be spent in the budget during the period, more than zero',
	},
	kind: 'amount',
	api: 'amount',
	// Firefly III stores an empty amount as zero, an amount it otherwise answers with 422.
	clear: false,
};

export const startField: Field = {
	property: {
		displayName: 'Start Date',
		name: 'startDate',
		type: 'dateTime',
		default: '',
		description: 'The first day of the period the limit covers',
	},
	kind: 'date',
	api: 'start',
	clear: false,
};

export const endField: Field = {
	property: {
		displayName: 'End Date',
		name: 'endDate',
		type: 'dateTime',
		default: '',
		description: 'The last day of the period the limit covers',
	},
	kind: 'date',
	api: 'end',
	clear: false,
};

/** Create: what goes in Additional Fields. */
export const ADDITIONAL_FIELDS: Field[] = [
	{
		property: recordLocator({
			displayName: 'Currency',
			name: 'currency',
			searchListMethod: 'searchCurrencies',
			enterBy: 'code',
			required: false,
			description:
				'The currency of the amount. Without it, a new limit is in your primary currency.',
		}),
		kind: 'code',
		api: 'currency_code',
		clear: false,
	},
	{
		property: {
			displayName: 'Notes',
			name: 'notes',
			type: 'string',
			typeOptions: { rows: 4 },
			default: '',
		},
		kind: 'text',
		api: 'notes',
	},
];

/**
 * Update: every field the endpoint acts on. The budget is not among them: the
 * server ignores a `budget_id` in the body, so a limit cannot be moved.
 */
export const UPDATE_FIELDS: Field[] = [amountField, startField, endField, ...ADDITIONAL_FIELDS];

/** The budget a limit belongs to. Every address of a limit starts with it. */
export function budgetPicker(show: ShowFor, description?: string): INodeProperties {
	return recordLocator({
		displayName: 'Budget',
		name: 'budgetId',
		searchListMethod: 'searchBudgets',
		description,
		displayOptions: { show },
	});
}

/** There is no list of limits to pick from, so a limit is named by its ID. */
export function limitIdProperty(show: ShowFor): INodeProperties {
	return {
		displayName: 'Budget Limit ID',
		name: 'budgetLimitId',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'e.g. 42',
		description: 'The ID of a limit of the budget above',
		displayOptions: { show },
	};
}

/** The path of the budget's limits: where a limit is created and where they are listed. */
export function limitsPath(context: IExecuteFunctions, itemIndex: number): string[] {
	return ['budgets', readRecordId(context, 'budgetId', itemIndex, 'Budget'), 'limits'];
}

/** The path of one limit, from the Budget and Budget Limit ID parameters. */
export function limitPath(context: IExecuteFunctions, itemIndex: number): string[] {
	const path = limitsPath(context, itemIndex);
	const raw: unknown = context.getNodeParameter('budgetLimitId', itemIndex, '');
	const limit = asEnteredId(context, raw, itemIndex, 'Budget Limit ID');
	if (limit === undefined) {
		throw new NodeOperationError(context.getNode(), "'Budget Limit ID' is required", { itemIndex });
	}
	return [...path, limit];
}
