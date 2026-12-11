import type { IDataObject, INodeProperties, INodePropertyOptions } from 'n8n-workflow';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Fireflyiii } from '../../nodes/FireFlyIII/Fireflyiii.node';
import { FireflyiiiTrigger } from '../../nodes/FireFlyIII/FireflyiiiTrigger.node';
import { computeSignature } from '../../nodes/FireFlyIII/helpers/signature';
import {
	checkExists,
	create,
	remove,
	webhookTitle,
} from '../../nodes/FireFlyIII/trigger/lifecycle';
import { shapeMessage } from '../../nodes/FireFlyIII/trigger/output';
import { receive } from '../../nodes/FireFlyIII/trigger/receive';
import { EVENTS, PAYLOADS } from '../../nodes/FireFlyIII/trigger/settings';
import packageJson from '../../package.json';
import { failure } from '../support/expect-error';
import { httpError } from '../support/fake-context';
import type { FakeReply, SentRequest } from '../support/fake-context';
import { TEST_WEBHOOK_URL, WEBHOOK_URL, fakeHook, fakeWebhook } from '../support/fake-trigger';
import type { FakeHookSetup, FakeWebhookSetup } from '../support/fake-trigger';
import { messages, parsed } from '../support/webhook-messages';
import type { CapturedMessage } from '../support/webhook-messages';

const node = new FireflyiiiTrigger();
const { description } = node;

const optionsOf = (property: INodeProperties | undefined) =>
	(property?.options ?? []) as INodePropertyOptions[];
const propertyNamed = (name: string) =>
	description.properties.find((property) => property.name === name);

describe('trigger description', () => {
	it('is a trigger that n8n calls through a webhook', () => {
		expect(description.name).toBe('fireflyiiiTrigger');
		expect(description.displayName).toBe('Firefly III Trigger');
		expect(description.group).toEqual(['trigger']);
		expect(description.inputs).toEqual([]);
		expect(description.outputs).toEqual(['main']);
		// A trigger cannot be a tool of an AI agent.
		expect(description.usableAsTool).toBeUndefined();
		expect(description.webhooks).toEqual([
			{ name: 'default', httpMethod: 'POST', responseMode: 'onReceived', path: 'webhook' },
		]);
	});

	it('has the three lifecycle methods and the receiver', () => {
		expect(Object.keys(node.webhookMethods.default).sort()).toEqual([
			'checkExists',
			'create',
			'delete',
		]);
		expect(typeof node.webhook).toBe('function');
	});

	it('uses the credentials of the action node, chosen the same way', () => {
		const action = new Fireflyiii().description;
		expect(description.credentials).toEqual(action.credentials);
		expect(propertyNamed('authentication')).toEqual(
			action.properties.find((property) => property.name === 'authentication'),
		);
		expect(description.icon).toEqual(action.icon);
	});

	it('offers every event Firefly III has, by the name the server takes', () => {
		const events = propertyNamed('events');
		expect(events?.type).toBe('multiOptions');
		expect(events?.required).toBe(true);
		expect(events?.default).toEqual([]);
		expect(
			optionsOf(events)
				.map((option) => option.value)
				.sort(),
		).toEqual([...EVENTS].sort());
		const names = optionsOf(events).map((option) => option.name);
		expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
	});

	it('offers the record, the accounts or nothing as payload', () => {
		const payload = propertyNamed('payload');
		expect(payload?.default).toBe('RELEVANT');
		expect(
			optionsOf(payload)
				.map((option) => option.value)
				.sort(),
		).toEqual([...PAYLOADS].sort());
	});

	it('keeps the output, the splits and the age of a signature among the options', () => {
		const options = propertyNamed('options');
		expect(options?.type).toBe('collection');
		const byName = new Map(
			(options?.options ?? []).map((option) => [option.name, option as INodeProperties]),
		);
		expect([...byName.keys()].sort()).toEqual(['maxSignatureAge', 'output', 'splitOut']);
		expect(byName.get('maxSignatureAge')?.default).toBe(300);
		expect(byName.get('output')?.default).toBe('simplified');
		expect(optionsOf(byName.get('output')).map((option) => option.value)).toEqual([
			'raw',
			'simplified',
		]);
		expect(byName.get('splitOut')?.default).toBe(false);
	});

	it('has no switch that turns the signature check off', () => {
		const names = JSON.stringify(description.properties).toLowerCase();
		expect(names).not.toContain('verify');
		expect(names).not.toContain('skip');
	});

	it('is registered next to the action node', () => {
		expect(packageJson.n8n.nodes).toContain('dist/nodes/FireFlyIII/FireflyiiiTrigger.node.js');
	});
});

// --- The lifecycle -----------------------------------------------------------

interface StoredWebhook {
	active?: boolean;
	title?: string;
	secret?: string;
	url?: string;
	triggers?: string[];
	responses?: string[];
	deliveries?: string[];
}

const TITLE = 'n8n: My workflow / Firefly III Trigger (wf1)';
const TEST_TITLE = 'n8n: My workflow / Firefly III Trigger (wf1, test)';

const webhook = (id: string, attributes: StoredWebhook = {}): IDataObject => ({
	type: 'webhooks',
	id,
	attributes: {
		active: true,
		title: TITLE,
		secret: `secret-of-${id}`,
		url: WEBHOOK_URL,
		triggers: ['STORE_TRANSACTION'],
		responses: ['RELEVANT'],
		deliveries: ['JSON'],
		...attributes,
	},
});

const list = (...data: IDataObject[]): FakeReply => ({
	body: { data, meta: { pagination: { current_page: 1, total_pages: 1 } } },
});

const one = (record: IDataObject): FakeReply => ({ body: { data: record } });

const parameters = { events: ['STORE_TRANSACTION'], payload: 'RELEVANT' };

const sentBy = (requests: SentRequest[]) =>
	requests.map(({ options }) => `${options.method} ${options.url}`);

const LIST = 'GET https://firefly.test/api/v1/webhooks?limit=100&page=1';

/** Answers the list of webhooks with the given ones, and any write with the first of them. */
const serving =
	(...webhooks: IDataObject[]) =>
	({ options }: SentRequest): FakeReply =>
		options.method === 'GET' ? list(...webhooks) : one(webhooks[0] ?? webhook('1'));

