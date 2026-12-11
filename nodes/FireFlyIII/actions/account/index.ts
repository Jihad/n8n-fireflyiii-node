import type { INodeProperties } from 'n8n-workflow';

import type { ResourceHandlers } from '../router';
import * as create from './create';
import * as deleteAccount from './delete';
import * as get from './get';
import * as getAll from './getAll';
import * as search from './search';
import * as update from './update';

export const description: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['account'] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				description: 'Create an asset, expense, revenue or liability account',
				action: 'Create an account',
			},
			{
				name: 'Delete',
				value: 'delete',
				description: 'Permanently delete an account with its transactions and piggy banks',
				action: 'Delete an account',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Get an account with its balance',
				action: 'Get an account',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get many accounts, optionally of one type',
				action: 'Get many accounts',
			},
			{
				name: 'Search',
				value: 'search',
				description: 'Find accounts by name, IBAN, account number or ID',
				action: 'Search accounts',
			},
			{
				name: 'Update',
				value: 'update',
				description: 'Change the fields of an account that you choose',
				action: 'Update an account',
			},
		],
		default: 'getAll',
	},
	...create.description,
	...deleteAccount.description,
	...get.description,
	...getAll.description,
	...search.description,
	...update.description,
];

export const operations: ResourceHandlers = {
	create: create.execute,
	delete: deleteAccount.execute,
	get: get.execute,
	getAll: getAll.execute,
	search: search.execute,
	update: update.execute,
};
