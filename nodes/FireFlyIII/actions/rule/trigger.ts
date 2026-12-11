import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { readRecordId, recordLocator } from '../../helpers/locators';
import { runTrigger, triggerProperties } from './scope';

const show = { resource: ['rule'], operation: ['trigger'] };

export const description: INodeProperties[] = [
	recordLocator({
		displayName: 'Rule',
		name: 'ruleId',
		searchListMethod: 'searchRules',
		description: 'The rule to run. A rule that is switched off changes nothing.',
		displayOptions: { show },
	}),
	...triggerProperties(show, {
		done: 'changed',
		withoutAccounts: 'Without any, the rule runs on the transactions of every account',
	}),
];

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const id = readRecordId(this, 'ruleId', itemIndex, 'Rule');
	return await runTrigger(this, itemIndex, ['rules', id, 'trigger']);
}
