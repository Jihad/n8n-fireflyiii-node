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
import { asDate, asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { apiRequest } from '../../transport';
import { accountsProperty, asAccounts } from './accounts';
import { ADDITIONAL_FIELDS, nameField, targetAmountField } from './fields';

const show = { resource: ['piggyBank'], operation: ['create'] };

const name: Field = {
	...nameField,
	property: { ...nameField.property, required: true, displayOptions: { show } },
};
const targetAmount: Field = {
	...targetAmountField,
	property: { ...targetAmountField.property, displayOptions: { show } },
};

export const description: INodeProperties[] = [
	name.property,
	{
		...accountsProperty(
			'Where the money of the piggy bank is. Add at least one account. With several, each holds a part of what is saved.',
		),
		displayOptions: { show },
	},
	targetAmount.property,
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
 * The ID of the currency of an account, which is the only currency its piggy
 * banks can have: Firefly III answers 422 to any other.
 *
 * The ID and not the code, although the server takes both. Given
 * `transaction_currency_code` it checks the code against the account and then
 * stores its primary currency, whichever code it was. Seen on 6.4.0 and 6.7.17.
 */
async function currencyOf(
	context: IExecuteFunctions,
	accountId: IDataObject[string],
	itemIndex: number,
	traceId: string | undefined,
): Promise<string> {
	const reply = await apiRequest(context, {
		method: 'GET',
		path: ['accounts', String(accountId)],
		itemIndex,
		traceId,
	});
	const attributes = isPlainObject(reply.data) ? reply.data.attributes : undefined;
	const id: unknown = isPlainObject(attributes) ? attributes.currency_id : undefined;
	if ((typeof id === 'string' && id !== '') || typeof id === 'number') return String(id);
	throw new NodeOperationError(
		context.getNode(),
		`Account ${String(accountId)} has no currency to give the piggy bank`,
		{
			itemIndex,
			description: 'A piggy bank saves in asset accounts and liabilities, which have a currency.',
		},
	);
}

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const read = (fields: Field[]) =>
		fieldsToBody(this, readFieldValues(this, fields, itemIndex), fields, itemIndex, {
			clearEmpty: false,
		});
	// The editor marks the name as required, but an expression or an AI agent
	// can still leave it empty.
	const body = read([name]);
	requireFields(this, body, [name], itemIndex);

	const listed: unknown = this.getNodeParameter('accounts', itemIndex, {});
	const accounts = asAccounts(this, listed, itemIndex);
	if (accounts.length === 0) {
		throw new NodeOperationError(this.getNode(), 'A piggy bank needs at least one account', {
			itemIndex,
			description: "Add an account to 'Accounts'.",
		});
	}
	body.accounts = accounts;

	Object.assign(
		body,
		read([targetAmount]),
		fieldsToBody(
			this,
			readCollection(this, 'additionalFields', itemIndex),
			ADDITIONAL_FIELDS,
			itemIndex,
			{ clearEmpty: false },
		),
	);

	// Firefly III answers 422 to a piggy bank without a target amount, a start
	// date or a currency, none of which its own form asks for. The node fills
	// them in the way that form does: no target, which is what a target of zero
	// means; today; and the currency of the account.
	body.target_amount ??= '0';
	body.start_date ??= asDate(this, new Date(), itemIndex, 'Start Date');
	const options = readCollection(this, 'options', itemIndex);
	const traceId = asTraceId(this, options.traceId, itemIndex);
	body.transaction_currency_id = await currencyOf(this, accounts[0].account_id, itemIndex, traceId);

	const reply = await apiRequest(this, {
		method: 'POST',
		path: ['piggy-banks'],
		body,
		itemIndex,
		traceId,
	});
	return [isPlainObject(reply.data) ? simplifyRecord(reply.data) : reply];
}
