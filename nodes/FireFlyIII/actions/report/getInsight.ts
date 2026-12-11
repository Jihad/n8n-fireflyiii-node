import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import {
	asDate,
	asIdList,
	asTraceId,
	isPlainObject,
	readCollection,
	readOption,
} from '../../helpers/params';
import { apiRequest } from '../../transport';
import type { QueryParams } from '../../transport';

const show = { resource: ['report'], operation: ['getInsight'] };

const PLAIN_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A list of IDs, besides the accounts, that some groups can be narrowed to. */
interface IdFilter {
	displayName: string;
	/** Name of the parameter in Filters. */
	name: string;
	/** Name in the query, sent as `name[]=1&name[]=2`. */
	query: string;
	/** What the IDs are of, in the plural. */
	records: string;
}

const BILLS: IdFilter = {
	displayName: 'Bill IDs',
	name: 'billIds',
	query: 'bills',
	records: 'bills',
};
const BUDGETS: IdFilter = {
	displayName: 'Budget IDs',
	name: 'budgetIds',
	query: 'budgets',
	records: 'budgets',
};
const CATEGORIES: IdFilter = {
	displayName: 'Category IDs',
	name: 'categoryIds',
	query: 'categories',
	records: 'categories',
};
const TAGS: IdFilter = {
	displayName: 'Tag IDs',
	name: 'tagIds',
	query: 'tags',
	records: 'tags',
};

interface Group {
	name: string;
	value: string;
	/** The last part of the address. */
	segment: string;
	/** What the group returns, given what the insight is into: "expenses", "income" or "transfers". */
	describe: (noun: string) => string;
	narrowBy?: IdFilter;
}

function capitalised(text: string): string {
	return text.charAt(0).toUpperCase() + text.slice(1);
}

const per = (what: string) => (noun: string) => `${capitalised(noun)} per ${what}`;
const without = (what: string) => (noun: string) => `The sum of the ${noun} without ${what}`;

const ASSET: Group = {
	name: 'Asset Account',
	value: 'asset',
	segment: 'asset',
	describe: per('asset account or liability'),
};
const BILL: Group = {
	name: 'Bill',
	value: 'bill',
	segment: 'bill',
	describe: per('bill'),
	narrowBy: BILLS,
};
const BUDGET: Group = {
	name: 'Budget',
	value: 'budget',
	segment: 'budget',
	describe: per('budget'),
	narrowBy: BUDGETS,
};
const CATEGORY: Group = {
	name: 'Category',
	value: 'category',
	segment: 'category',
	describe: per('category'),
	narrowBy: CATEGORIES,
};
const EXPENSE: Group = {
	name: 'Expense Account',
	value: 'expense',
	segment: 'expense',
	describe: per('expense account'),
};
const REVENUE: Group = {
	name: 'Revenue Account',
	value: 'revenue',
	segment: 'revenue',
	describe: per('revenue account'),
};
const TAG: Group = {
	name: 'Tag',
	value: 'tag',
	segment: 'tag',
	describe: per('tag'),
	narrowBy: TAGS,
};
const TOTAL: Group = {
	name: 'Total',
	value: 'total',
	segment: 'total',
	describe: (noun) => `The sum of all ${noun}`,
};
const NO_BILL: Group = {
	name: 'Total Without Bill',
	value: 'noBill',
	segment: 'no-bill',
	describe: without('a bill'),
};
const NO_BUDGET: Group = {
	name: 'Total Without Budget',
	value: 'noBudget',
	segment: 'no-budget',
	describe: without('a budget'),
};
const NO_CATEGORY: Group = {
	name: 'Total Without Category',
	value: 'noCategory',
	segment: 'no-category',
	describe: without('a category'),
};
const NO_TAG: Group = {
	name: 'Total Without Tag',
	value: 'noTag',
	segment: 'no-tag',
	describe: without('a tag'),
};

interface Scope {
	name: string;
	/** The value of Insight Into, and the part of the address after `/insight/`. */
	value: 'expense' | 'income' | 'transfer';
	noun: string;
	description: string;
	/** The groups Firefly III has for this scope, in the order of their names. */
	groups: Group[];
}

/**
 * The 24 insights Firefly III has. Version 1 offered every group for every
 * scope: the other 12 answer 404. Checked on 6.4.0 and 6.7.17.
 */
const SCOPES: Scope[] = [
	{
		name: 'Expenses',
		value: 'expense',
		noun: 'expenses',
		description: 'What was spent: the withdrawals',
		groups: [
			ASSET,
			BILL,
			BUDGET,
			CATEGORY,
			EXPENSE,
			TAG,
			TOTAL,
			NO_BILL,
			NO_BUDGET,
			NO_CATEGORY,
			NO_TAG,
		],
	},
	{
		name: 'Income',
		value: 'income',
		noun: 'income',
		description: 'What was earned: the deposits',
		groups: [ASSET, CATEGORY, REVENUE, TAG, TOTAL, NO_CATEGORY, NO_TAG],
	},
	{
		name: 'Transfers',
		value: 'transfer',
		noun: 'transfers',
		description: 'What moved between your own accounts',
		groups: [ASSET, CATEGORY, TAG, TOTAL, NO_CATEGORY, NO_TAG],
	},
];

const SCOPE_VALUES = SCOPES.map((scope) => scope.value);

/**
 * The groups of each scope are a parameter of their own. With one parameter
 * for all three, n8n would keep a value such as Bill when the scope changes to
 * one that has no such group.
 */
const groupParameter = (scope: Scope) => `${scope.value}GroupBy`;

