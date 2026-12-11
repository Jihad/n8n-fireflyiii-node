import type {
	IDataObject,
	IExecuteFunctions,
	INodeProperties,
	INodePropertyOptions,
} from 'n8n-workflow';

import { outputProperties, traceIdOption } from '../../helpers/descriptions';
import { shapeOutput } from '../../helpers/output';
import {
	asTraceId,
	isPlainObject,
	readCollection,
	readOption,
	readRequiredString,
} from '../../helpers/params';
import { apiRequest } from '../../transport';
import { TYPE_FILTER_OPTIONS, valuesOf } from './types';

const show = { resource: ['account'], operation: ['search'] };

const SEARCH_IN_OPTIONS: INodePropertyOptions[] = [
	{ name: 'All', value: 'all' },
	{ name: 'IBAN', value: 'iban' },
	{ name: 'ID', value: 'id' },
	{ name: 'Name', value: 'name' },
	{
		name: 'Number',
		value: 'number',
		description: 'The account number, which must match the text in full',
	},
];

export const description: INodeProperties[] = [
	{
		displayName: 'Query',
		name: 'query',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. checking',
		description: 'The text to look for',
		displayOptions: { show },
	},
	{
		displayName: 'Search In',
		name: 'searchIn',
		type: 'options',
		options: SEARCH_IN_OPTIONS,
		default: 'all',
		description: 'The field of the account that must contain the text',
		displayOptions: { show },
	},
	{
		displayName: 'Type',
		// A name of its own: n8n keeps the value of a parameter when the operation
		// changes to one that has a parameter of the same name, and the type an
		// account is created with comes from another list.
		name: 'typeFilter',
		type: 'options',
		options: TYPE_FILTER_OPTIONS,
		default: 'all',
		description: 'Return only the accounts of this type',
		displayOptions: { show },
	},
	...outputProperties(show, 'name,type,current_balance'),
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
	const query = readRequiredString(this, 'query', itemIndex, 'Query');
	const field = readOption(
		this,
		'searchIn',
		itemIndex,
		'Search In',
		valuesOf(SEARCH_IN_OPTIONS),
		'all',
	);
	// Checked here because Firefly III does not reject an unknown type: it
	// searches other types instead, without saying so.
	const type = readOption(
		this,
		'typeFilter',
		itemIndex,
		'Type',
		valuesOf(TYPE_FILTER_OPTIONS),
		'all',
	);
	const options = readCollection(this, 'options', itemIndex);

	// One request, with neither `limit` nor `page`: this endpoint ignores both
	// and returns every hit. `field` is always sent, because without it the
	// server answers 422 with an empty body.
	const reply = await apiRequest(this, {
		method: 'GET',
		path: ['search', 'accounts'],
		query: { query, field, type },
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	const records = Array.isArray(reply.data) ? reply.data.filter(isPlainObject) : [];
	return shapeOutput(this, itemIndex, records);
}
