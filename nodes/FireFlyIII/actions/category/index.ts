import type { INodeProperties } from 'n8n-workflow';

import type { ResourceHandlers } from '../router';
import * as create from './create';
import * as deleteCategory from './delete';
import * as get from './get';
import * as getAll from './getAll';
import * as update from './update';

export const description: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['category'] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				description: 'Create a category',
				action: 'Create a category',
			},
			{
				name: 'Delete',
				value: 'delete',
				description: 'Delete a category. Its transactions are kept, without a category.',
				action: 'Delete a category',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Get a category, with what was spent and earned in a period',
				action: 'Get a category',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get many categories, with what was spent and earned in a period',
				action: 'Get many categories',
			},
			{
				name: 'Update',
				value: 'update',
				description: 'Change the name or the notes of a category',
				action: 'Update a category',
			},
		],
		default: 'getAll',
	},
	...create.description,
	...deleteCategory.description,
	...get.description,
	...getAll.description,
	...update.description,
];

export const operations: ResourceHandlers = {
	create: create.execute,
	delete: deleteCategory.execute,
	get: get.execute,
	getAll: getAll.execute,
	update: update.execute,
};
