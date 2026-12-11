import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { listProperties, outputProperties, traceIdOption } from '../../helpers/descriptions';
import { readRecordId, recordLocator } from '../../helpers/locators';
import { shapeOutput } from '../../helpers/output';
import { asTraceId, readCollection, readLimit, readOption } from '../../helpers/params';
import { apiRequestAllItems } from '../../transport';

const show = { resource: ['rule'], operation: ['getAll'] };

const FILTER_BY = ['bill', 'none', 'ruleGroup'] as const;

export const description: INodeProperties[] = [
	{
		displayName: 'Filter By',
		// A name of its own: n8n keeps the value of a parameter when the resource
		// changes to one that has a parameter of the same name, and the Filter By
		// of another resource offers other records.
		name: 'ruleFilterBy',
		type: 'options',
		noDataExpression: true,
		default: 'none',
		displayOptions: { show },
		options: [
			{
				name: 'Bill',
				value: 'bill',
				description: 'Return the rules that link transactions to one bill',
			},
			{ name: 'None', value: 'none', description: 'Return all rules' },
			{
				name: 'Rule Group',
				value: 'ruleGroup',
				description: 'Return the rules of one rule group',
			},
		],
	},
	recordLocator({
		displayName: 'Bill',
		name: 'billId',
		searchListMethod: 'searchBills',
		displayOptions: { show: { ...show, ruleFilterBy: ['bill'] } },
	}),
	recordLocator({
		displayName: 'Rule Group',
		name: 'ruleGroupId',
		searchListMethod: 'searchRuleGroups',
		displayOptions: { show: { ...show, ruleFilterBy: ['ruleGroup'] } },
	}),
	...listProperties(show),
	...outputProperties(show, 'title,active,triggers'),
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

/** Each filter is an endpoint of its own. */
function listPath(context: IExecuteFunctions, itemIndex: number): string[] {
	const filterBy = readOption(context, 'ruleFilterBy', itemIndex, 'Filter By', FILTER_BY, 'none');
	switch (filterBy) {
		case 'bill':
			return ['bills', readRecordId(context, 'billId', itemIndex, 'Bill'), 'rules'];
		case 'ruleGroup':
			return [
				'rule-groups',
				readRecordId(context, 'ruleGroupId', itemIndex, 'Rule Group'),
				'rules',
			];
		case 'none':
			return ['rules'];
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
