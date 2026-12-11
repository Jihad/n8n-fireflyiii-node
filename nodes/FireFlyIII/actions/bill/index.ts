import type { INodeProperties } from 'n8n-workflow';

import type { ResourceHandlers } from '../router';
import * as create from './create';
import * as deleteBill from './delete';
import * as get from './get';
import * as getAll from './getAll';
import * as update from './update';

export const description: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['bill'] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				description: 'Create a bill, which Firefly III calls a subscription',
				action: 'Create a bill',
			},
			{
				name: 'Delete',
				value: 'delete',
				description: 'Permanently delete a bill. The transactions that paid it are kept.',
				action: 'Delete a bill',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Get a bill, with its payment dates if you give a date range',
				action: 'Get a bill',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get many bills, optionally of one object group',
				action: 'Get many bills',
			},
			{
				name: 'Update',
				value: 'update',
				description: 'Change the fields of a bill that you choose',
				action: 'Update a bill',
			},
		],
		default: 'getAll',
	},
	...create.description,
	...deleteBill.description,
	...get.description,
	...getAll.description,
	...update.description,
];

export const operations: ResourceHandlers = {
	create: create.execute,
	delete: deleteBill.execute,
	get: get.execute,
	getAll: getAll.execute,
	update: update.execute,
};