const stored = (
	entries: Record<string, { id: string; secret: string; test?: true }>,
): IDataObject => ({ webhooks: entries });

describe('checkExists', () => {
	it('says no without asking when the node has stored nothing for the address', async () => {
		const { context, requests, staticData } = fakeHook({ parameters });
		expect(await checkExists.call(context)).toBe(false);
		expect(requests).toEqual([]);
		expect(staticData).toEqual({});
	});

	it('says yes when the webhook is there as the node is set', async () => {
		const { context, requests, staticData } = fakeHook({
			parameters,
			staticData: stored({ [WEBHOOK_URL]: { id: '4', secret: 'secret-of-4' } }),
			reply: serving(webhook('3', { url: 'https://other.test/hook' }), webhook('4')),
		});
		expect(await checkExists.call(context)).toBe(true);
		// The list, not the webhook itself: newer versions answer 401 to an ID that is gone.
		expect(sentBy(requests)).toEqual([LIST]);
		expect(staticData).toEqual(stored({ [WEBHOOK_URL]: { id: '4', secret: 'secret-of-4' } }));
	});

	it('reads every page of the list', async () => {
		const { context, requests } = fakeHook({
			parameters,
			staticData: stored({ [WEBHOOK_URL]: { id: '4', secret: 'secret-of-4' } }),
			reply: (_request, index) => ({
				body: {
					data: [index === 0 ? webhook('3', { url: 'https://other.test/hook' }) : webhook('4')],
					meta: { pagination: { current_page: index + 1, total_pages: 2 } },
				},
			}),
		});
		expect(await checkExists.call(context)).toBe(true);
		expect(requests).toHaveLength(2);
	});

	it('forgets a webhook that was deleted in Firefly III, and keeps the other address', async () => {
		const test = { id: '9', secret: 'secret-of-9' };
		const { context, staticData } = fakeHook({
			parameters,
			staticData: stored({
				[WEBHOOK_URL]: { id: '4', secret: 'secret-of-4' },
				[TEST_WEBHOOK_URL]: test,
			}),
			reply: serving(webhook('9', { url: TEST_WEBHOOK_URL })),
		});
		expect(await checkExists.call(context)).toBe(false);
		expect(staticData).toEqual(stored({ [TEST_WEBHOOK_URL]: test }));
	});

	it('forgets the webhook of another address too, once it is gone', async () => {
		const moved = 'https://old.n8n.test/webhook/abc/webhook';
		const { context, staticData } = fakeHook({
			parameters,
			staticData: stored({
				[WEBHOOK_URL]: { id: '4', secret: 'secret-of-4' },
				[moved]: { id: '2', secret: 'secret-of-2' },
			}),
			reply: serving(webhook('4')),
		});
		expect(await checkExists.call(context)).toBe(true);
		// Its secret would otherwise stay valid for what the node accepts.
		expect(staticData).toEqual(stored({ [WEBHOOK_URL]: { id: '4', secret: 'secret-of-4' } }));
	});

	it('forgets a webhook that now sends somewhere else', async () => {
		const { context, staticData } = fakeHook({
			parameters,
			staticData: stored({ [WEBHOOK_URL]: { id: '4', secret: 'secret-of-4' } }),
			reply: serving(webhook('4', { url: 'https://other.test/hook' })),
		});
		expect(await checkExists.call(context)).toBe(false);
		expect(staticData).toEqual(stored({}));
	});

	it('takes over a secret that was changed in Firefly III', async () => {
		const { context, staticData } = fakeHook({
			parameters,
			staticData: stored({ [WEBHOOK_URL]: { id: '4', secret: 'old' } }),
			reply: serving(webhook('4', { secret: 'new' })),
		});
		expect(await checkExists.call(context)).toBe(true);
		expect(staticData).toEqual(stored({ [WEBHOOK_URL]: { id: '4', secret: 'new' } }));
	});

	it('keeps a test webhook marked as one when it takes over its secret', async () => {
		const { context, staticData } = fakeHook({
			parameters,
			isTest: true,
			staticData: stored({ [TEST_WEBHOOK_URL]: { id: '9', secret: 'old', test: true } }),
			reply: serving(webhook('9', { secret: 'new', url: TEST_WEBHOOK_URL, title: TEST_TITLE })),
		});
		expect(await checkExists.call(context)).toBe(true);
		expect(staticData).toEqual(
			stored({ [TEST_WEBHOOK_URL]: { id: '9', secret: 'new', test: true } }),
		);
	});

	it.each<[string, StoredWebhook]>([
		['is inactive', { active: false }],
		['has another event', { triggers: ['UPDATE_TRANSACTION'] }],
		['has one event more', { triggers: ['STORE_TRANSACTION', 'UPDATE_TRANSACTION'] }],
		['has another payload', { responses: ['NONE'] }],
		['has the title of a workflow that was renamed', { title: 'n8n: Before / Trigger (wf1)' }],
	])('says no, and keeps what it stored, when the webhook %s', async (_name, attributes) => {
		const entry = { id: '4', secret: 'secret-of-4' };
		const { context, staticData } = fakeHook({
			parameters,
			staticData: stored({ [WEBHOOK_URL]: entry }),
			reply: serving(webhook('4', attributes)),
		});
		expect(await checkExists.call(context)).toBe(false);
		// `create` then updates this webhook instead of making a second one.
		expect(staticData).toEqual(stored({ [WEBHOOK_URL]: entry }));
	});

	it('does not mind the order of the events', async () => {
		const { context } = fakeHook({
			parameters: { events: ['UPDATE_TRANSACTION', 'STORE_TRANSACTION'], payload: 'NONE' },
			staticData: stored({ [WEBHOOK_URL]: { id: '4', secret: 'secret-of-4' } }),
			reply: serving(
				webhook('4', {
					triggers: ['STORE_TRANSACTION', 'UPDATE_TRANSACTION'],
					responses: ['NONE'],
				}),
			),
		});
		expect(await checkExists.call(context)).toBe(true);
	});

	it('looks at the address of the test listener when n8n listens for a test event', async () => {
		const production = { id: '4', secret: 'secret-of-4' };
		const { context, requests, staticData } = fakeHook({
			parameters,
			isTest: true,
			staticData: stored({ [WEBHOOK_URL]: production }),
		});
		expect(await checkExists.call(context)).toBe(false);
		expect(requests).toEqual([]);
		// The production webhook of an active workflow stays known.
		expect(staticData).toEqual(stored({ [WEBHOOK_URL]: production }));
	});

	it('ignores an entry that is not complete', async () => {
		const { context, requests } = fakeHook({
			parameters,
			staticData: { webhooks: { [WEBHOOK_URL]: { id: '4' } } },
		});
		expect(await checkExists.call(context)).toBe(false);
		expect(requests).toEqual([]);
	});
});

