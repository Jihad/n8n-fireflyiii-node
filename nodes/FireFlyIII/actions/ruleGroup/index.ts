import type { INodeProperties } from 'n8n-workflow';

import type { ResourceHandlers } from '../router';
import * as get from './get';
import * as getAll from './getAll';
// Not test.ts: the n8n lint rules take a file of that name for a leftover.
import * as test from './testRuleGroup';
import * as trigger from './trigger';

export const description: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['ruleGroup'] } },
		options: [
			{
				name: 'Get',
				value: 'get',
				description: 'Get a rule group',
				action: 'Get a rule group',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get many rule groups',
				action: 'Get many rule groups',
			},
			{
				name: 'Test',
				value: 'test',
				description:
					'Get the transactions the rules of a group would change, without changing them',
				action: 'Test a rule group',
			},
			{
				name: 'Trigger',
				value: 'trigger',
				description:
					'Run the rules of a group on existing transactions. Without filters they run on all of them.',
				action: 'Trigger a rule group',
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
