import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { listProperties, outputProperties, traceIdOption } from '../../helpers/descriptions';
import { readRecordId, recordLocator } from '../../helpers/locators';
import { shapeOutput } from '../../helpers/output';
import { asTraceId, readCollection, readLimit, readOption } from '../../helpers/params';
import { apiRequestAllItems } from '../../transport';

const show = { resource: ['piggyBank'], operation: ['getAll'] };

const FILTER_BY = ['none', 'account', 'objectGroup'] as const;

// Each of the three lists takes a page and a page size and nothing else: no
// other filter, and no dates.
export const description: INodeProperties[] = [
	{
		displayName: 'Filter By',
		// A name of its own: n8n keeps the value of a parameter when the resource
		// changes to one that has a parameter of the same name, and the Filter By
		// of another resource offers other records.
		name: 'piggyBankFilterBy',
		type: 'options',
		noDataExpression: true,
		default: 'none',
		displayOptions: { show },
		options: [
			{
				name: 'Account',
				value: 'account',
				description: 'Return the piggy banks that save in one account',
			},
			{ name: 'None', value: 'none', description: 'Return all piggy banks' },
			{
				name: 'Object Group',
				value: 'objectGroup',
				description: 'Return the piggy banks of one object group',
			},
		],
	},
	recordLocator({
		displayName: 'Account',
		name: 'accountId',
		searchListMethod: 'searchPiggyBankAccounts',
		displayOptions: { show: { ...show, piggyBankFilterBy: ['account'] } },
	}),
	recordLocator({
		displayName: 'Object Group',
		name: 'objectGroupId',
		searchListMethod: 'searchObjectGroups',
		displayOptions: { show: { ...show, piggyBankFilterBy: ['objectGroup'] } },
	}),
	...listProperties(show),
	...outputProperties(show, 'name,target_amount,current_amount'),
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

function listPath(context: IExecuteFunctions, itemIndex: number): string[] {
	const filterBy = readOption(
		context,
		'piggyBankFilterBy',
		itemIndex,
		'Filter By',
		FILTER_BY,
		'none',
	);
	switch (filterBy) {
		case 'account':
			return ['accounts', readRecordId(context, 'accountId', itemIndex, 'Account'), 'piggy-banks'];
		case 'objectGroup':
			return [
				'object-groups',
				readRecordId(context, 'objectGroupId', itemIndex, 'Object Group'),
				'piggy-banks',
			];
		case 'none':
			return ['piggy-banks'];
	}
}

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const path = listPath(this, itemIndex);
	const options = readCollection(this, 'options', itemIndex);
	const records = await apiRequestAllItems(
		this,
		{
			method: 'GET',
			path,
			itemIndex,
			traceId: asTraceId(this, options.traceId, itemIndex),
		},
		readLimit(this, itemIndex),
	);
	return shapeOutput(this, itemIndex, records);
}
