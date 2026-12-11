import type {
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';

import * as account from './actions/account';
import * as attachment from './actions/attachment';
import * as availableBudget from './actions/availableBudget';
import * as bill from './actions/bill';
import * as budget from './actions/budget';
import * as budgetLimit from './actions/budgetLimit';
import * as category from './actions/category';
import * as currency from './actions/currency';
import * as exchangeRate from './actions/exchangeRate';
import * as objectGroup from './actions/objectGroup';
import * as piggyBank from './actions/piggyBank';
import * as recurrence from './actions/recurrence';
import * as report from './actions/report';
import { router } from './actions/router';
import * as rule from './actions/rule';
import * as ruleGroup from './actions/ruleGroup';
import * as system from './actions/system';
import * as tag from './actions/tag';
import * as transaction from './actions/transaction';
import * as transactionLink from './actions/transactionLink';
import { listSearch } from './methods/listSearch';

export class Fireflyiii implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Firefly III',
		name: 'fireflyiii',
		icon: {
			light: 'file:../../icons/fireflyiii.svg',
			dark: 'file:../../icons/fireflyiii.svg',
		},
		group: ['transform'],
		version: 2,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Manage transactions, accounts, budgets and more in Firefly III',
		defaults: {
			name: 'Firefly III',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'fireflyiiiApi',
				required: true,
				displayOptions: { show: { authentication: ['accessToken'] } },
			},
			{
				name: 'fireflyiiiOAuth2Api',
				required: true,
				displayOptions: { show: { authentication: ['oAuth2'] } },
			},
		],
		properties: [
			{
				displayName: 'Authentication',
				name: 'authentication',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Access Token',
						value: 'accessToken',
					},
					{
						name: 'OAuth2',
						value: 'oAuth2',
					},
				],
				default: 'accessToken',
			},
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Account',
						value: 'account',
					},
					{
						name: 'Attachment',
						value: 'attachment',
						description: 'A file attached to a transaction or to another record',
					},
					{
						name: 'Available Budget',
						value: 'availableBudget',
					},
					{
						name: 'Bill',
						value: 'bill',
						description: 'A recurring expense. Firefly III calls it a subscription.',
					},
					{
						name: 'Budget',
						value: 'budget',
					},
					{
						name: 'Budget Limit',
						value: 'budgetLimit',
					},
					{
						name: 'Category',
						value: 'category',
					},
					{
						name: 'Currency',
						value: 'currency',
					},
					{
						name: 'Exchange Rate',
						value: 'exchangeRate',
						description: 'The rate from one currency to another on a day',
					},
					{
						name: 'Object Group',
						value: 'objectGroup',
						description:
							'A named group of bills or piggy banks. Firefly III creates one when a bill or a piggy bank names a group that does not exist.',
					},
					{
						name: 'Piggy Bank',
						value: 'piggyBank',
						description: 'A savings goal: money set aside in one or more of your accounts',
					},
					{
						name: 'Recurrence',
						value: 'recurrence',
						description: 'A recurring transaction that Firefly III creates on a schedule',
					},
					{
						name: 'Report',
						value: 'report',
						description:
							'Sums of what was spent, earned and transferred, the figures and charts of the dashboard, and exports as CSV files',
					},
					{
						name: 'Rule',
						value: 'rule',
						description: 'Changes transactions that match its conditions',
					},
					{
						name: 'Rule Group',
						value: 'ruleGroup',
					},
					{
						name: 'System',
						value: 'system',
					},
					{
						name: 'Tag',
						value: 'tag',
					},
					{
						name: 'Transaction',
						value: 'transaction',
					},
					{
						name: 'Transaction Link',
						value: 'transactionLink',
					},
				],
				default: 'transaction',
			},
			...account.description,
			...attachment.description,
			...availableBudget.description,
			...bill.description,
			...budget.description,
			...budgetLimit.description,
			...category.description,
			...currency.description,
			...exchangeRate.description,
			...objectGroup.description,
			...piggyBank.description,
			...recurrence.description,
			...report.description,
			...rule.description,
			...ruleGroup.description,
			...system.description,
			...tag.description,
			...transaction.description,
			...transactionLink.description,
		],
	};

	methods = { listSearch };

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		return await router.call(this);
	}
}
