import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { readLocatorText } from '../../helpers/locators';
import { asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { apiRequest, apiRequestAllItems, apiRequestNoContent } from '../../transport';
import { currencyPicker } from './fields';

const show = { resource: ['currency'], operation: ['delete'] };

export const description: INodeProperties[] = [
	currencyPicker(
		show,
		'The currency to delete, by its code. Firefly III refuses the primary currency and one in use, and this node refuses one that has exchange rates.',
	),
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

/** Whether an exchange rate, as the list returns it, names the currency. */
function names(rate: IDataObject, code: string): boolean {
	const attributes = isPlainObject(rate.attributes) ? rate.attributes : {};
	return attributes.from_currency_code === code || attributes.to_currency_code === code;
}

/**
 * The code as Firefly III has it. A database that does not tell upper case
 * from lower case finds EUR when it is asked for `eur`, and deletes it; the
 * rates name EUR, so that is the code to look for in them.
 */
async function storedCode(
	context: IExecuteFunctions,
	code: string,
	itemIndex: number,
	traceId: string | undefined,
): Promise<string> {
	const reply = await apiRequest(context, {
		method: 'GET',
		path: ['currencies', code],
		itemIndex,
		traceId,
	});
	const attributes =
		isPlainObject(reply.data) && isPlainObject(reply.data.attributes) ? reply.data.attributes : {};
	return typeof attributes.code === 'string' && attributes.code !== '' ? attributes.code : code;
}

/**
 * Refuses a currency that still has exchange rates. Firefly III deletes it
 * and keeps the rates, and from then on 6.4.0 and 6.7.17 answer HTTP 500 to
 * every list of exchange rates, and to each of those rates.
 */
async function checkNoRates(
	context: IExecuteFunctions,
	code: string,
	itemIndex: number,
	traceId: string | undefined,
): Promise<void> {
	const rates = await apiRequestAllItems(context, {
		method: 'GET',
		path: ['exchange-rates'],
		itemIndex,
		traceId,
	});
	const count = rates.filter((rate) => names(rate, code)).length;
	if (count === 0) return;
	throw new NodeOperationError(
		context.getNode(),
		`The currency ${code} has ${count} exchange rate${count === 1 ? '' : 's'}, so it was not deleted`,
		{
			itemIndex,
			description:
				'Firefly III would keep the rates of a deleted currency and could then no longer list any exchange rate. Delete its rates first, with Exchange Rate > Delete, in both directions of each pair.',
		},
	);
}

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const code = readLocatorText(this, 'currencyCode', itemIndex, 'Currency');
	const options = readCollection(this, 'options', itemIndex);
	const traceId = asTraceId(this, options.traceId, itemIndex);
	await checkNoRates(this, await storedCode(this, code, itemIndex, traceId), itemIndex, traceId);
	await apiRequestNoContent(this, {
		method: 'DELETE',
		path: ['currencies', code],
		itemIndex,
		traceId,
	});
	return [{ deleted: true }];
}