function groupProperty(scope: Scope): INodeProperties {
	return {
		displayName: 'Group By',
		name: groupParameter(scope),
		type: 'options',
		// Decides which Filters are shown, so it takes no expression.
		noDataExpression: true,
		default: 'category',
		description: 'How the amounts are summed up. Each sum comes once per currency.',
		displayOptions: { show: { ...show, insightScope: [scope.value] } },
		options: scope.groups.map((group) => ({
			name: group.name,
			value: group.value,
			description: group.describe(scope.noun),
		})),
	};
}

const IGNORED = 'Firefly III ignores an ID it does not know';

const accountsFilter: INodeProperties = {
	displayName: 'Account IDs',
	name: 'accountIds',
	type: 'string',
	default: '',
	placeholder: 'e.g. 1,4',
	description: `Count only the transactions of these accounts: IDs of asset accounts or liabilities, separated by commas. When the amounts are grouped by expense account or revenue account, IDs of those accounts are taken as well. ${IGNORED}, and counts every account when it knows none of them.`,
};

function idFilterProperty(filter: IdFilter): INodeProperties {
	return {
		displayName: filter.displayName,
		name: filter.name,
		type: 'string',
		default: '',
		placeholder: 'e.g. 1,4',
		description: `Return only these ${filter.records}: their IDs, separated by commas. A name is not accepted. ${IGNORED}, and returns all ${filter.records} when it knows none of them.`,
	};
}

/**
 * One Filters collection per scope and per list of IDs its groups take, so
 * that a filter the endpoint ignores is never shown. Insight Into and Group By
 * take no expression, so n8n always knows which collection is meant.
 */
function filterProperties(scope: Scope): INodeProperties[] {
	const kinds = [...new Set(scope.groups.map((group) => group.narrowBy))];
	return kinds.map((kind) => ({
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add filter',
		default: {},
		displayOptions: {
			show: {
				...show,
				insightScope: [scope.value],
				[groupParameter(scope)]: scope.groups
					.filter((group) => group.narrowBy === kind)
					.map((group) => group.value),
			},
		},
		// In alphabetical order: Account comes before Bill, Budget, Category and Tag.
		options: kind === undefined ? [accountsFilter] : [accountsFilter, idFilterProperty(kind)],
	}));
}

export const description: INodeProperties[] = [
	{
		displayName: 'Insight Into',
		name: 'insightScope',
		type: 'options',
		noDataExpression: true,
		default: 'expense',
		displayOptions: { show },
		options: SCOPES.map(({ name, value, description: text }) => ({
			name,
			value,
			description: text,
		})),
	},
	...SCOPES.map(groupProperty),
	{
		displayName: 'Start Date',
		name: 'startDate',
		type: 'dateTime',
		default: '',
		required: true,
		description: 'Count the transactions from this day on',
		displayOptions: { show },
	},
	{
		displayName: 'End Date',
		name: 'endDate',
		type: 'dateTime',
		default: '',
		required: true,
		description: 'Count the transactions up to and including this day',
		displayOptions: { show },
	},
	...SCOPES.flatMap(filterProperties),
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

function fail(context: IExecuteFunctions, itemIndex: number, message: string, text?: string) {
	return new NodeOperationError(context.getNode(), message, { itemIndex, description: text });
}

/** One end of the range. Firefly III answers 422 without either of them. */
function readDay(
	context: IExecuteFunctions,
	name: string,
	itemIndex: number,
	label: string,
): string {
	const value: unknown = context.getNodeParameter(name, itemIndex, '');
	const day = asDate(context, value, itemIndex, label);
	if (day === undefined) {
		throw fail(
			context,
			itemIndex,
			`${label} is required`,
			'An insight covers the days between a Start Date and an End Date.',
		);
	}
	return day;
}

/**
 * The sums Firefly III works out for a range of days. They are rows of a
 * table, not records: there is no Output to choose, and every row is returned
 * as it is. Nothing was spent, earned or moved: no rows.
 */
export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const scopeValue = readOption(
		this,
		'insightScope',
		itemIndex,
		'Insight Into',
		SCOPE_VALUES,
		'expense',
	);
	const scope = SCOPES.find((candidate) => candidate.value === scopeValue) ?? SCOPES[0];
	const groupValue = readOption(
		this,
		groupParameter(scope),
		itemIndex,
		'Group By',
		scope.groups.map((candidate) => candidate.value),
		'category',
	);
	const group = scope.groups.find((candidate) => candidate.value === groupValue) ?? CATEGORY;

	const start = readDay(this, 'startDate', itemIndex, 'Start Date');
	const end = readDay(this, 'endDate', itemIndex, 'End Date');
	// The server's own answer to this is "validation.after_or_equal".
	if (PLAIN_DATE.test(start) && PLAIN_DATE.test(end) && start > end) {
		throw fail(this, itemIndex, `Start Date ${start} is after End Date ${end}`);
	}

	const filters = readCollection(this, 'filters', itemIndex);
	const query: QueryParams = {
		start,
		end,
		accounts: asIdList(this, filters.accountIds, itemIndex, 'Account IDs'),
	};
	// Only the list this group takes. Another one could be left over from a
	// group chosen before, and the server ignores it.
	const { narrowBy } = group;
	if (narrowBy !== undefined) {
		query[narrowBy.query] = asIdList(this, filters[narrowBy.name], itemIndex, narrowBy.displayName);
	}

	const options = readCollection(this, 'options', itemIndex);
	const rows = await apiRequest<IDataObject[]>(this, {
		method: 'GET',
		path: ['insight', scope.value, group.segment],
		query,
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	return Array.isArray(rows) ? rows.filter(isPlainObject) : [];
}