describe('create', () => {
	it('creates an active webhook with the plural lists, and stores its ID and secret', async () => {
		const { context, requests, staticData } = fakeHook({
			parameters: {
				events: ['STORE_TRANSACTION', 'DESTROY_TRANSACTION'],
				payload: 'ACCOUNTS',
			},
			reply: ({ options }) => (options.method === 'GET' ? list() : one(webhook('7'))),
		});
		expect(await create.call(context)).toBe(true);
		expect(sentBy(requests)).toEqual([LIST, 'POST https://firefly.test/api/v1/webhooks']);
		expect(requests[1].options.body).toEqual({
			title: TITLE,
			url: WEBHOOK_URL,
			// Left out, the webhook would exist and never send anything.
			active: true,
			triggers: ['STORE_TRANSACTION', 'DESTROY_TRANSACTION'],
			responses: ['ACCOUNTS'],
			deliveries: ['JSON'],
		});
		expect(staticData).toEqual(stored({ [WEBHOOK_URL]: { id: '7', secret: 'secret-of-7' } }));
	});

	it('uses the defaults of n8n for a payload that was never touched', async () => {
		const { context, requests } = fakeHook({
			parameters: { events: ['ANY'] },
			reply: serving(),
		});
		await create.call(context);
		expect(requests[1].options.body).toMatchObject({ triggers: ['ANY'], responses: ['RELEVANT'] });
	});

	it('updates the webhook it stored, with the whole body', async () => {
		const { context, requests, staticData } = fakeHook({
			parameters: { events: ['UPDATE_BUDGET'], payload: 'NONE' },
			staticData: stored({ [WEBHOOK_URL]: { id: '4', secret: 'secret-of-4' } }),
			reply: serving(webhook('4')),
		});
		expect(await create.call(context)).toBe(true);
		expect(sentBy(requests)).toEqual([LIST, 'PUT https://firefly.test/api/v1/webhooks/4']);
		// An update without the three lists is refused.
		expect(requests[1].options.body).toEqual({
			title: TITLE,
			url: WEBHOOK_URL,
			active: true,
			triggers: ['UPDATE_BUDGET'],
			responses: ['NONE'],
			deliveries: ['JSON'],
		});
		expect(staticData).toEqual(stored({ [WEBHOOK_URL]: { id: '4', secret: 'secret-of-4' } }));
	});

	it('adopts a webhook with its address when the static data was lost', async () => {
		const { context, requests, staticData } = fakeHook({
			parameters,
			reply: serving(webhook('5'), webhook('6', { url: 'https://other.test/hook' })),
		});
		await create.call(context);
		// A second webhook with the same title would be refused.
		expect(sentBy(requests)).toEqual([LIST, 'PUT https://firefly.test/api/v1/webhooks/5']);
		expect(staticData).toEqual(stored({ [WEBHOOK_URL]: { id: '5', secret: 'secret-of-5' } }));
	});

	it('refuses to create a webhook whose title another address has, and touches nothing', async () => {
		// n8n was moved to another address, or this is a copy of an n8n instance.
		const moved = 'https://old.n8n.test/webhook/abc/webhook';
		const before = stored({ [moved]: { id: '5', secret: 'secret-of-5' } });
		const { context, requests, staticData } = fakeHook({
			parameters,
			staticData: stored({ [moved]: { id: '5', secret: 'secret-of-5' } }),
			reply: serving(webhook('5', { url: moved })),
		});
		const error = await failure(create.call(context));
		// What to do is in the message too: of an activation that failed, n8n shows no description.
		expect(error.message).toBe(
			`Firefly III already has a webhook with the title "${TITLE}", which sends to another address. Delete that webhook in Firefly III if it is no longer used, or rename this node or the workflow`,
		);
		expect(error.description).toContain('delete it in Firefly III');
		// Firefly III would answer 422 to the title. The other webhook is neither changed nor deleted.
		expect(sentBy(requests)).toEqual([LIST]);
		expect(staticData).toEqual(before);
	});

	it('forgets the webhooks that are gone before it stores the new one', async () => {
		const moved = 'https://old.n8n.test/webhook/abc/webhook';
		const { context, staticData } = fakeHook({
			parameters,
			staticData: stored({ [moved]: { id: '5', secret: 'secret-of-5' } }),
			reply: ({ options }) => (options.method === 'GET' ? list() : one(webhook('7'))),
		});
		await create.call(context);
		expect(staticData).toEqual(stored({ [WEBHOOK_URL]: { id: '7', secret: 'secret-of-7' } }));
	});

	it('prefers the webhook it stored among several with its address', async () => {
		const { context, requests } = fakeHook({
			parameters,
			staticData: stored({ [WEBHOOK_URL]: { id: '6', secret: 'secret-of-6' } }),
			reply: ({ options }) =>
				options.method === 'GET' ? list(webhook('5'), webhook('6')) : one(webhook('6')),
		});
		await create.call(context);
		expect(sentBy(requests)).toEqual([LIST, 'PUT https://firefly.test/api/v1/webhooks/6']);
	});

	it('gives the test webhook a title and an entry of its own', async () => {
		const production = { id: '4', secret: 'secret-of-4' };
		const { context, requests, staticData } = fakeHook({
			parameters,
			isTest: true,
			staticData: stored({ [WEBHOOK_URL]: production }),
			reply: ({ options }) =>
				options.method === 'GET'
					? list(webhook('4'))
					: one(webhook('8', { url: TEST_WEBHOOK_URL, title: TEST_TITLE })),
		});
		await create.call(context);
		expect(sentBy(requests)).toEqual([LIST, 'POST https://firefly.test/api/v1/webhooks']);
		expect(requests[1].options.body).toMatchObject({ title: TEST_TITLE, url: TEST_WEBHOOK_URL });
		expect(staticData).toEqual(
			stored({
				[WEBHOOK_URL]: production,
				[TEST_WEBHOOK_URL]: { id: '8', secret: 'secret-of-8', test: true },
			}),
		);
	});

	it('drops the entry of an address the workflow had before, whose webhook is still there', async () => {
		// The workflow was renamed after n8n moved: the old webhook has another title.
		const OLD_URL = 'https://old.n8n.test/webhook/abc/webhook';
		const old = webhook('3', { url: OLD_URL, title: 'n8n: Before / Firefly III Trigger (wf1)' });
		const listening = webhook('9', { url: TEST_WEBHOOK_URL, title: TEST_TITLE });
		const test = { id: '9', secret: 'secret-of-9', test: true as const };
		const { context, requests, staticData } = fakeHook({
			parameters,
			staticData: stored({
				[OLD_URL]: { id: '3', secret: 'secret-of-3' },
				[TEST_WEBHOOK_URL]: test,
			}),
			reply: ({ options }) => (options.method === 'GET' ? list(old, listening) : one(webhook('5'))),
		});
		await create.call(context);
		// The old webhook is not touched, and its secret is no longer one the node accepts.
		expect(sentBy(requests)).toEqual([LIST, 'POST https://firefly.test/api/v1/webhooks']);
		expect(staticData).toEqual(
			stored({ [TEST_WEBHOOK_URL]: test, [WEBHOOK_URL]: { id: '5', secret: 'secret-of-5' } }),
		);
	});

	it('drops the entry of an earlier test address, and keeps the production one', async () => {
		const OLD_TEST_URL = 'https://old.n8n.test/webhook-test/abc/webhook';
		const production = { id: '4', secret: 'secret-of-4' };
		const { context, staticData } = fakeHook({
			parameters,
			isTest: true,
			staticData: stored({
				[WEBHOOK_URL]: production,
				[OLD_TEST_URL]: { id: '7', secret: 'secret-of-7', test: true },
			}),
			reply: ({ options }) =>
				options.method === 'GET'
					? list(
							webhook('4'),
							webhook('7', { url: OLD_TEST_URL, title: 'n8n: Before (wf1, test)' }),
						)
					: one(webhook('8', { url: TEST_WEBHOOK_URL, title: TEST_TITLE })),
		});
		await create.call(context);
		expect(staticData).toEqual(
			stored({
				[WEBHOOK_URL]: production,
				[TEST_WEBHOOK_URL]: { id: '8', secret: 'secret-of-8', test: true },
			}),
		);
	});

	it.each<[string, IDataObject, string]>([
		['no event', { events: [] }, "'Events' is required"],
		[
			'Any Event next to another',
			{ events: ['ANY', 'STORE_BUDGET'] },
			'Any Event cannot be combined with another event',
		],
		[
			'the accounts with a budget event',
			{ events: ['STORE_TRANSACTION', 'UPDATE_BUDGET'], payload: 'ACCOUNTS' },
			'The payload Accounts of the Transaction cannot be combined with Budget Updated',
		],
		[
			'the accounts with a budget limit',
			{ events: ['STORE_UPDATE_BUDGET_LIMIT', 'DESTROY_BUDGET'], payload: 'ACCOUNTS' },
			'The payload Accounts of the Transaction cannot be combined with Budget Limit Created or Updated, Budget Deleted',
		],
		[
			'the accounts with Any Event',
			{ events: ['ANY'], payload: 'ACCOUNTS' },
			'The payload Accounts of the Transaction cannot be combined with Any Event',
		],
		[
			'an event Firefly III does not have',
			{ events: ['STORE_TRANSACTION', 'store_transaction'] },
			'\'Events\' must be chosen from the list, but got "store_transaction"',
		],
		[
			'the number of an event',
			{ events: [100] },
			'\'Events\' must be chosen from the list, but got "100"',
		],
		[
			'a payload that is not offered',
			{ events: ['STORE_TRANSACTION'], payload: 'TRANSACTIONS' },
			'\'Payload\' must be one of RELEVANT, ACCOUNTS, NONE, but got "TRANSACTIONS"',
		],
	])('refuses %s before any request', async (_name, wrong, message) => {
		const { context, requests } = fakeHook({ parameters: wrong, reply: serving() });
		const error = await failure(create.call(context));
		expect(error.message).toBe(message);
		expect(requests).toEqual([]);
	});

	it('takes one event from an expression, and the same event twice as one', async () => {
		const single = fakeHook({ parameters: { events: 'STORE_BUDGET' }, reply: serving() });
		await create.call(single.context);
		expect(single.requests[1].options.body).toMatchObject({ triggers: ['STORE_BUDGET'] });

		const twice = fakeHook({
			parameters: { events: ['STORE_BUDGET', 'STORE_BUDGET'] },
			reply: serving(),
		});
		await create.call(twice.context);
		expect(twice.requests[1].options.body).toMatchObject({ triggers: ['STORE_BUDGET'] });
	});

	it('says that webhooks may be turned off when Firefly III has no such address', async () => {
		const { context, staticData } = fakeHook({
			parameters,
			reply: () => {
				throw httpError(404, { message: 'Resource not found', exception: 'NotFoundHttpException' });
			},
		});
		const error = await failure(create.call(context));
		expect(error.message).toBe(
			'Firefly III has no webhooks (HTTP 404): they are probably turned off',
		);
		// n8n 1.85.0 shows the description alone when an activation fails, so it says what happened too.
		expect(error.description).toMatch(
			/^Firefly III has no webhooks \(HTTP 404\): they are probably turned off\. Up to Firefly III 6\.4\.x, set ALLOW_WEBHOOKS=true/,
		);
		expect(error.description).toContain('administrator');
		expect(staticData).toEqual({});
	});

	it('passes on what Firefly III refuses', async () => {
		const { context } = fakeHook({
			parameters,
			reply: ({ options }) => {
				if (options.method === 'GET') return list();
				throw httpError(422, {
					message: 'The URL must point to a valid IP address.',
					errors: { url: ['The URL must point to a valid IP address.'] },
				});
			},
		});
		const error = await failure(create.call(context));
		expect(error.message).toBe(
			"Firefly III rejected the data: 'url': The URL must point to a valid IP address.",
		);
	});

	it('fails when the reply has no secret, and stores nothing', async () => {
		const { context, staticData } = fakeHook({
			parameters,
			reply: ({ options }) =>
				options.method === 'GET' ? list() : one({ type: 'webhooks', id: '7', attributes: {} }),
		});
		const error = await failure(create.call(context));
		expect(error.message).toBe('Firefly III did not return the webhook it saved');
		expect(staticData).toEqual({});
	});
});

