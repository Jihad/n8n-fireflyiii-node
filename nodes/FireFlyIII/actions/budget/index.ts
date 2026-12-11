import type { INodeProperties } from 'n8n-workflow';

import type { ResourceHandlers } from '../router';
import * as create from './create';
import * as deleteBudget from './delete';
import * as get from './get';
import * as getAll from './getAll';
import * as update from './update';

export const description: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['budget'] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				description: 'Create a budget, with or without an auto-budget',
				action: 'Create a budget',
			},
			{
				name: 'Delete',
				value: 'delete',
				description: 'Permanently delete a budget with its limits',
				action: 'Delete a budget',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Get a budget, optionally with what was spent in a period',
				action: 'Get a budget',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get many budgets, optionally with what was spent in a period',
				action: 'Get many budgets',
			},
			{
				name: 'Update',
				value: 'update',
				description: 'Change the fields of a budget that you choose',
				action: 'Update a budget',
			},
		],
		default: 'getAll',
	},
	...create.description,
	...deleteBudget.description,
	...get.description,
	...getAll.description,
	...update.description,
];

export const operations: ResourceHandlers = {
	create: create.execute,
	delete: deleteBudget.execute,
	get: get.execute,
	getAll: getAll.execute,
	update: update.execute,
};
