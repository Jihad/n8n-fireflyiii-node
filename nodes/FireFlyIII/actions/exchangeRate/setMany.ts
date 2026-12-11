import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { asLocatorText, recordLocator } from '../../helpers/locators';
import { simplifyRecord } from '../../helpers/output';
import {
	asAmount,
	asTraceId,
	isPlainObject,
	quoted,
	readCollection,
	readOption,
} from '../../helpers/params';
import type { Label } from '../../helpers/params';
import { apiRequest } from '../../transport';
import {
	asPlainDate,
	currencyPicker,
	dateField,
	rateField,
	readFrom,
	readOtherCurrency,
} from './fields';

const show = { resource: ['exchangeRate'], operation: ['setMany'] };

const SET_BY = ['date', 'pair'] as const;

const byDate = { ...show, exchangeRateSetBy: ['date'] };
const byPair = { ...show, exchangeRateSetBy: ['pair'] };

export const description: INodeProperties[] = [
	{
		displayName: 'Set',
		name: 'exchangeRateSetBy',
		type: 'options',
		noDataExpression: true,
		default: 'date',
		displayOptions: { show },
		options: [
			{
				name: 'Several Currencies on One Day',
				value: 'date',
				description: 'Rates from one currency to several others, all for the same day',
			},
			{
				name: 'Several Days of One Pair',
				value: 'pair',
				description: 'Rates from one currency to another, each for a day of its own',
			},
		],
	},
	currencyPicker(show, 'from'),
	currencyPicker(byPair, 'to'),
	{
		...dateField.property,
		required: true,
		description: 'The day all the rates are for',
		displayOptions: { show: byDate },
	},
	{
		displayName: 'Rates',
		name: 'ratesByCurrency',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		placeholder: 'Add rate',
		default: {},
		displayOptions: { show: byDate },
		options: [
			{
				displayName: 'Rate',
				name: 'rates',
				values: [
					recordLocator({
						displayName: 'To Currency',
						name: 'currency',
						searchListMethod: 'searchCurrencies',
						enterBy: 'code',
						description: 'The currency the rate converts to, by its code',
					}),
					{ ...rateField.property, required: true },
				],
			},
		],
	},
	{
		displayName: 'Rates',
		name: 'ratesByDate',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		placeholder: 'Add rate',
		default: {},
		displayOptions: { show: byPair },
		options: [
			{
				displayName: 'Rate',
				name: 'rates',
				values: [
					{ ...dateField.property, required: true },
					{ ...rateField.property, required: true },
				],
			},
		],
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

function fail(
	context: IExecuteFunctions,
	itemIndex: number,
	message: string,
	description?: string,
) {
	return new NodeOperationError(context.getNode(), message, { itemIndex, description });
}

/** The entries of a list of rates: `{ rates: [...] }` as the editor stores it. */
function readEntries(context: IExecuteFunctions, name: string, itemIndex: number): IDataObject[] {
	const list: unknown = readCollection(context, name, itemIndex).rates;
	const entries: unknown[] = Array.isArray(list) ? list : [];
	if (entries.length === 0) {
		// 6.4.0 answers HTTP 500 to an empty list of days, 6.7.17 stores nothing.
		throw fail(context, itemIndex, "Add at least one rate to 'Rates'", 'Nothing was sent.');
	}
	return entries.map((entry) => (isPlainObject(entry) ? entry : {}));
}

/**
 * Turns the entries into the object Firefly III takes: one key per currency
 * or day, and the rate as its value. A key given twice is refused, since the
 * second would replace the first without a word.
 */
function toRates(
	context: IExecuteFunctions,
	entries: IDataObject[],
	itemIndex: number,
	readKey: (entry: IDataObject, label: Label) => string | undefined,
	keyName: string,
): IDataObject {
	const rates: IDataObject = {};
	entries.forEach((entry, index) => {
		const where = ` of Rate ${index + 1}`;
		const keyLabel = { name: keyName, where };
		const key = readKey(entry, keyLabel);
		if (key === undefined) throw fail(context, itemIndex, `${quoted(keyLabel)} is required`);
		const rateLabel = { name: 'Rate', where };
		const rate = asAmount(context, entry.rate, itemIndex, rateLabel);
		if (rate === undefined) throw fail(context, itemIndex, `${quoted(rateLabel)} is required`);
		if (Object.prototype.hasOwnProperty.call(rates, key)) {
			throw fail(
				context,
				itemIndex,
				`'${keyName}' ${key} is given twice in 'Rates'`,
				'Give each one rate only.',
			);
		}
		rates[key] = rate;
	});
	return rates;
}

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const setBy = readOption(this, 'exchangeRateSetBy', itemIndex, 'Set', SET_BY, 'date');
	const from = readFrom(this, itemIndex);
	let path: string[];
	let body: IDataObject;

	if (setBy === 'date') {
		const raw: unknown = this.getNodeParameter('date', itemIndex, '');
		const date = asPlainDate(this, raw, itemIndex, 'Date');
		if (date === undefined) throw fail(this, itemIndex, "'Date' is required");
		const entries = readEntries(this, 'ratesByCurrency', itemIndex);
		const rates = toRates(
			this,
			entries,
			itemIndex,
			(entry, label) => asLocatorText(this, entry.currency, itemIndex, label),
			'To Currency',
		);
		path = ['exchange-rates', 'by-date', date];
		body = { from, rates };
	} else {
		const to = readOtherCurrency(this, itemIndex, from);
		const entries = readEntries(this, 'ratesByDate', itemIndex);
		path = ['exchange-rates', 'by-currencies', from, to];
		// The body is the list itself: one key per day.
		body = toRates(
			this,
			entries,
			itemIndex,
			(entry, label) => asPlainDate(this, entry.date, itemIndex, label),
			'Date',
		);
	}

	const options = readCollection(this, 'options', itemIndex);
	const reply = await apiRequest(this, {
		method: 'POST',
		path,
		body,
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	const records: unknown[] = Array.isArray(reply.data) ? reply.data : [];
	return records.filter(isPlainObject).map(simplifyRecord);
}