describe('webhook title', () => {
	const titleOf = (setup: FakeHookSetup) => webhookTitle(fakeHook(setup).context);

	it('names the workflow and the node, and marks the test webhook', () => {
		expect(titleOf({})).toBe(TITLE);
		expect(titleOf({ isTest: true })).toBe(TEST_TITLE);
		expect(titleOf({ workflowName: 'Budget alerts', nodeName: 'On new transaction' })).toBe(
			'n8n: Budget alerts / On new transaction (wf1)',
		);
	});

	it('cuts a long name, and keeps what tells production and test apart', () => {
		const workflowName = 'x'.repeat(400);
		const production = titleOf({ workflowName });
		const test = titleOf({ workflowName, isTest: true });
		expect(production).toHaveLength(255);
		expect(test).toHaveLength(255);
		expect(production.endsWith(' (wf1)')).toBe(true);
		expect(test.endsWith(' (wf1, test)')).toBe(true);
	});

	it('cuts between characters, not inside one', () => {
		const title = titleOf({ workflowName: '💶'.repeat(300) });
		expect(Array.from(title)).toHaveLength(255);
		expect(title).toBe(`n8n: ${'💶'.repeat(222)} / Firefly III Trigger (wf1)`);
	});

	it('cuts the name of the workflow first, so two triggers of one workflow keep two titles', () => {
		const workflowName = 'x'.repeat(400);
		const first = titleOf({ workflowName, nodeName: 'On a transaction' });
		const second = titleOf({ workflowName, nodeName: 'On a budget' });
		expect(first).toHaveLength(255);
		expect(first.endsWith('x / On a transaction (wf1)')).toBe(true);
		expect(second.endsWith('x / On a budget (wf1)')).toBe(true);
	});

	it('cuts the name of the node as well when it is too long alone', () => {
		const title = titleOf({ nodeName: 'n'.repeat(300), isTest: true });
		expect(title).toBe(`n8n: ${'n'.repeat(238)} (wf1, test)`);
		expect(title).toHaveLength(255);
	});
});

