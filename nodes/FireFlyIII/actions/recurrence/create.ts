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
import { asTraceId, isPlainObject, readCollection, readOption } from '../../helpers/params';
import { apiRequest } from '../../transport';
import { checkEnds } from './ends';
import { OWN_FIELDS, RECURRENCE_TYPE_OPTIONS, firstDateField, titleField } from './fields';
import { readRepetitions, repetitionsProperty } from './repetitions';
import { newTransactionsProperty, readNewTransactions } from './transactions';

const show = { resource: ['recurrence'], operation: ['create'] };
const TYPES = ['deposit', 'transfer', 'withdrawal'] as const;

const required: Field[] = [titleField, firstDateField].map((field) => ({
	...field,
	property: { ...field.property, required: true, displayOptions: { show } },
}));

export const description: INodeProperties[] = [
	{
		displayName: 'Type',
		// A name of its own: the Type of a transaction offers other values.
		name: 'recurrenceType',
		type: 'options',
		required: true,
		default: 'withdrawal',
		description:
			'What kind of transaction the recurrence creates. It decides which accounts can be the source and the destination, and cannot be changed later.',
		options: RECURRENCE_TYPE_OPTIONS,
		displayOptions: { show },
	},
	...required.map((field) => field.property),
	repetitionsProperty(
		'repetitions',
		'When the recurrence creates its transactions. It needs at least one repetition.',
		{ show },
	),
	newTransactionsProperty({ show }),
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add field',
		default: {},
		description:
			"Without 'Repeat Until' or 'Number of Repetitions', the recurrence repeats without end",
		displayOptions: { show },
		options: fieldProperties(OWN_FIELDS),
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

function fail(context: IExecuteFunctions, itemIndex: number, message: string) {
	return new NodeOperationError(context.getNode(), message, { itemIndex });
}

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const type = readOption(this, 'recurrenceType', itemIndex, 'Type', TYPES, 'withdrawal');
	const own = fieldsToBody(this, readFieldValues(this, required, itemIndex), required, itemIndex, {
		clearEmpty: false,
	});
	requireFields(this, own, required, itemIndex);
	const body: IDataObject = {
		type,
		...own,
		...fieldsToBody(
			this,
			readCollection(this, 'additionalFields', itemIndex),
			OWN_FIELDS,
			itemIndex,
			{ clearEmpty: false },
		),
	};
	checkEnds(this, body, itemIndex);
	// Firefly III wants one of the two keys, and refuses `repeat_until: null`
	// next to a number of repetitions. Null for an open end is taken by both versions.
	if (!('nr_of_repetitions' in body)) body.repeat_until ??= null;

	body.repetitions = readRepetitions(this, 'repetitions', itemIndex);
	if ((body.repetitions as IDataObject[]).length === 0) {
		throw fail(this, itemIndex, 'Add at least one repetition');
	}
	body.transactions = readNewTransactions(this, itemIndex);
	if ((body.transactions as IDataObject[]).length === 0) {
		throw fail(this, itemIndex, 'Add at least one transaction');
	}

	const options = readCollection(this, 'options', itemIndex);
	const reply = await apiRequest(this, {
		method: 'POST',
		path: ['recurrences'],
		body,
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	return [isPlainObject(reply.data) ? simplifyRecord(reply.data) : reply];
}
