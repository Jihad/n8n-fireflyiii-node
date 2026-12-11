import type { INodeProperties } from 'n8n-workflow';

import type { ResourceHandlers } from '../router';
import * as create from './create';
import * as deleteAttachment from './delete';
import * as download from './download';
import * as get from './get';
import * as getAll from './getAll';
import * as update from './update';

export const description: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['attachment'] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				description: 'Attach a file of the input item to a record',
				action: 'Create an attachment',
			},
			{
				name: 'Delete',
				value: 'delete',
				description: 'Delete an attachment, with its file',
				action: 'Delete an attachment',
			},
			{
				name: 'Download',
				value: 'download',
				description: 'Get the file of an attachment as binary data',
				action: 'Download an attachment',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Get what Firefly III knows about an attachment, without its file',
				action: 'Get an attachment',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get many attachments, optionally of one record',
				action: 'Get many attachments',
			},
			{
				name: 'Update',
				value: 'update',
				description:
					'Change the file name, the title or the notes of an attachment, or replace its file',
				action: 'Update an attachment',
			},
		],
		default: 'getAll',
	},
	...create.description,
	...deleteAttachment.description,
	...download.description,
	...get.description,
	...getAll.description,
	...update.description,
];

export const operations: ResourceHandlers = {
	create: create.execute,
	delete: deleteAttachment.execute,
	download: download.execute,
	get: get.execute,
	getAll: getAll.execute,
	update: update.execute,
};
