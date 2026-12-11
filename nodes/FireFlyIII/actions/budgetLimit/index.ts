import type { INodeProperties } from 'n8n-workflow';

import type { ResourceHandlers } from '../router';
import * as create from './create';
import * as deleteLimit from './delete';
import * as get from './get';
import * as getAll from './getAll';
import * as update from './update';

export const description: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['budgetLimit'] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				description: 'Create a budget limit: what may be spent in a budget during a period',
				action: 'Create budget limit',
			},
			{
				name: 'Delete',
				value: 'delete',
				description: 'Permanently delete a limit of a budget',
				action: 'Delete budget limit',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Get a limit of a budget, with what was spent in its period',
				action: 'Get budget limit',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get many limits, of every budget or of one',
				action: 'Get many budget limits',
			},
			{
				name: 'Update',
				value: 'update',
				description: 'Change the fields of a budget limit that you choose',
				action: 'Update budget limit',
			},
		],
		default: 'getAll',
	},
	...create.description,
	...deleteLimit.description,
	...get.description,
	...getAll.description,
	...update.description,
];

export const operations: ResourceHandlers = {
	create: create.execute,
	delete: deleteLimit.execute,
	get: get.execute,
	getAll: getAll.execute,
	update: update.execute,
};
