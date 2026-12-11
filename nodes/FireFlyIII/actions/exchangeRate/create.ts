import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { fieldsToBody, readFieldValues, requireFields } from '../../helpers/fields';
import type { Field } from '../../helpers/fields';
import { simplifyRecord } from '../../helpers/output';
import { asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { apiRequest } from '../../transport';
import {
	asPlainDate,
	currencyPicker,
	dateField,
	rateField,
	readFrom,
	readOtherCurrency,
} from './fields';

const show = { resource: ['exchangeRate'], operation: ['create'] };

/** A field as a required parameter of its own. */
const ownParameter = (field: Field): Field => ({
	...field,
	property: { ...field.property, required: true, displayOptions: { show } },
});

const rate = ownParameter(rateField);
const date = ownParameter(dateField);

export const description: INodeProperties[] = [
	currencyPicker(show, 'from'),
	currencyPicker(show, 'to'),
	rate.property,
	date.property,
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

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const from = readFrom(this, itemIndex);
	const to = readOtherCurrency(this, itemIndex, from);
	const body = fieldsToBody(this, readFieldValues(this, [rate], itemIndex), [rate], itemIndex, {
		clearEmpty: false,
	});
	// The editor marks it as required, but an expression or an AI agent can
	// still leave it empty, and Firefly III would answer 422.
	requireFields(this, body, [rate], itemIndex);
	const day = asPlainDate(this, this.getNodeParameter('date', itemIndex, ''), itemIndex, 'Date');
	requireFields(this, { date: day }, [date], itemIndex);

	const options = readCollection(this, 'options', itemIndex);
	const reply = await apiRequest(this, {
		method: 'POST',
		path: ['exchange-rates'],
		body: { from, to, rate: body.rate, date: day },
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	return [isPlainObject(reply.data) ? simplifyRecord(reply.data) : reply];
}
