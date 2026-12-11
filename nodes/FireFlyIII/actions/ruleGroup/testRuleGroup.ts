import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { readRecordId, recordLocator } from '../../helpers/locators';
import { runTest, testProperties } from '../rule/scope';

const show = { resource: ['ruleGroup'], operation: ['test'] };

export const description: INodeProperties[] = [
	recordLocator({
		displayName: 'Rule Group',
		name: 'ruleGroupId',
		searchListMethod: 'searchRuleGroups',
		description: 'The rule group to test. Firefly III answers with an error when it has no rules.',
		displayOptions: { show },
	}),
	...testProperties(show, {
		done: 'tested',
		withoutAccounts:
			'Without any, newer versions of Firefly III test the transactions of every account, and older ones (seen on 6.4.0) find nothing',
	}),
];

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const id = readRecordId(this, 'ruleGroupId', itemIndex, 'Rule Group');
	return await runTest(this, itemIndex, ['rule-groups', id, 'test']);
}
