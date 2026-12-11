import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { outputProperties, traceIdOption } from '../../helpers/descriptions';
import { readLocatorText } from '../../helpers/locators';
import { shapeOutput } from '../../helpers/output';
import { asTraceId, isPlainObject, readCollection, readOption } from '../../helpers/params';
import { apiRequest } from '../../transport';
import { currencyPicker } from './fields';

const show = { resource: ['currency'], operation: ['get'] };

const CHOICES = ['chosen', 'primary'] as const;

export const description: INodeProperties[] = [
	{
		displayName: 'Which Currency',
		name: 'currencyChoice',
		type: 'options',
		noDataExpression: true,
		default: 'chosen',
		displayOptions: { show },
		options: [
			{ name: 'Chosen Currency', value: 'chosen', description: 'The currency you pick below' },
			{
				name: 'Primary Currency',
				value: 'primary',
				description: 'The currency Firefly III reports your totals in',
			},
		],
	},
	currencyPicker({ ...show, currencyChoice: ['chosen'] }),
	...outputProperties(show, 'code,name,enabled'),
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: { show },
		options: [traceIdOption],
	},
];

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const choice = readOption(this, 'currencyChoice', itemIndex, 'Which Currency', CHOICES, 'chosen');
	// `/currencies/primary` and the older `/currencies/default` both exist on 6.4.0 and 6.7.17.
	const code =
		choice === 'primary' ? 'primary' : readLocatorText(this, 'currencyCode', itemIndex, 'Currency');
	const options = readCollection(this, 'options', itemIndex);
	const reply = await apiRequest(this, {
		method: 'GET',
		path: ['currencies', code],
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	return shapeOutput(this, itemIndex, [isPlainObject(reply.data) ? reply.data : reply]);
}
