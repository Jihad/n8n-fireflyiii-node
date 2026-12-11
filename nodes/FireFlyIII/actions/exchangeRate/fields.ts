import type { IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import type { ShowFor } from '../../helpers/descriptions';
import type { Field } from '../../helpers/fields';
import { asEnteredId, readLocatorText, recordLocator } from '../../helpers/locators';
import { asDate, describe, quoted } from '../../helpers/params';
import type { Label } from '../../helpers/params';

/**
 * The fields of an exchange rate, each declared once: the parameter the user
 * sees and the key Firefly III takes.
 *
 * Seen on 6.4.0 and 6.7.17: an update needs the rate, and answers 422 to an
 * empty one and to a date of null. Neither can be cleared.
 */

export const rateField: Field = {
	property: {
		displayName: 'Rate',
		name: 'rate',
		type: 'string',
		default: '',
		placeholder: 'e.g. 1.0825',
		description:
			"How much one unit of the 'From Currency' is worth in the 'To Currency', above zero",
	},
	kind: 'amount',
	api: 'rate',
	clear: false,
};

export const dateField: Field = {
	property: {
		displayName: 'Date',
		name: 'date',
		type: 'dateTime',
		default: '',
		description: 'The day the rate is for',
	},
	kind: 'date',
	api: 'date',
	clear: false,
};

/** Update: what goes in Update Fields. The rate is a parameter of its own. */
export const UPDATE_FIELDS: Field[] = [dateField];

/** The currency a rate converts from, or to. */
export function currencyPicker(
	show: ShowFor,
	end: 'from' | 'to',
	description?: string,
): INodeProperties {
	return recordLocator({
		displayName: end === 'from' ? 'From Currency' : 'To Currency',
		name: end === 'from' ? 'fromCurrency' : 'toCurrency',
		searchListMethod: 'searchCurrencies',
		enterBy: 'code',
		description:
			description ??
			(end === 'from'
				? 'The currency the rate converts from, by its code'
				: 'The currency the rate converts to, by its code'),
		displayOptions: { show },
	});
}

export function readFrom(context: IExecuteFunctions, itemIndex: number): string {
	return readLocatorText(context, 'fromCurrency', itemIndex, 'From Currency');
}

export function readTo(context: IExecuteFunctions, itemIndex: number): string {
	return readLocatorText(context, 'toCurrency', itemIndex, 'To Currency');
}

/**
 * The second currency of a rate that is about to be stored. Given a pair,
 * Firefly III stores a rate from a currency to itself (6.4.0 and 6.7.17), so
 * that is refused here. Get Many and Delete still take such a pair, to find
 * and remove a rate of that kind.
 */
export function readOtherCurrency(
	context: IExecuteFunctions,
	itemIndex: number,
	from: string,
): string {
	const to = readTo(context, itemIndex);
	if (to === from) {
		throw new NodeOperationError(
			context.getNode(),
			`'From Currency' and 'To Currency' are both ${from}`,
			{ itemIndex, description: 'An exchange rate is between two currencies.' },
		);
	}
	return to;
}

/** There is no list of rates to pick from, so a rate is named by its ID. */
export function rateIdProperty(show: ShowFor): INodeProperties {
	return {
		displayName: 'Exchange Rate ID',
		name: 'exchangeRateId',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'e.g. 42',
		description: 'The ID of the rate, as Get Many returns it',
		displayOptions: { show },
	};
}

/** The path of one rate, from the Exchange Rate ID parameter. */
export function ratePath(context: IExecuteFunctions, itemIndex: number): string[] {
	const raw: unknown = context.getNodeParameter('exchangeRateId', itemIndex, '');
	const id = asEnteredId(context, raw, itemIndex, 'Exchange Rate ID');
	if (id === undefined) {
		throw new NodeOperationError(context.getNode(), "'Exchange Rate ID' is required", {
			itemIndex,
		});
	}
	return ['exchange-rates', id];
}

const PLAIN_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * A date that becomes part of a path or a key, as `YYYY-MM-DD`. Firefly III
 * moves a day that does not exist to one that does (2026-13-01 is stored as
 * 2027-01-01), so the date is checked here.
 */
export function asPlainDate(
	context: IExecuteFunctions,
	value: unknown,
	itemIndex: number,
	label: Label,
): string | undefined {
	const date = asDate(context, value, itemIndex, label);
	if (date === undefined) return undefined;
	const parts = PLAIN_DATE.exec(date);
	if (parts !== null) {
		const [year, month, day] = parts.slice(1).map(Number);
		const check = new Date(Date.UTC(year, month - 1, day));
		if (check.getUTCMonth() === month - 1 && check.getUTCDate() === day) return date;
	}
	throw new NodeOperationError(
		context.getNode(),
		`${quoted(label)} must be a date, but got ${describe(value)}`,
		{
			itemIndex,
			description: 'Use a date such as 2026-01-31, or an expression such as {{ $today }}.',
		},
	);
}
