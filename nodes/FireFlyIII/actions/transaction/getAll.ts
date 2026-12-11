import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { listProperties, outputProperties, traceIdOption } from '../../helpers/descriptions';
import { readLocatorText, readRecordId, recordLocator } from '../../helpers/locators';
import {
	asBoolean,
	asDate,
	asOption,
	asTraceId,
	readCollection,
	readLimit,
	readOption,
	readRequiredString,
} from '../../helpers/params';
import { apiRequestAllItems } from '../../transport';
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
		// A budget limit covers a fixed period, and Firefly III ignores a date range here.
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

/** Each filter is an endpoint of its own. */
function listPath(context: IExecuteFunctions, itemIndex: number, filterBy: FilterBy): string[] {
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
			const limit = readRequiredString(context, 'budgetLimitId', itemIndex, 'Budget Limit ID');
			return ['budgets', id('budgetId', 'Budget'), 'limits', limit, 'transactions'];
		}
		case 'category':
			return ['categories', id('categoryId', 'Category'), 'transactions'];
		case 'recurrence':
			return ['recurrences', id('recurrenceId', 'Recurrence'), 'transactions'];
		case 'tag':
			return ['tags', readLocatorText(context, 'tag', itemIndex, 'Tag'), 'transactions'];
		case 'withoutBudget':
			return ['budgets', 'transactions-without-budget'];
	}
}

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const filterBy = readOption(this, 'filterBy', itemIndex, 'Filter By', FILTER_BY, 'none');
	const path = listPath(this, itemIndex, filterBy);
	const filters = readCollection(this, 'filters', itemIndex);
	const options = readCollection(this, 'options', itemIndex);

	const query: QueryParams = {};
	// Checked here: the list endpoint treats a type it does not know as no filter at all.
	query.type = asOption(this, filters.type, itemIndex, 'Type', typeValues);
	if (!WITHOUT_DATES.includes(filterBy)) {
		query.start = asDate(this, filters.startDate, itemIndex, 'Start Date');
		query.end = asDate(this, filters.endDate, itemIndex, 'End Date');
	}

	const records = await apiRequestAllItems(
		this,
		{
			method: 'GET',
			path,
			query,
			itemIndex,
			traceId: asTraceId(this, options.traceId, itemIndex),
		},
		readLimit(this, itemIndex),
	);
	const splitOut = asBoolean(this, options.splitOut, itemIndex, 'Split Out Splits') === true;
	return shapeTransactions(this, itemIndex, records, splitOut);
}