describe('delete', () => {
	const DELETE = 'DELETE https://firefly.test/api/v1/webhooks/4';
	const both = () =>
		stored({
			[WEBHOOK_URL]: { id: '4', secret: 'secret-of-4' },
			[TEST_WEBHOOK_URL]: { id: '9', secret: 'secret-of-9', test: true },
		});
	const testOnly = stored({ [TEST_WEBHOOK_URL]: { id: '9', secret: 'secret-of-9', test: true } });
	const listening = webhook('9', { url: TEST_WEBHOOK_URL, title: TEST_TITLE });
	const gone = (): FakeReply => ({ statusCode: 204, body: '' });

	/** n8n runs `delete` in the mode `internal`, for the production and for the test address. */
	const deleting = (setup: FakeHookSetup) =>
		fakeHook({ mode: 'internal', staticData: both(), ...setup });

	it('deletes the webhook of its address, once the list has it there, and forgets it', async () => {
		const { context, requests, staticData, warnings } = deleting({
			reply: ({ options }) => (options.method === 'GET' ? list(webhook('4'), listening) : gone()),
		});
		expect(await remove.call(context)).toBe(true);
		expect(sentBy(requests)).toEqual([LIST, DELETE]);
		expect(staticData).toEqual(testOnly);
		expect(warnings).toEqual([]);
	});

	it('deletes the test webhook and leaves the production one alone', async () => {
		const { context, requests, staticData } = deleting({
			isTest: true,
			reply: ({ options }) => (options.method === 'GET' ? list(webhook('4'), listening) : gone()),
		});
		expect(await remove.call(context)).toBe(true);
		expect(sentBy(requests)).toEqual([LIST, 'DELETE https://firefly.test/api/v1/webhooks/9']);
		expect(staticData).toEqual(stored({ [WEBHOOK_URL]: { id: '4', secret: 'secret-of-4' } }));
	});

	it('sends nothing when it stored no webhook', async () => {
		const { context, requests } = deleting({ staticData: testOnly });
		expect(await remove.call(context)).toBe(true);
		expect(requests).toEqual([]);
	});

	it('forgets a webhook that is gone already, without a delete', async () => {
		const { context, requests, staticData, warnings } = deleting({ reply: serving(listening) });
		expect(await remove.call(context)).toBe(true);
		expect(sentBy(requests)).toEqual([LIST]);
		expect(staticData).toEqual(testOnly);
		expect(warnings).toEqual([]);
	});

	it.each<[string, IDataObject]>([
		['that was pointed at another address', webhook('4', { url: 'https://other.test/hook' })],
		[
			'of another server or user that happens to have the ID the node stored',
			webhook('4', { url: 'https://n8n.other.test/webhook/xyz/webhook', title: 'Not of n8n' }),
		],
	])('leaves a webhook alone %s, and forgets it', async (_name, theirs) => {
		const { context, requests, staticData } = deleting({ reply: serving(theirs, listening) });
		expect(await remove.call(context)).toBe(true);
		expect(sentBy(requests)).toEqual([LIST]);
		expect(staticData).toEqual(testOnly);
	});

	it.each<[string, (request: SentRequest) => FakeReply, string[], string]>([
		[
			'webhooks are turned off, which answers 404 as a webhook that is gone does',
			() => {
				throw httpError(404, { message: 'Resource not found', exception: 'NotFoundHttpException' });
			},
			[LIST],
			'Firefly III has no webhooks (HTTP 404): they are probably turned off',
		],
		[
			'the token no longer works',
			() => {
				throw httpError(401, { message: 'Unauthenticated.' });
			},
			[LIST],
			'Firefly III rejected the credentials (HTTP 401)',
		],
		[
			'the delete itself fails',
			({ options }) => {
				if (options.method === 'GET') return list(webhook('4'), listening);
				throw httpError(500, { message: 'Internal Firefly III Exception' });
			},
			[LIST, DELETE],
			'Internal Firefly III Exception',
		],
	])(
		'says no without failing, and keeps the entry, when %s',
		async (_name, reply, sent, reason) => {
			const { context, requests, staticData, warnings } = deleting({ reply });
			// A failure that is thrown would leave the address with n8n, and the workflow would go on starting.
			expect(await remove.call(context)).toBe(false);
			expect(sentBy(requests)).toEqual(sent);
			expect(staticData).toEqual(both());
			expect(warnings).toEqual([
				`Firefly III Trigger: the webhook 4 could not be deleted in Firefly III and is still there. ${reason}`,
			]);
			expect(warnings.join()).not.toContain('secret-of-4');
			expect(warnings.join()).not.toContain('firefly.test');
		},
	);
});

