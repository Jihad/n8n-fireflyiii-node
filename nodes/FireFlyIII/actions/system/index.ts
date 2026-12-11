import type { INodeProperties } from 'n8n-workflow';

import type { ResourceHandlers } from '../router';
import * as getCurrentUser from './getCurrentUser';
import * as getInfo from './getInfo';
import * as runCron from './runCron';

export const description: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['system'] } },
		options: [
			{
				name: 'Get Current User',
				value: 'getCurrentUser',
				description: 'Get the user the credential belongs to',
				action: 'Get the current user',
			},
			{
				name: 'Get Info',
				value: 'getInfo',
				description: 'Get the versions of Firefly III, its API, PHP and the database driver',
				action: 'Get system info',
			},
			{
				name: 'Run Cron Jobs',
				value: 'runCron',
				description: 'Run the daily jobs: create due recurring transactions and apply auto-budgets',
				action: 'Run cron jobs',
			},
		],
		default: 'getInfo',
	},
	...getCurrentUser.description,
	...getInfo.description,
	...runCron.description,
];

export const operations: ResourceHandlers = {
	getCurrentUser: getCurrentUser.execute,
	getInfo: getInfo.execute,
	runCron: runCron.execute,
};
