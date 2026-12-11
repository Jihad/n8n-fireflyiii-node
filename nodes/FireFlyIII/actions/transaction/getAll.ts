import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { listProperties, outputProperties, traceIdOption } from '../../helpers/descriptions';
import { asRecordId, readLocatorText, readRecordId, recordLocator } from '../../helpers/locators';
import {
	asBoolean,
	asDate,
	asOption,
	asTraceId,
	isPlainObject,
	readCollection,
	readLimit,
	readOption,
} from '../../helpers/params';
import { apiRequest, apiRequestAllItems } from '../../transport';
import type { QueryParams } from '../../transport';
import { FIELDS_DESCRIPTION, shapeTransactions, splitOutOption } from './output';
import { TYPE_FILTER_OPTIONS } from './types';

const show = { resource: ['transaction'], operation: ['getAll'] };

const FILTER_BY = [
	'account',
	'bill',
	'budget',
	'budgetLimit',
	'category',
	'none',
	'recurrence',
	'tag',
	'withoutBudget',
] as const;
type FilterBy = (typeof FILTER_BY)[number];

/** The one filter whose endpoint ignores a date range. */
const WITHOUT_DATES: FilterBy[] = ['budgetLimit'];
const WITH_DATES = FILTER_BY.filter((filter) => !WITHOUT_DATES.includes(filter));

/**
 * Newer versions of Firefly III read these two lists more strictly than the
 * others: the type is `types`, a date range needs both ends, and the end must
 * lie after the start. Seen on 6.7.17; 6.4.0 reads them like the others.
 */
const STRICT_RANGE: FilterBy[] = ['account', 'bill'];
/** The dates Firefly III accepts lie between these two. */
const EARLIEST = '1970-01-03';
const LATEST = '2038-01-16';
const typeValues = TYPE_FILTER_OPTIONS.map((option) => String(option.value));

const typeFilter: INodeProperties = {
	displayName: 'Type',
	name: 'type',
	type: 'options',
	options: TYPE_FILTER_OPTIONS,
	default: 'all',
	description:
		'The type of transaction to return. Without this filter Firefly III returns withdrawals, deposits and transfers.',
};

