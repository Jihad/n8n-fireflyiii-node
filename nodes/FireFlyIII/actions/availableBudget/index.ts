import type { INodeProperties } from 'n8n-workflow';

import type { ResourceHandlers } from '../router';
import * as get from './get';
import * as getAll from './getAll';

// Firefly III keeps the available budgets itself: it works one out for each
// period and currency that has a budget limit. So they can only be read.

export const description: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['availableBudget'] } },
		options: [
			{
				name: 'Get',
				value: 'get',
				description: 'Get what is available to every budget together in one period',
				action: 'Get an available budget',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get many available budgets: one for each period and currency',
				action: 'Get many available budgets',
			},
		],
		default: 'getAll',
	},
	...get.description,
	...getAll.description,
];

export const operations: ResourceHandlers = {
	get: get.execute,
	getAll: getAll.execute,
};
