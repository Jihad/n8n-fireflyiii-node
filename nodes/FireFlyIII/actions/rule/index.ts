import type { INodeProperties } from 'n8n-workflow';

import type { ResourceHandlers } from '../router';
import * as get from './get';
import * as getAll from './getAll';
// Not test.ts: the n8n lint rules take a file of that name for a leftover.
import * as test from './testRule';
import * as trigger from './trigger';

export const description: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['rule'] } },
		options: [
			{
				name: 'Get',
				value: 'get',
				description: 'Get a rule, with its triggers and actions',
				action: 'Get a rule',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get many rules, optionally of one rule group or one bill',
				action: 'Get many rules',
			},
			{
				name: 'Test',
				value: 'test',
				description: 'Get the transactions a rule would change, without changing them',
				action: 'Test a rule',
			},
			{
				name: 'Trigger',
				value: 'trigger',
				description: 'Run a rule on existing transactions. Without filters it runs on all of them.',
				action: 'Trigger a rule',
			},
		],
		default: 'getAll',
	},
	...get.description,
	...getAll.description,
	...test.description,
	...trigger.description,
];

export const operations: ResourceHandlers = {
	get: get.execute,
	getAll: getAll.execute,
	test: test.execute,
	trigger: trigger.execute,
};
