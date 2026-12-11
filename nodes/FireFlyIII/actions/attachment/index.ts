import type { INodeProperties } from 'n8n-workflow';

import type { ResourceHandlers } from '../router';
import * as getAll from './getAll';

export const description: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['attachment'] } },
		options: [
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get many attachments, optionally of one record',
				action: 'Get many attachments',
			},
		],
		default: 'getAll',
	},
	...getAll.description,
];

export const operations: ResourceHandlers = {
	getAll: getAll.execute,
};
