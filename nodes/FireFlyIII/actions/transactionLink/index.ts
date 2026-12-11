import type { INodeProperties } from 'n8n-workflow';

import type { ResourceHandlers } from '../router';
import * as create from './create';
import * as deleteLink from './delete';
import * as get from './get';
import * as getAll from './getAll';
import * as update from './update';

export const description: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['transactionLink'] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				description:
					'Link two transactions, such as a refund to the purchase it refunds. The link joins one split of each.',
				action: 'Create transaction link',
			},
			{
				name: 'Delete',
				value: 'delete',
				description: 'Delete a link. The transactions are kept.',
				action: 'Delete transaction link',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Get a transaction link by its ID',
				action: 'Get transaction link',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get every link, or the links of one transaction',
				action: 'Get many transaction links',
			},
			{
				name: 'Update',
				value: 'update',
				description: 'Change the type, a side or the notes of a transaction link',
				action: 'Update transaction link',
			},
		],
		default: 'getAll',
	},
	...create.description,
	...deleteLink.description,
	...get.description,
	...getAll.description,
	...update.description,
];

export const operations: ResourceHandlers = {
	create: create.execute,
	delete: deleteLink.execute,
	get: get.execute,
	getAll: getAll.execute,
	update: update.execute,
};
