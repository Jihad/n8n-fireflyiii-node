import type { INodeProperties } from 'n8n-workflow';

import type { ResourceHandlers } from '../router';
import * as exportData from './exportData';
import * as getInsight from './getInsight';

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
				name: 'Get Insight',
				value: 'getInsight',
				description:
					'Get what was spent, earned or transferred between two dates, in total or per account, category and more',
				action: 'Get an insight',
			},
		],
		default: 'getInsight',
	},
	...exportData.description,
	...getInsight.description,
];

export const operations: ResourceHandlers = {
	exportData: exportData.execute,
	getInsight: getInsight.execute,
};
