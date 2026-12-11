import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { readRecordId, recordLocator } from '../../helpers/locators';
import { runTest, testProperties } from './scope';

const show = { resource: ['rule'], operation: ['test'] };

export const description: INodeProperties[] = [
	recordLocator({
		displayName: 'Rule',
		name: 'ruleId',
		searchListMethod: 'searchRules',
		description: 'The rule to test. A rule that is switched off can be tested too.',
		displayOptions: { show },
	}),
	...testProperties(show, {
		done: 'tested',
		withoutAccounts:
			'Without any, newer versions of Firefly III test the transactions of every account, and older ones (seen on 6.4.0) find nothing',
	}),
];

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const id = readRecordId(this, 'ruleId', itemIndex, 'Rule');
	return await runTest(this, itemIndex, ['rules', id, 'test']);
}
