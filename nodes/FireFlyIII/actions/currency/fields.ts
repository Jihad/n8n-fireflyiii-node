import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import type { ShowFor } from '../../helpers/descriptions';
import type { Field } from '../../helpers/fields';
import { recordLocator } from '../../helpers/locators';

/**
 * The fields of a currency, each declared once: the parameter the user sees
 * and the key Firefly III takes. Create and update are built from them.
 *
 * What an empty value does was seen on 6.4.0 and 6.7.17: no field of a
 * currency can be cleared. Name, symbol and code answer 422 to null and to "",
 * and so do the decimal places, the switches to null.
 */

export const codeField: Field = {
	property: {
		displayName: 'Code',
		name: 'code',
		type: 'string',
		default: '',
		placeholder: 'e.g. EUR',
		description:
			'From 3 to 32 characters, kept as typed. Codes are case-sensitive: eur and EUR are two currencies.',
	},
	kind: 'text',
	api: 'code',
	clear: false,
};

export const nameField: Field = {
	property: {
		displayName: 'Name',
		name: 'name',
		type: 'string',
		default: '',
		placeholder: 'e.g. Euro',
		description: 'No other currency may have the same name',
	},
	kind: 'text',
	api: 'name',
	clear: false,
};

export const symbolField: Field = {
	property: {
		displayName: 'Symbol',
		name: 'symbol',
		type: 'string',
		default: '',
		placeholder: 'e.g. €',
		description: 'No other currency may have the same symbol',
	},
	kind: 'text',
	api: 'symbol',
	clear: false,
};

export const decimalPlacesField: Field = {
	property: {
		displayName: 'Decimal Places',
		name: 'decimalPlaces',
		type: 'number',
		typeOptions: { minValue: 0, maxValue: 12, numberPrecision: 0 },
		default: 2,
		description:
			'How many decimals Firefly III shows for amounts in this currency, from 0 to 12. A new currency without it gets 0.',
	},
	kind: 'integer',
	api: 'decimal_places',
};

export const enabledField: Field = {
	property: {
		displayName: 'Enabled',
		name: 'enabled',
		type: 'boolean',
		default: true,
		description:
			'Whether the currency can be used. Firefly III refuses to disable the primary currency, a currency in use and the only enabled one.',
	},
	kind: 'boolean',
	api: 'enabled',
};

/**
 * Firefly III reads `default`, on create and on update, although the
 * specification calls the field `primary`: `primary` is ignored without a word
 * on 6.4.0 and 6.7.17. Only `true` does anything: the currency that was the
 * primary one stops being it. `false` changes nothing.
 */
export const primaryField: Field = {
	property: {
		displayName: 'Primary',
		name: 'primary',
		type: 'boolean',
		default: true,
		description:
			'Whether to make this the primary currency, in place of the one that is primary now. There is always one: to change it, make another currency the primary one.',
	},
	kind: 'boolean',
	api: 'default',
};

/** Create: what goes in Additional Fields. */
export const ADDITIONAL_FIELDS: Field[] = [decimalPlacesField, enabledField, primaryField];

/** Update: every field the endpoint acts on. */
export const UPDATE_FIELDS: Field[] = [
	codeField,
	decimalPlacesField,
	enabledField,
	nameField,
	primaryField,
	symbolField,
];

/** The currency an operation acts on, picked from a list or entered by its code. */
export function currencyPicker(show: ShowFor, description?: string): INodeProperties {
	return recordLocator({
		displayName: 'Currency',
		name: 'currencyCode',
		searchListMethod: 'searchCurrencies',
		enterBy: 'code',
		description:
			description ?? 'The currency, by its code. Codes are case-sensitive: eur does not find EUR.',
		displayOptions: { show },
	});
}

/**
 * Refuses what Firefly III would quietly turn into something else: a disabled
 * primary currency is enabled again, and Primary turned off changes nothing.
 */
export function checkPrimary(
	context: IExecuteFunctions,
	body: IDataObject,
	itemIndex: number,
	onUpdate: boolean,
): void {
	if (body.default === true && body.enabled === false) {
		throw new NodeOperationError(
			context.getNode(),
			'A currency cannot be the primary one and disabled',
			{
				itemIndex,
				description:
					"Firefly III would enable it without saying so. Turn 'Enabled' on, or leave 'Primary' out.",
			},
		);
	}
	if (onUpdate && body.default === false) {
		throw new NodeOperationError(context.getNode(), "'Primary' can only be turned on", {
			itemIndex,
			description:
				'Firefly III always has a primary currency, and ignores a request to make a currency stop being it. Make another currency the primary one instead.',
		});
	}
	// On create, Primary turned off is what happens anyway.
	if (body.default === false) delete body.default;
}