// --- The output --------------------------------------------------------------

const simplified = (message: CapturedMessage, splitOut = false) =>
	shapeMessage(parsed(message), { output: 'simplified', splitOut });

describe('output', () => {
	it('gives a transaction with its splits, as the action node does', () => {
		const [item, ...rest] = simplified(messages.transactionStored);
		expect(rest).toEqual([]);
		expect(Object.keys(item)).toEqual([
			'id',
			'created_at',
			'updated_at',
			'user',
			'transactions',
			'event',
			'messageId',
		]);
		expect(item).toMatchObject({
			// The message has a number here. The API, and so the action node, has text.
			id: '3',
			event: 'STORE_TRANSACTION',
			messageId: 'ab63f777-844d-4e3c-b054-fc5f5334bd78',
		});
		const [split] = item.transactions as IDataObject[];
		expect(split).toMatchObject({
			transaction_journal_id: '4',
			type: 'withdrawal',
			amount: '12.50',
			description: 'Explore one / café "x"',
			currency_symbol: '€',
			source_id: '3',
			destination_name: 'Explore shop',
			tags: [],
		});
		// No key that is null, at any depth, and no links.
		expect(JSON.stringify(item)).not.toContain('null');
		expect(item).not.toHaveProperty('links');
		expect(item).not.toHaveProperty('group_title');
		expect(split).not.toHaveProperty('notes');
		// Where the API has null for a split without budget, category, bill or
		// foreign currency, a message has an empty text. Neither is an ID.
		const sent = (parsed(messages.transactionStored).content as IDataObject)
			.transactions as IDataObject[];
		for (const key of ['bill_id', 'budget_id', 'category_id', 'foreign_currency_id']) {
			expect(sent[0][key], key).toBe('');
			expect(split, key).not.toHaveProperty(key);
		}
		expect(JSON.stringify(simplified(messages.twoSplitsStored, true))).not.toContain('_id":""');
	});

	it('gives one item for a transaction with two splits', () => {
		const items = simplified(messages.twoSplitsStored);
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({ group_title: 'Explore two', event: 'STORE_TRANSACTION' });
		expect(
			(items[0].transactions as IDataObject[]).map((split) => [split.description, split.amount]),
		).toEqual([
			['Explore two a', '1.00'],
			['Explore two b', '2.00'],
		]);
	});

	it('gives one item per split when the splits are split out', () => {
		const items = simplified(messages.twoSplitsStored, true);
		expect(items.map((item) => item.description)).toEqual(['Explore two a', 'Explore two b']);
		for (const item of items) {
			expect(item).toMatchObject({
				transaction_id: '4',
				group_title: 'Explore two',
				type: 'withdrawal',
				event: 'STORE_TRANSACTION',
				messageId: parsed(messages.twoSplitsStored).uuid,
			});
			expect(item).not.toHaveProperty('transactions');
			expect(item).not.toHaveProperty('id');
		}
		expect(items[0].transaction_journal_id).not.toBe(items[1].transaction_journal_id);
	});

	it('gives a deleted transaction of a newer version without its splits', () => {
		expect(simplified(messages.transactionDeleted)).toEqual([
			{
				id: '3',
				created_at: '2026-12-11T16:09:51+00:00',
				updated_at: '2026-12-11T16:09:56+00:00',
				user: 1,
				transactions: [],
				event: 'DESTROY_TRANSACTION',
				messageId: '7aed0c2c-3dd0-43a5-b7a8-54492a9a0a50',
			},
		]);
	});

	it('still gives one item for it when the splits are split out', () => {
		expect(simplified(messages.transactionDeleted, true)).toEqual([
			{
				transaction_id: '3',
				event: 'DESTROY_TRANSACTION',
				messageId: '7aed0c2c-3dd0-43a5-b7a8-54492a9a0a50',
			},
		]);
	});

	it('gives a deleted transaction of 6.4.0 with the splits it had', () => {
		const [item] = simplified(messages.transactionDeletedOld);
		expect(item.event).toBe('DESTROY_TRANSACTION');
		expect(item.transactions).toHaveLength(1);
	});

	it('gives a budget', () => {
		const [item, ...rest] = simplified(messages.budgetStored);
		expect(rest).toEqual([]);
		expect(item).toEqual({
			id: '2',
			created_at: '2026-12-11T16:09:59+00:00',
			updated_at: '2026-12-11T16:09:59+00:00',
			active: true,
			name: 'Explore budget 1797005399420',
			order: 1,
			object_has_currency_setting: false,
			primary_currency_id: '1',
			primary_currency_name: 'Euro',
			primary_currency_code: 'EUR',
			primary_currency_symbol: '€',
			primary_currency_decimal_places: 2,
			event: 'STORE_BUDGET',
			messageId: 'ca1fa09b-e398-4c32-bb3e-da7c63d6981d',
		});
	});

	it('gives a budget limit, which 6.4.0 sends when one is stored', () => {
		const [item] = simplified(messages.budgetLimitStored);
		expect(item).toMatchObject({
			id: '2',
			budget_id: '2',
			start: '2026-12-01T00:00:00+00:00',
			end: '2026-12-31T23:59:59+00:00',
			amount: '100',
			currency_code: 'EUR',
			event: 'STORE_UPDATE_BUDGET_LIMIT',
		});
		expect(item).not.toHaveProperty('links');
	});

	it('gives the budget, which newer versions send for the event of a limit', () => {
		const [item] = simplified(messages.budgetLimitDeleted);
		expect(item).toMatchObject({
			id: '2',
			name: 'Explore budget changed',
			event: 'STORE_UPDATE_BUDGET_LIMIT',
		});
		expect(item).not.toHaveProperty('budget_id');
	});

	it('is not misled by Split Out Splits when the record is not a transaction', () => {
		expect(simplified(messages.budgetStored, true)).toEqual(simplified(messages.budgetStored));
	});

	it('gives one item per account', () => {
		const items = simplified(messages.accounts);
		expect(items.map((item) => [item.id, item.name, item.type])).toEqual([
			['3', 'Explore checking 1797005368272', 'asset'],
			['2', 'Explore shop', 'expense'],
		]);
		for (const item of items) {
			expect(item).toMatchObject({
				event: 'STORE_TRANSACTION',
				messageId: '13ce3e87-4d37-452c-a3d7-ab29307b8ad7',
			});
			expect(item).not.toHaveProperty('links');
			expect(JSON.stringify(item)).not.toContain('null');
		}
	});

	it('gives the event alone when a deleted transaction has no accounts left', () => {
		expect(simplified(messages.accountsOfDeleted)).toEqual([
			{ event: 'DESTROY_TRANSACTION', messageId: 'd27cb744-6551-4422-bc95-3c06bf1f76cf' },
		]);
	});

	it('gives the event alone for a message without payload', () => {
		expect(simplified(messages.nothingOld)).toEqual([
			{ event: 'STORE_TRANSACTION', messageId: 'cb966667-8110-4b31-af24-79d3c9f8a2d7' },
		]);
	});

	it.each([messages.transactionStored, messages.accounts, messages.nothingNew])(
		'gives the message as it arrived when the output is raw',
		(message) => {
			const body = parsed(message);
			expect(shapeMessage(body, { output: 'raw', splitOut: true })).toEqual([body]);
		},
	);

	it('leaves the message itself as it arrived', () => {
		const body = parsed(messages.transactionStored);
		const before = JSON.stringify(body);
		shapeMessage(body, { output: 'simplified', splitOut: true });
		expect(JSON.stringify(body)).toBe(before);
	});
});

