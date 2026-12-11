import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import {
	fieldProperties,
	fieldsToBody,
	readFieldValues,
	requireFields,
} from '../../helpers/fields';
import type { Field } from '../../helpers/fields';
import { simplifyRecord } from '../../helpers/output';
import { asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { apiRequest, apiRequestAllItems } from '../../transport';
import { ADDITIONAL_FIELDS, checkAutoBudget, nameField } from './fields';

const show = { resource: ['budget'], operation: ['create'] };

const name: Field = {
	...nameField,
	property: { ...nameField.property, required: true, displayOptions: { show } },
};

export const description: INodeProperties[] = [
	name.property,
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add field',
		default: {},
		displayOptions: { show },
		options: fieldProperties(ADDITIONAL_FIELDS),
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: { show },
		options: [traceIdOption],
	},
];

/**
 * Stops when Firefly III has no currency with this code. On create, 6.4.0 and
 * 6.7.17 put the primary currency in the place of a code they do not know
 * (`eur` is one) and answer 200. The update endpoint answers 422 by itself.
 */
async function requireKnownCurrency(
	context: IExecuteFunctions,
	code: string,
	itemIndex: number,
	traceId: string | undefined,
): Promise<void> {
	const currencies = await apiRequestAllItems(context, {
		method: 'GET',
		path: ['currencies'],
		itemIndex,
		traceId,
	});
	const known = currencies.some(
		(currency) => isPlainObject(currency.attributes) && currency.attributes.code === code,
	);
	if (known) return;
	throw new NodeOperationError(
		context.getNode(),
		`Firefly III has no currency with the code "${code}"`,
		{
			itemIndex,
			description:
				'A code is written in capital letters, such as EUR. Nothing was created: Firefly III would have used your primary currency instead, without saying so.',
		},
	);
}

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const body = fieldsToBody(this, readFieldValues(this, [name], itemIndex), [name], itemIndex, {
		clearEmpty: false,
	});
	// The editor marks the name as required, but an expression or an AI agent can
	// still leave it empty, and Firefly III would answer 422.
	requireFields(this, body, [name], itemIndex);
	Object.assign(
		body,
		fieldsToBody(
			this,
			readCollection(this, 'additionalFields', itemIndex),
			ADDITIONAL_FIELDS,
			itemIndex,
			{ clearEmpty: false },
		),
	);
	checkAutoBudget(this, body, itemIndex);

	const options = readCollection(this, 'options', itemIndex);
	const traceId = asTraceId(this, options.traceId, itemIndex);
	const currency: unknown = body.auto_budget_currency_code;
	if (typeof currency === 'string') await requireKnownCurrency(this, currency, itemIndex, traceId);

	const reply = await apiRequest(this, {
		method: 'POST',
		path: ['budgets'],
		body,
		itemIndex,
		traceId,
	});
	return [isPlainObject(reply.data) ? simplifyRecord(reply.data) : reply];
}
