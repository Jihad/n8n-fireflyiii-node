import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import {
	asIdList,
	asOption,
	asTraceId,
	isPlainObject,
	readCollection,
	readOption,
} from '../../helpers/params';
import { apiRequest } from '../../transport';
import type { QueryParams } from '../../transport';
import { endOfDay, readDays } from './days';

const show = { resource: ['report'], operation: ['getChart'] };

interface Chart {
	name: string;
	value: string;
	description: string;
	/** The address after `/chart`. */
	path: [string, string];
	/** Whether the chart can be narrowed to accounts and grouped by a period. */
	byAccount: boolean;
}

/** The four charts Firefly III has on 6.4.0 and on 6.7.17, in the order of their names. */
const CHARTS: Chart[] = [
	{
		name: 'Account Balances',
		value: 'accountBalances',
		description: 'The balance of each account over time, one set of numbers per account',
		path: ['account', 'overview'],
		byAccount: true,
	},
	{
		name: 'Budgets',
		value: 'budgets',
		description:
			'What was budgeted, spent, left and overspent, one set of numbers per budget limit in the range',
		path: ['budget', 'overview'],
		byAccount: false,
	},
	{
		name: 'Categories',
		value: 'categories',
		description: 'What was spent and earned, one set of numbers per category and currency',
		path: ['category', 'overview'],
		byAccount: false,
	},
	{
		name: 'Earned and Spent',
		value: 'earnedAndSpent',
		description: 'What was earned and what was spent per period, two sets of numbers per currency',
		path: ['balance', 'balance'],
		byAccount: true,
	},
];
const CHART_VALUES = CHARTS.map((chart) => chart.value);

const PERIODS = ['1D', '1W', '1M', '3M', '6M', '1Y'];
const PRESELECTED = ['all', 'assets', 'liabilities'];

const byAccountOptions: INodeProperties[] = [
	{
		displayName: 'Account IDs',
		name: 'accountIds',
		type: 'string',
		default: '',
		placeholder: 'e.g. 1, 5, 12',
		description:
			"Cover only these accounts: their IDs, separated by commas. Firefly III refuses an ID it does not know. Not together with 'Accounts to Include'.",
	},
	{
		displayName: 'Accounts to Include',
		name: 'preselectedAccounts',
		type: 'options',
		default: 'all',
		description:
			"Cover a kind of account. Without this and without 'Account IDs', Firefly III takes the accounts of its front page.",
		options: [
			{
				name: 'Asset Accounts',
				value: 'assets',
				description: 'Every asset account',
			},
			{
				name: 'Asset Accounts and Liabilities',
				value: 'all',
				description: 'Every asset account and every liability',
			},
			{
				name: 'Liabilities',
				value: 'liabilities',
				description: 'Every liability',
			},
		],
	},
	{
		displayName: 'Period',
		name: 'chartPeriod',
		type: 'options',
		default: '1M',
		description:
			'The step between two numbers of a set. Without it Firefly III takes a month. Firefly III 6.4.0 gives the account balances by day, whatever is chosen.',
		options: [
			{ name: 'Day', value: '1D', description: 'A number per day' },
			{ name: 'Half Year', value: '6M', description: 'A number per six months' },
			{ name: 'Month', value: '1M', description: 'A number per month' },
			{ name: 'Quarter', value: '3M', description: 'A number per three months' },
			{ name: 'Week', value: '1W', description: 'A number per week' },
			{ name: 'Year', value: '1Y', description: 'A number per year' },
		],
	},
];

export const description: INodeProperties[] = [
	{
		displayName: 'Chart',
		name: 'chart',
		type: 'options',
		noDataExpression: true,
		default: 'accountBalances',
		displayOptions: { show },
		options: CHARTS.map(({ name, value, description: text }) => ({
			name,
			value,
			description: text,
		})),
	},
	{
		displayName: 'Start Date',
		name: 'startDate',
		type: 'dateTime',
		default: '',
		required: true,
		description: 'The first day the chart covers',
		displayOptions: { show },
	},
	{
		displayName: 'End Date',
		name: 'endDate',
		type: 'dateTime',
		default: '',
		required: true,
		description: 'The last day the chart covers',
		displayOptions: { show },
	},
	// Two collections of the same name: only two of the charts take accounts and a period.
	...[true, false].map(
		(byAccount): INodeProperties => ({
			displayName: 'Options',
			name: 'options',
			type: 'collection',
			placeholder: 'Add option',
			default: {},
			displayOptions: {
				show: {
					...show,
					chart: CHARTS.filter((chart) => chart.byAccount === byAccount).map(
						(chart) => chart.value,
					),
				},
			},
			options: byAccount ? [...byAccountOptions, traceIdOption] : [traceIdOption],
		}),
	),
];

/**
 * The numbers behind one of Firefly III's charts, for a range of days. The
 * server answers with a list of sets. Each has a label, a currency and its
 * `entries`: a number per day or period, or named sums such as `spent`. One
 * item per set, as it comes: these are not records, and there is no Output to
 * choose.
 *
 * Seen on 6.4.0 and 6.7.17:
 *
 * - Both ends of the range are needed. The budget and the category chart of
 *   6.7.17 refuse the same day at both ends and take the last second of that
 *   day as the end, as 6.4.0 does. The other two take the same day twice, and
 *   6.4.0 answers HTTP 500 to them when the end has a time.
 * - `period`, `preselected` and `accounts[]` are read by the account and the
 *   balance chart only; the other two ignore them. `preselected` takes `all`,
 *   `assets` and `liabilities`, and not `empty`, which the specification
 *   lists. Sent together with `accounts[]`, `preselected` wins without a
 *   word, so the node refuses the two together.
 */
export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const value = readOption(this, 'chart', itemIndex, 'Chart', CHART_VALUES, 'accountBalances');
	const chart = CHARTS.find((candidate) => candidate.value === value) ?? CHARTS[0];
	const { start, end } = readDays(
		this,
		itemIndex,
		"A chart covers the days between a 'Start Date' and an 'End Date'.",
	);
	const options = readCollection(this, 'options', itemIndex);

	const query: QueryParams = {
		start,
		end: start === end && !chart.byAccount ? endOfDay(end) : end,
	};
	if (chart.byAccount) {
		const accounts = asIdList(this, options.accountIds, itemIndex, 'Account IDs');
		const preselected = asOption(
			this,
			options.preselectedAccounts,
			itemIndex,
			'Accounts to Include',
			PRESELECTED,
		);
		if (accounts.length > 0 && preselected !== undefined) {
			throw new NodeOperationError(
				this.getNode(),
				"'Account IDs' and 'Accounts to Include' cannot be used together",
				{
					itemIndex,
					description:
						"Firefly III would cover the accounts of 'Accounts to Include' and ignore the IDs. Remove one of the two options.",
				},
			);
		}
		query.accounts = accounts;
		if (preselected !== undefined) query.preselected = preselected;
		const period = asOption(this, options.chartPeriod, itemIndex, 'Period', PERIODS);
		if (period !== undefined) query.period = period;
	}

	const sets = await apiRequest<IDataObject[]>(this, {
		method: 'GET',
		path: ['chart', ...chart.path],
		query,
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	return Array.isArray(sets) ? sets.filter(isPlainObject) : [];
}