// --- Receiving a message -----------------------------------------------------

/** The time the captured transaction was signed at, and so the clock of these tests. */
const SIGNED_AT = 1797005391;

const SECRET = messages.transactionStored.secret;
const known = (secret = SECRET) => stored({ [WEBHOOK_URL]: { id: '4', secret } });

const delivery = (message: CapturedMessage, setup: FakeWebhookSetup = {}): FakeWebhookSetup => ({
	headers: { signature: message.signature, 'content-type': 'application/json' },
	rawBody: Buffer.from(message.body, 'utf8'),
	staticData: known(message.secret),
	...setup,
});

describe('receiving a message', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(SIGNED_AT * 1000 + 800);
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it('starts the workflow with a message Firefly III signed', async () => {
		const { context, answer } = fakeWebhook(delivery(messages.transactionStored));
		const result = await receive.call(context);
		// n8n answers 200 itself.
		expect(result.noWebhookResponse).toBeUndefined();
		expect(answer).toEqual({ ended: false });
		expect(result.workflowData).toHaveLength(1);
		expect(result.workflowData?.[0]).toHaveLength(1);
		expect(result.workflowData?.[0][0].json).toMatchObject({
			id: '3',
			event: 'STORE_TRANSACTION',
			messageId: 'ab63f777-844d-4e3c-b054-fc5f5334bd78',
		});
	});

	it('applies the options to what it gives the workflow', async () => {
		const raw = fakeWebhook(
			delivery(messages.transactionStored, { parameters: { options: { output: 'raw' } } }),
		);
		const rawResult = await receive.call(raw.context);
		expect(rawResult.workflowData?.[0].map((item) => item.json)).toEqual([
			parsed(messages.transactionStored),
		]);

		vi.setSystemTime(Number(/t=(\d+)/.exec(messages.twoSplitsStored.signature)?.[1]) * 1000);
		const split = fakeWebhook(
			delivery(messages.twoSplitsStored, { parameters: { options: { splitOut: true } } }),
		);
		const splitResult = await receive.call(split.context);
		expect(splitResult.workflowData?.[0].map((item) => item.json.description)).toEqual([
			'Explore two a',
			'Explore two b',
		]);
	});

	it('takes Split Out Splits as text from an expression, as the action node does', async () => {
		vi.setSystemTime(Number(/t=(\d+)/.exec(messages.twoSplitsStored.signature)?.[1]) * 1000);
		for (const [splitOut, count] of [
			['true', 2],
			['false', 1],
			['', 1],
		] as const) {
			const { context } = fakeWebhook(
				delivery(messages.twoSplitsStored, { parameters: { options: { splitOut } } }),
			);
			const result = await receive.call(context);
			expect(result.workflowData?.[0], splitOut).toHaveLength(count);
		}
	});

	it('never puts the secret into what it gives the workflow', async () => {
		for (const output of ['simplified', 'raw']) {
			const { context } = fakeWebhook(
				delivery(messages.transactionStored, { parameters: { options: { output } } }),
			);
			const result = await receive.call(context);
			expect(JSON.stringify(result)).not.toContain(SECRET);
		}
	});

	it.each<[string, FakeWebhookSetup]>([
		['no Signature header', { headers: {} }],
		['a header in another format', { headers: { signature: `sha256=${'a'.repeat(64)}` } }],
		['a signature made with another secret', { staticData: known('another-secret') }],
		['a body that was changed', { rawBody: Buffer.from('{"trigger":"STORE_TRANSACTION"}') }],
		['no webhook stored', { staticData: {} }],
		['an entry without a secret', { staticData: { webhooks: { [WEBHOOK_URL]: { id: '4' } } } }],
	])('answers 401 and starts nothing for %s', async (_name, wrong) => {
		const { context, answer } = fakeWebhook(delivery(messages.transactionStored, wrong));
		const result = await receive.call(context);
		expect(result).toEqual({ noWebhookResponse: true });
		expect(answer).toEqual({ status: 401, body: 'Signature check failed', ended: true });
	});

	it('answers 401 to a signature older than five minutes', async () => {
		vi.setSystemTime((SIGNED_AT + 301) * 1000);
		const { context, answer } = fakeWebhook(delivery(messages.transactionStored));
		expect(await receive.call(context)).toEqual({ noWebhookResponse: true });
		expect(answer).toEqual({ status: 401, body: 'Signature too old', ended: true });
	});

	it('answers 401 to a signature from more than five minutes ahead', async () => {
		vi.setSystemTime((SIGNED_AT - 301) * 1000);
		const { context, answer } = fakeWebhook(delivery(messages.transactionStored));
		expect(await receive.call(context)).toEqual({ noWebhookResponse: true });
		expect(answer.body).toBe('Signature too old');
	});

	it('accepts an older signature when Max Signature Age allows it or is 0', async () => {
		vi.setSystemTime((SIGNED_AT + 3600) * 1000);
		for (const maxSignatureAge of [3600, 0, '0']) {
			const { context, answer } = fakeWebhook(
				delivery(messages.transactionStored, { parameters: { options: { maxSignatureAge } } }),
			);
			const result = await receive.call(context);
			expect(result.workflowData?.[0], String(maxSignatureAge)).toHaveLength(1);
			expect(answer.status).toBeUndefined();
		}
	});

	it('still checks the signature itself when the age is not checked', async () => {
		const { context, answer } = fakeWebhook(
			delivery(messages.transactionStored, {
				parameters: { options: { maxSignatureAge: 0 } },
				staticData: known('another-secret'),
			}),
		);
		expect(await receive.call(context)).toEqual({ noWebhookResponse: true });
		expect(answer.status).toBe(401);
	});

	it('accepts at each address the secret of its own webhook only', async () => {
		// What a test listener works on: the production webhook of the active workflow, and its own.
		const signedBy = (webhook: 'production' | 'test') =>
			stored({
				[WEBHOOK_URL]: { id: '4', secret: webhook === 'production' ? SECRET : 'secret-of-4' },
				[TEST_WEBHOOK_URL]: {
					id: '9',
					secret: webhook === 'test' ? SECRET : 'secret-of-9',
					test: true,
				},
			});
		const at = async (isTest: boolean, staticData: IDataObject) => {
			const { context, answer } = fakeWebhook(
				delivery(messages.transactionStored, { staticData, isTest }),
			);
			const result = await receive.call(context);
			return result.workflowData === undefined ? answer.status : 'started';
		};
		expect(await at(false, signedBy('production'))).toBe('started');
		expect(await at(true, signedBy('test'))).toBe('started');
		expect(await at(true, signedBy('production'))).toBe(401);
		expect(await at(false, signedBy('test'))).toBe(401);
	});

	it('reads the body itself when n8n has not', async () => {
		const { context } = fakeWebhook(
			delivery(messages.transactionStored, {
				rawBody: undefined,
				unreadBody: Buffer.from(messages.transactionStored.body, 'utf8'),
			}),
		);
		expect((await receive.call(context)).workflowData).toHaveLength(1);
	});

	it('fails, where the user sees it, when n8n has no body as it arrived', async () => {
		const { context, answer } = fakeWebhook(
			delivery(messages.transactionStored, { rawBody: undefined }),
		);
		const error = await failure(receive.call(context));
		expect(error.message).toBe('n8n did not hand over the body of the request as it arrived');
		expect(answer.status).toBeUndefined();
	});

	it('refuses a wrong option only once the signature is right', async () => {
		const wrong = { parameters: { options: { maxSignatureAge: 'soon' } } };
		const forged = fakeWebhook(
			delivery(messages.transactionStored, { ...wrong, staticData: known('another-secret') }),
		);
		expect(await receive.call(forged.context)).toEqual({ noWebhookResponse: true });

		const genuine = fakeWebhook(delivery(messages.transactionStored, wrong));
		const error = await failure(receive.call(genuine.context));
		expect(error.message).toBe(
			'\'Max Signature Age\' must be a number of seconds, 0 or more, but got "soon"',
		);
	});

	it.each<[string, IDataObject, string]>([
		[
			'a negative age',
			{ maxSignatureAge: -1 },
			'\'Max Signature Age\' must be a number of seconds, 0 or more, but got "-1"',
		],
		[
			'an unknown output',
			{ output: 'xml' },
			'\'Output\' must be one of simplified, raw, but got "xml"',
		],
		[
			'a switch that is no switch',
			{ splitOut: 'yes' },
			'\'Split Out Splits\' must be true or false, but got "yes"',
		],
		[
			'a switch that is a number',
			{ splitOut: 1 },
			'\'Split Out Splits\' must be true or false, but got "1"',
		],
	])('refuses %s', async (_name, options, message) => {
		const { context } = fakeWebhook(
			delivery(messages.transactionStored, { parameters: { options } }),
		);
		expect((await failure(receive.call(context))).message).toBe(message);
	});

	it('answers 400 to a signed body that is no message', async () => {
		const rawBody = Buffer.from('[1, 2]');
		const digest = computeSignature(SECRET, String(SIGNED_AT), rawBody).toString('hex');
		const { context, answer } = fakeWebhook({
			headers: { signature: `t=${SIGNED_AT},v1=${digest}` },
			rawBody,
			staticData: known(),
		});
		expect(await receive.call(context)).toEqual({ noWebhookResponse: true });
		expect(answer).toEqual({
			status: 400,
			body: 'Body is not a Firefly III message',
			ended: true,
		});
	});
});
