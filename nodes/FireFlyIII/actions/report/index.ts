import type { INodeProperties } from 'n8n-workflow';

import type { ResourceHandlers } from '../router';
import * as exportData from './exportData';
import * as getChart from './getChart';
import * as getInsight from './getInsight';
import * as getSummary from './getSummary';

export const description: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['report'] } },
		options: [
			{
				name: 'Export Data',
				value: 'exportData',
				description: 'Export transactions, accounts or other records as a CSV file',
				action: 'Export data',
			},
			{
				name: 'Get Chart',
				value: 'getChart',
				description:
					'Get the numbers behind a chart of Firefly III: account balances, earned and spent, budgets or categories',
				action: 'Get the data of a chart',
			},
			{
				name: 'Get Insight',
				value: 'getInsight',
				description:
					'Get what was spent, earned or transferred between two dates, in total or per account, category and more',
				action: 'Get an insight',
			},
			{
				name: 'Get Summary',
				value: 'getSummary',
				description:
					'Get the figures of the dashboard between two dates: balance, spent, earned, bills, left to spend and net worth',
				action: 'Get a summary',
			},
		],
		default: 'getInsight',
	},
	...exportData.description,
	...getChart.description,
	...getInsight.description,
	...getSummary.description,
];

export const operations: ResourceHandlers = {
	exportData: exportData.execute,
	getChart: getChart.execute,
	getInsight: getInsight.execute,
	getSummary: getSummary.execute,
};
