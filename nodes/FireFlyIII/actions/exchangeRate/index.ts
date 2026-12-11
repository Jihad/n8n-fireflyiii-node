import type { INodeProperties } from 'n8n-workflow';

import type { ResourceHandlers } from '../router';
import * as create from './create';
import * as deleteRate from './delete';
import * as get from './get';
import * as getAll from './getAll';
import * as setMany from './setMany';
import * as update from './update';

export const description: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['exchangeRate'] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				description:
					'Store the exchange rate from one currency to another on a day. Firefly III means to replace a rate the pair already has on that day, but on a server with an SQLite database it adds a second one.',
				action: 'Create exchange rate',
			},
			{
				name: 'Delete',
				value: 'delete',
				description:
					'Delete one exchange rate, or every rate from one currency to another. The rates in the other direction are kept.',
				action: 'Delete exchange rates',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Get an exchange rate by its ID',
				action: 'Get exchange rate',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get every exchange rate, or those between two currencies',
				action: 'Get many exchange rates',
			},
			{
				name: 'Set Many',
				value: 'setMany',
				description:
					'Store several exchange rates at once: to several currencies on one day, or of one pair on several days. Firefly III means to replace a rate the pair already has on that day, but on a server with an SQLite database it adds a second one.',
				action: 'Set many exchange rates',
			},
			{
				name: 'Update',
				value: 'update',
				description: 'Change the rate or the day of an exchange rate',
				action: 'Update exchange rate',
			},
		],
		default: 'getAll',
	},
	...create.description,
	...deleteRate.description,
	...get.description,
	...getAll.description,
	...setMany.description,
	...update.description,
];

export const operations: ResourceHandlers = {
	create: create.execute,
	delete: deleteRate.execute,
	get: get.execute,
	getAll: getAll.execute,
	setMany: setMany.execute,
	update: update.execute,
};
