import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { readRecordId, recordLocator } from '../../helpers/locators';
import { runTrigger, triggerProperties } from '../rule/scope';

const show = { resource: ['ruleGroup'], operation: ['trigger'] };

export const description: INodeProperties[] = [
	recordLocator({
		displayName: 'Rule Group',
		name: 'ruleGroupId',
		searchListMethod: 'searchRuleGroups',
		description: 'The rule group to run. Firefly III answers with an error when it has no rules.',
		displayOptions: { show },
	}),
	...triggerProperties(show, {
		done: 'changed',
		withoutAccounts: 'Without any, the rules run on the transactions of every account',
	}),
];

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const id = readRecordId(this, 'ruleGroupId', itemIndex, 'Rule Group');
	return await runTrigger(this, itemIndex, ['rule-groups', id, 'trigger']);
}
