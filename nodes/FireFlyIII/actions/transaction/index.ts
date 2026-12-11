import type { INodeProperties } from 'n8n-workflow';

import type { ResourceHandlers } from '../router';
import * as create from './create';
import * as deleteTransaction from './delete';
import * as deleteSplit from './deleteSplit';
import * as get from './get';
import * as getAll from './getAll';
import * as getLinks from './getLinks';
import * as search from './search';
import * as update from './update';

export const description: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['transaction'] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				description: 'Create a withdrawal, deposit or transfer, with one or more splits',
				action: 'Create a transaction',
			},
			{
				name: 'Delete',
				value: 'delete',
				description: 'Delete a transaction with all its splits',
				action: 'Delete a transaction',
			},
			{
				name: 'Delete Split',
				value: 'deleteSplit',
				description: 'Delete one split of a transaction and keep the others',
				action: 'Delete a split of a transaction',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Get a transaction by its ID or by the ID of one of its splits',
				action: 'Get a transaction',
			},
			{
				name: 'Get Links',
				value: 'getLinks',
				description: 'Get the links between one split and other transactions',
				action: 'Get the links of a transaction',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description:
					'Get transactions, optionally those of one account, bill, budget, category, recurrence or tag',
				action: 'Get many transactions',
			},
			{
				name: 'Search',
				value: 'search',
				description: 'Find transactions with the search syntax of Firefly III',
				action: 'Search transactions',
			},
			{
				name: 'Update',
				value: 'update',
				description: 'Change a transaction or its splits',
				action: 'Update a transaction',
			},
		],
		default: 'create',
	},
	...create.description,
	...deleteTransaction.description,
	...deleteSplit.description,
	...get.description,
	...getAll.description,
	...getLinks.description,
	...search.description,
	...update.description,
];

export const operations: ResourceHandlers = {
	create: create.execute,
	delete: deleteTransaction.execute,
	deleteSplit: deleteSplit.execute,
	get: get.execute,
	getAll: getAll.execute,
	getLinks: getLinks.execute,
	search: search.execute,
	update: update.execute,
};
