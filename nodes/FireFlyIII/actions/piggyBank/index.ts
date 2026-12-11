import type { INodeProperties } from 'n8n-workflow';

import type { ResourceHandlers } from '../router';
import * as create from './create';
import * as deletePiggyBank from './delete';
import * as get from './get';
import * as getAll from './getAll';
import * as getEvents from './getEvents';
import * as update from './update';

export const description: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['piggyBank'] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				description: 'Create a piggy bank that saves in one or more accounts',
				action: 'Create a piggy bank',
			},
			{
				name: 'Delete',
				value: 'delete',
				description: 'Permanently delete a piggy bank. The money stays in its accounts.',
				action: 'Delete a piggy bank',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Get a piggy bank, with what is saved in each of its accounts',
				action: 'Get a piggy bank',
			},
			{
				name: 'Get Events',
				value: 'getEvents',
				description:
					'Get each time money was added to a piggy bank or taken from it, for one piggy bank or one transaction',
				action: 'Get the events of a piggy bank',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get many piggy banks, optionally of one account or one object group',
				action: 'Get many piggy banks',
			},
			{
				name: 'Update',
				value: 'update',
				description: 'Change the fields of a piggy bank that you choose',
				action: 'Update a piggy bank',
			},
		],
		default: 'getAll',
	},
	...create.description,
	...deletePiggyBank.description,
	...get.description,
	...getAll.description,
	...getEvents.description,
	...update.description,
];

export const operations: ResourceHandlers = {
	create: create.execute,
	delete: deletePiggyBank.execute,
	get: get.execute,
	getAll: getAll.execute,
	getEvents: getEvents.execute,
	update: update.execute,
};
