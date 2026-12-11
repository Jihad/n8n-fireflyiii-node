import type { INodeProperties } from 'n8n-workflow';

import type { ResourceHandlers } from '../router';
import * as deleteObjectGroup from './delete';
import * as get from './get';
import * as getAll from './getAll';
import * as update from './update';

// There is no Create: Firefly III makes a group when a bill or a piggy bank
// names one that does not exist. And it does not delete a group that has lost
// its last member until its own web pages for bills, piggy banks or object
// groups are opened; the API lists and returns the empty group until then.
export const description: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['objectGroup'] } },
		options: [
			{
				name: 'Delete',
				value: 'delete',
				description:
					'Permanently delete an object group, empty or not. Its bills and piggy banks are kept, in no group.',
				action: 'Delete an object group',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Get an object group',
				action: 'Get an object group',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description:
					'Get many object groups. An empty group is listed too: Firefly III removes it only when its own page of bills, piggy banks or object groups is opened.',
				action: 'Get many object groups',
			},
			{
				name: 'Update',
				value: 'update',
				description: 'Change the title or the order of an object group',
				action: 'Update an object group',
			},
		],
		default: 'getAll',
	},
	...deleteObjectGroup.description,
	...get.description,
	...getAll.description,
	...update.description,
];

export const operations: ResourceHandlers = {
	delete: deleteObjectGroup.execute,
	get: get.execute,
	getAll: getAll.execute,
	update: update.execute,
};
