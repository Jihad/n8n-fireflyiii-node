import type { INodeProperties } from 'n8n-workflow';

import type { ResourceHandlers } from '../router';
import * as create from './create';
import * as deleteRecurrence from './delete';
import * as get from './get';
import * as getAll from './getAll';
import * as trigger from './trigger';
import * as update from './update';

export const description: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['recurrence'] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				description: 'Create a recurrence: a transaction that Firefly III repeats',
				action: 'Create recurrence',
			},
			{
				name: 'Delete',
				value: 'delete',
				description: 'Permanently delete a recurrence. The transactions it created are kept.',
				action: 'Delete recurrence',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Get a recurrence, with its repetitions, next occurrences and transactions',
				action: 'Get recurrence',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get many recurrences',
				action: 'Get many recurrences',
			},
			{
				name: 'Trigger',
				value: 'trigger',
				description:
					'Create the transaction of one day now. Returns nothing when the recurrence is not due that day or already created it.',
				action: 'Trigger recurrence',
			},
			{
				name: 'Update',
				value: 'update',
				description:
					'Change the fields, repetitions or transactions of a recurrence that you choose',
				action: 'Update recurrence',
			},
		],
		default: 'getAll',
	},
	...create.description,
	...deleteRecurrence.description,
	...get.description,
	...getAll.description,
	...trigger.description,
	...update.description,
];

export const operations: ResourceHandlers = {
	create: create.execute,
	delete: deleteRecurrence.execute,
	get: get.execute,
	getAll: getAll.execute,
	trigger: trigger.execute,
	update: update.execute,
};
