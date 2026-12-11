import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { asBoolean, asTraceId, readCollection, readRequiredString } from '../../helpers/params';
import { asQueryDate } from '../../helpers/ranges';
import { apiRequest } from '../../transport';

const show = { resource: ['system'], operation: ['runCron'] };

export const description: INodeProperties[] = [
	{
		displayName: 'Command Line Token',
		name: 'cliToken',
		type: 'string',
		typeOptions: { password: true },
		required: true,
		default: '',
		description:
			'The command line token of your user, shown in Firefly III under Options > Profile > Command line token. It is not the access token.',
		displayOptions: { show },
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: { show },
		options: [
			{
				displayName: 'Date',
				name: 'date',
				type: 'dateTime',
				default: '',
				description:
					'Run the jobs as if it were this day. Recurring transactions and auto-budgets use it to decide what is due. Defaults to today.',
			},
			{
				displayName: 'Force',
				name: 'force',
				type: 'boolean',
				default: false,
				description: 'Whether to run the jobs even if they already ran today',
			},
			traceIdOption,
		],
	},
];

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const cliToken = readRequiredString(this, 'cliToken', itemIndex, 'Command Line Token');
	const options = readCollection(this, 'options', itemIndex);
	const force = asBoolean(this, options.force, itemIndex, 'Force') === true;

	const reply = await apiRequest(this, {
		method: 'GET',
		path: ['cron', cliToken],
		query: {
			date: asQueryDate(this, options.date, itemIndex, 'Date'),
			// Left out when off, which is the server's default.
			force: force ? true : undefined,
		},
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	return [reply];
}