export const description: INodeProperties[] = [
	{
		displayName: 'Filter By',
		name: 'filterBy',
		type: 'options',
		noDataExpression: true,
		default: 'none',
		description:
			'Return the transactions of one record. To combine conditions, use the Search operation.',
		displayOptions: { show },
		options: [
			{ name: 'Account', value: 'account' },
			{ name: 'Bill', value: 'bill' },
			{ name: 'Budget', value: 'budget' },
			{
				name: 'Budget Limit',
				value: 'budgetLimit',
				description: 'The transactions that count against one limit of a budget',
			},
			{ name: 'Category', value: 'category' },
			{ name: 'None', value: 'none', description: 'All transactions' },
			{
				name: 'Recurrence',
				value: 'recurrence',
				description: 'The transactions a recurring transaction created',
			},
			{ name: 'Tag', value: 'tag' },
			{
				name: 'Without Budget',
				value: 'withoutBudget',
				description: 'The transactions that have no budget',
			},
		],
	},
	recordLocator({
		displayName: 'Account',
		name: 'accountId',
		searchListMethod: 'searchAccounts',
		displayOptions: { show: { ...show, filterBy: ['account'] } },
	}),
	recordLocator({
		displayName: 'Bill',
		name: 'billId',
		searchListMethod: 'searchBills',
		displayOptions: { show: { ...show, filterBy: ['bill'] } },
	}),
	recordLocator({
		displayName: 'Budget',
		name: 'budgetId',
		searchListMethod: 'searchBudgets',
		displayOptions: { show: { ...show, filterBy: ['budget', 'budgetLimit'] } },
	}),
	{
		displayName: 'Budget Limit ID',
		name: 'budgetLimitId',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'e.g. 42',
		description: 'The ID of a limit of the budget above',
		displayOptions: { show: { ...show, filterBy: ['budgetLimit'] } },
	},
	recordLocator({
		displayName: 'Category',
		name: 'categoryId',
		searchListMethod: 'searchCategories',
		displayOptions: { show: { ...show, filterBy: ['category'] } },
	}),
	recordLocator({
		displayName: 'Recurrence',
		name: 'recurrenceId',
		searchListMethod: 'searchRecurrences',
		displayOptions: { show: { ...show, filterBy: ['recurrence'] } },
	}),
	recordLocator({
		displayName: 'Tag',
		name: 'tag',
		searchListMethod: 'searchTags',
		enterBy: 'nameOrId',
		displayOptions: { show: { ...show, filterBy: ['tag'] } },
	}),
	...listProperties(show),
	...outputProperties(show, 'amount,description,date', FIELDS_DESCRIPTION),
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add filter',
		default: {},
		displayOptions: { show: { ...show, filterBy: WITH_DATES } },
		options: [
			{
				displayName: 'End Date',
				name: 'endDate',
				type: 'dateTime',
				default: '',
				description: 'Return transactions up to and including this day',
			},
			{
				displayName: 'Start Date',
				name: 'startDate',
				type: 'dateTime',
				default: '',
				description: 'Return transactions from this day on',
			},
			typeFilter,
		],
	},
	{
		// A budget limit covers a fixed period, and Firefly III ignores a date range
		// here. Filter By takes no expression, so n8n always knows which of the two
		// collections of this name is meant.
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add filter',
		default: {},
		displayOptions: { show: { ...show, filterBy: WITHOUT_DATES } },
		options: [typeFilter],
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: { show },
		options: [splitOutOption, traceIdOption],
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

/**
 * The path segment for a tag. A name goes into the path as it is, except one
 * with a slash: Firefly III answers 404 to it even when the slash is encoded,
 * so that tag is looked up and addressed by its ID.
 */
async function tagSegment(
	context: IExecuteFunctions,
	itemIndex: number,
	traceId: string | undefined,
): Promise<string> {
	const tag = readLocatorText(context, 'tag', itemIndex, 'Tag');
	if (!tag.includes('/')) return tag;

	const rows = await apiRequest<IDataObject[]>(context, {
		method: 'GET',
		path: ['autocomplete', 'tags'],
		query: { query: tag, limit: 50 },
		itemIndex,
		traceId,
	});
	const match = (Array.isArray(rows) ? rows : []).find(
		(row) => isPlainObject(row) && (row.name === tag || row.tag === tag),
	);
	const id = match === undefined ? undefined : asRecordId(context, match.id, itemIndex, 'Tag');
	if (id === undefined) throw fail(context, itemIndex, `There is no tag named "${tag}"`);
	return id;
}

/** Each filter is an endpoint of its own. */
async function listPath(
	context: IExecuteFunctions,
	itemIndex: number,
	filterBy: FilterBy,
	traceId: string | undefined,
): Promise<string[]> {
	const id = (name: string, label: string) => readRecordId(context, name, itemIndex, label);
	switch (filterBy) {
		case 'none':
			return ['transactions'];
		case 'account':
			return ['accounts', id('accountId', 'Account'), 'transactions'];
		case 'bill':
			return ['bills', id('billId', 'Bill'), 'transactions'];
		case 'budget':
			return ['budgets', id('budgetId', 'Budget'), 'transactions'];
		case 'budgetLimit': {
			const raw: unknown = context.getNodeParameter('budgetLimitId', itemIndex, '');
			const limit = asRecordId(context, raw, itemIndex, 'Budget Limit');
			if (limit === undefined) throw fail(context, itemIndex, 'Budget Limit ID is required');
			return ['budgets', id('budgetId', 'Budget'), 'limits', limit, 'transactions'];
		}
		case 'category':
			return ['categories', id('categoryId', 'Category'), 'transactions'];
		case 'recurrence':
			return ['recurrences', id('recurrenceId', 'Recurrence'), 'transactions'];
		case 'tag':
			return ['tags', await tagSegment(context, itemIndex, traceId), 'transactions'];
		case 'withoutBudget':
			return ['budgets', 'transactions-without-budget'];
	}
}

/**
 * False when the splits of a transaction name the recurrence that created them
 * and none names this one. A record that does not say is kept.
 */
function isFromRecurrence(record: IDataObject, recurrenceId: string): boolean {
	const attributes = isPlainObject(record.attributes) ? record.attributes : record;
	const splits: unknown[] = Array.isArray(attributes.transactions) ? attributes.transactions : [];
	const named = splits.filter(isPlainObject).filter((split) => 'recurrence_id' in split);
	return named.length === 0 || named.some((split) => String(split.recurrence_id) === recurrenceId);
}

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const filterBy = readOption(this, 'filterBy', itemIndex, 'Filter By', FILTER_BY, 'none');
	const withDates = !WITHOUT_DATES.includes(filterBy);
	const filters = readCollection(this, 'filters', itemIndex);
	const options = readCollection(this, 'options', itemIndex);
	const traceId = asTraceId(this, options.traceId, itemIndex);
	const path = await listPath(this, itemIndex, filterBy, traceId);

	const query: QueryParams = {};
	// Checked here: the list endpoint treats a type it does not know as no filter at all.
	query.type = asOption(this, filters.type, itemIndex, 'Type', typeValues);
	if (withDates) {
		query.start = asDate(this, filters.startDate, itemIndex, 'Start Date');
		query.end = asDate(this, filters.endDate, itemIndex, 'End Date');
	}
	if (STRICT_RANGE.includes(filterBy)) {
		// Without `types` a newer server returns every type, opening balances included.
		query.types = query.type ?? 'default';
		if (query.start !== undefined || query.end !== undefined) {
			query.start ??= EARLIEST;
			query.end ??= LATEST;
			if (query.start === query.end) query.end = `${String(query.end)} 23:59:59`;
		}
	}

	const records = await apiRequestAllItems(
		this,
		{ method: 'GET', path, query, itemIndex, traceId },
		readLimit(this, itemIndex),
	);
	const splitOut = asBoolean(this, options.splitOut, itemIndex, 'Split Out Splits') === true;
	// Firefly III 6.4 returns every transaction for a recurrence that has created
	// none, so the result is checked against the recurrence it was asked for.
	const wanted =
		filterBy === 'recurrence'
			? records.filter((record) => isFromRecurrence(record, path[1]))
			: records;
	return shapeTransactions(this, itemIndex, wanted, splitOut);
}
