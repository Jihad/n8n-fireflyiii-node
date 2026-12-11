import type { IDataObject, IExecuteFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import type { Field } from '../../helpers/fields';
import { recordLocator } from '../../helpers/locators';
import { isPlainObject, quoted } from '../../helpers/params';
import { apiRequest } from '../../transport';

/**
 * The fields of a budget, each declared once: the parameter the user sees and
 * the key Firefly III takes. Create and update are built from these lists.
 *
 * There is no Order: 6.4.0 and 6.7.17 ignore it on create and on update, and
 * answer 200.
 */

export const nameField: Field = {
	property: {
		displayName: 'Name',
		name: 'name',
		type: 'string',
		default: '',
		placeholder: 'e.g. Groceries',
	},
	kind: 'text',
	api: 'name',
	clear: false,
};

// The values the server takes, on create and on update alike. The
// specification does not list `adjusted`, and spells the period of half a year
// `half-year`, which the server answers with 422.
const autoBudgetTypeField: Field = {
	property: {
		displayName: 'Auto-Budget Type',
		name: 'autoBudgetType',
		type: 'options',
		options: [
			{
				name: 'Adjusted',
				value: 'adjusted',
				description: 'Add the amount every period and correct for overspending',
			},
			{
				name: 'None',
				value: 'none',
				description: 'No auto-budget. On an update, this removes the one the budget has.',
			},
			{
				name: 'Reset',
				value: 'reset',
				description: 'Set the amount as the limit of every period',
			},
			{
				name: 'Rollover',
				value: 'rollover',
				description: 'Add the amount every period to what is left of the limit',
			},
		],
		default: 'reset',
		description:
			"How Firefly III sets the limits of the budget by itself. A new auto-budget needs 'Auto-Budget Amount' and 'Auto-Budget Period' as well.",
	},
	kind: 'option',
	api: 'auto_budget_type',
};

const autoBudgetAmountField: Field = {
	property: {
		displayName: 'Auto-Budget Amount',
		name: 'autoBudgetAmount',
		type: 'string',
		default: '',
		placeholder: 'e.g. 250.00',
		description: 'The amount of the auto-budget for one period, more than zero',
	},
	kind: 'amount',
	api: 'auto_budget_amount',
	// Firefly III keeps the old amount when it gets an empty one.
	clear: false,
};

const autoBudgetCurrencyField: Field = {
	property: recordLocator({
		displayName: 'Auto-Budget Currency',
		name: 'autoBudgetCurrency',
		searchListMethod: 'searchCurrencies',
		enterBy: 'code',
		required: false,
		description:
			'The currency of the auto-budget. Without it, a new one is in your primary currency.',
	}),
	kind: 'code',
	api: 'auto_budget_currency_code',
	clear: false,
};

const autoBudgetPeriodField: Field = {
	property: {
		displayName: 'Auto-Budget Period',
		name: 'autoBudgetPeriod',
		type: 'options',
		options: [
			{ name: 'Daily', value: 'daily' },
			{ name: 'Half-Yearly', value: 'half_year' },
			{ name: 'Monthly', value: 'monthly' },
			{ name: 'Quarterly', value: 'quarterly' },
			{ name: 'Weekly', value: 'weekly' },
			{ name: 'Yearly', value: 'yearly' },
		],
		default: 'monthly',
		description: 'How long one period of the auto-budget is',
	},
	kind: 'option',
	api: 'auto_budget_period',
};

/** Create: what goes in Additional Fields. Update takes every one of them too. */
export const ADDITIONAL_FIELDS: Field[] = [
	{
		property: {
			displayName: 'Active',
			name: 'active',
			type: 'boolean',
			default: true,
			description: 'Whether the budget is in use',
		},
		kind: 'boolean',
		api: 'active',
	},
	autoBudgetAmountField,
	autoBudgetCurrencyField,
	autoBudgetPeriodField,
	autoBudgetTypeField,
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

/** Update: every field the endpoint takes. */
export const UPDATE_FIELDS: Field[] = [nameField, ...ADDITIONAL_FIELDS];

const TYPE = autoBudgetTypeField.api;
const AMOUNT = autoBudgetAmountField.api;
const PERIOD = autoBudgetPeriodField.api;
/** The fields that say how an auto-budget works. They mean nothing without a type. */
const DETAILS = [autoBudgetAmountField, autoBudgetCurrencyField, autoBudgetPeriodField];

const labelOf = (field: Field) => quoted(field.property.displayName);

function listed(fields: Field[]): string {
	const labels = fields.map(labelOf);
	if (labels.length < 2) return labels.join('');
	return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}

function fail(
	context: IExecuteFunctions,
	itemIndex: number,
	message: string,
	description?: string,
): NodeOperationError {
	return new NodeOperationError(context.getNode(), message, { itemIndex, description });
}

/** Type None says there is no auto-budget, so nothing else about one can be set. */
function refuseDetailsWithNone(
	context: IExecuteFunctions,
	body: IDataObject,
	itemIndex: number,
): void {
	const given = DETAILS.filter((field) => body[field.api] !== undefined);
	if (given.length === 0) return;
	throw fail(
		context,
		itemIndex,
		`${listed(given)} cannot be set when 'Auto-Budget Type' is None`,
		'None means the budget has no auto-budget. Remove the other auto-budget fields, or choose another type.',
	);
}

/**
 * Create: an auto-budget is given as a whole or not at all. Without a type
 * Firefly III drops the other auto-budget fields and still answers 200; with a
 * type it wants the amount and the period.
 */
export function checkAutoBudget(
	context: IExecuteFunctions,
	body: IDataObject,
	itemIndex: number,
): void {
	const type = body[TYPE];
	if (type === 'none') {
		refuseDetailsWithNone(context, body, itemIndex);
		// A new budget has no auto-budget unless it is given one, and the server
		// answers 422 to `none` without an amount.
		delete body[TYPE];
		return;
	}
	if (type === undefined) {
		const given = DETAILS.filter((field) => body[field.api] !== undefined);
		if (given.length === 0) return;
		throw fail(
			context,
			itemIndex,
			`'Auto-Budget Type' is required with ${listed(given)}`,
			'Firefly III ignores the other auto-budget fields when it gets no type.',
		);
	}
	const missing = [autoBudgetAmountField, autoBudgetPeriodField].filter(
		(field) => body[field.api] === undefined,
	);
	if (missing.length > 0) {
		throw fail(context, itemIndex, `${listed(missing)} must be set with 'Auto-Budget Type'`);
	}
}

/**
 * Update: makes the auto-budget part of the body one that Firefly III acts on.
 *
 * Seen on 6.4.0 and 6.7.17: without a type the server ignores the amount, the
 * period and the currency and answers 200. With a type it wants the amount,
 * and it wants the period too when the budget has no auto-budget yet (it
 * answers 500 otherwise). So the type and the amount the budget has are read
 * and sent again when the user changed another part.
 */
export async function completeAutoBudget(
	context: IExecuteFunctions,
	budgetId: string,
	body: IDataObject,
	itemIndex: number,
	traceId: string | undefined,
): Promise<void> {
	const type = body[TYPE];
	if (type === 'none') {
		refuseDetailsWithNone(context, body, itemIndex);
		// The server answers 422 to `none` without an amount above zero. It then
		// removes the auto-budget and does nothing with the amount.
		body[AMOUNT] = '1';
		return;
	}
	const changed = type !== undefined || DETAILS.some((field) => body[field.api] !== undefined);
	if (!changed) return;
	if (type !== undefined && body[AMOUNT] !== undefined && body[PERIOD] !== undefined) return;

	const current = await apiRequest(context, {
		method: 'GET',
		path: ['budgets', budgetId],
		itemIndex,
		traceId,
	});
	const attributes = isPlainObject(current.data) ? current.data.attributes : undefined;
	const stored = (key: string): string | undefined => {
		const value: unknown = isPlainObject(attributes) ? attributes[key] : undefined;
		return typeof value === 'string' && value !== '' ? value : undefined;
	};
	if (stored(TYPE) === undefined) {
		throw fail(
			context,
			itemIndex,
			"'Auto-Budget Type', 'Auto-Budget Amount' and 'Auto-Budget Period' must be set together",
			'The budget has no auto-budget yet, so Firefly III needs all three to create one.',
		);
	}
	body[TYPE] ??= stored(TYPE);
	body[AMOUNT] ??= stored(AMOUNT);
}
