import type { INodeProperties } from 'n8n-workflow';

import type { ResourceHandlers } from '../router';
import * as create from './create';
import * as deleteCurrency from './delete';
import * as get from './get';
import * as getAll from './getAll';
import * as update from './update';

export const description: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['currency'] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				description: 'Create a currency',
				action: 'Create a currency',
			},
			{
				name: 'Delete',
				value: 'delete',
				description: 'Delete a currency that is not in use and has no exchange rates',
				action: 'Delete a currency',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Get a currency, or the primary currency',
				action: 'Get a currency',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get many currencies, enabled or not',
				action: 'Get many currencies',
			},
			{
				name: 'Update',
				value: 'update',
				description: 'Change a currency, enable or disable it, or make it the primary one',
				action: 'Update a currency',
			},
		],
		default: 'getAll',
	},
	...create.description,
	...deleteCurrency.description,
	...get.description,
	...getAll.description,
	...update.description,
];

export const operations: ResourceHandlers = {
	create: create.execute,
	delete: deleteCurrency.execute,
	get: get.execute,
	getAll: getAll.execute,
	update: update.execute,
};
