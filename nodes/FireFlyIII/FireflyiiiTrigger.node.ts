import type {
	IHookFunctions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';

import { splitOutOption } from './actions/transaction/output';
import { checkExists, create, remove } from './trigger/lifecycle';
import { receive } from './trigger/receive';
import { DEFAULT_MAX_SIGNATURE_AGE, EVENT_OPTIONS } from './trigger/settings';

export class FireflyiiiTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Firefly III Trigger',
		name: 'fireflyiiiTrigger',
		icon: {
			light: 'file:../../icons/fireflyiii.svg',
			dark: 'file:../../icons/fireflyiii.svg',
		},
		group: ['trigger'],
		version: 1,
		subtitle:
			'={{Array.isArray($parameter["events"]) ? $parameter["events"].join(", ") : $parameter["events"]}}',
		description: 'Starts the workflow when a transaction or a budget changes in Firefly III',
		defaults: {
			name: 'Firefly III Trigger',
		},
		inputs: [],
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
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'webhook',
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
				displayName:
					'The node creates a webhook in Firefly III when the workflow is activated and deletes it when the workflow is deactivated. Webhooks must be turned on in Firefly III, and Firefly III must be able to reach the address of this n8n instance.',
				name: 'notice',
				type: 'notice',
				default: '',
			},
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				default: [],
				description: 'What must happen in Firefly III to start the workflow',
				options: EVENT_OPTIONS,
			},
			{
				displayName: 'Payload',
				name: 'payload',
				type: 'options',
				required: true,
				default: 'RELEVANT',
				description: 'What Firefly III sends with an event',
				options: [
					{
						name: 'Accounts of the Transaction',
						value: 'ACCOUNTS',
						description:
							'The source and destination accounts of every split, one item per account. For transaction events only.',
					},
					{
						name: 'Nothing',
						value: 'NONE',
						description: 'Only the event and the ID of the message',
					},
					{
						name: 'The Record',
						value: 'RELEVANT',
						description:
							'The transaction with its splits, the budget or the budget limit the event is about. For a budget limit, newer versions of Firefly III send its budget.',
					},
				],
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add option',
				default: {},
				options: [
					{
						displayName: 'Max Signature Age',
						name: 'maxSignatureAge',
						type: 'number',
						typeOptions: { minValue: 0 },
						default: DEFAULT_MAX_SIGNATURE_AGE,
						description:
							'How many seconds may lie between the time Firefly III signed a message and the time it arrives. An older message is refused. 0 turns this check off, for servers whose clocks differ; the signature itself is always checked.',
					},
					{
						displayName: 'Output',
						name: 'output',
						type: 'options',
						noDataExpression: true,
						default: 'simplified',
						options: [
							{
								name: 'Raw',
								value: 'raw',
								description: 'The message exactly as Firefly III sent it',
							},
							{
								name: 'Simplified',
								value: 'simplified',
								description:
									'The fields of the record without those that are null, with the event and the ID of the message',
							},
						],
					},
					splitOutOption,
				],
			},
		],
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				return await checkExists.call(this);
			},
			async create(this: IHookFunctions): Promise<boolean> {
				return await create.call(this);
			},
			async delete(this: IHookFunctions): Promise<boolean> {
				return await remove.call(this);
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		return await receive.call(this);
	}
}
