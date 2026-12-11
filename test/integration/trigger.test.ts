import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { startMockServer } from '../support/mock-server.mjs';
import { runHook, runWebhook, triggerSubtitle } from '../support/n8n-harness.mjs';
import { openTrigger, signedRequest } from '../support/trigger.mjs';
import { messages } from '../support/webhook-messages';
import { webhookRoutes } from '../support/webhook-routes.mjs';

// The trigger node inside n8n-core's real hook and webhook contexts, against a
// mock server that keeps webhooks the way Firefly III does. What n8n's own
// server does around these calls (reading the body of a request, answering it,
// saving the static data) is played by `openTrigger`.

let server: Awaited<ReturnType<typeof startMockServer>>;
let firefly: ReturnType<typeof webhookRoutes>;

beforeAll(async () => {
	server = await startMockServer();
});
afterAll(async () => {
	await server.close();
});
beforeEach(() => {
	server.reset();
	firefly = webhookRoutes();
	server.setHandler(firefly.handler);
});

const PRODUCTION_URL = 'http://n8n.test/webhook/trigger-webhook-id/webhook';
const TEST_URL = 'http://n8n.test/webhook-test/trigger-webhook-id/webhook';
const TITLE = 'n8n: Test workflow / Firefly III Trigger (workflow)';
const STATIC_KEY = 'node:Firefly III Trigger';

const setup = (parameters: Record<string, unknown> = { events: ['STORE_TRANSACTION'] }) => ({
	credentials: { baseUrl: server.url, accessToken: 'tok' },
	parameters,
});

const sent = () => server.requests.map((request) => `${request.method} ${request.path}`);
const bodyOf = (index: number) =>
	JSON.parse(server.requests[index].body) as Record<string, unknown>;

/** A webhook Firefly III has: its ID and its attributes. */
interface StoredWebhook {
	id: string;
	[attribute: string]: unknown;
}

/** The webhooks Firefly III has now. */
const webhooks = (): StoredWebhook[] =>
	firefly.list().map((webhook) => ({
		...(webhook.attributes as Record<string, unknown>),
		id: String(webhook.id),
	}));

type StaticData = Record<
	string,
	{ webhooks?: Record<string, { id: string; secret: string; test?: true }> } | undefined
>;

/** What the node keeps about the webhook of an address. */
const entryOf = (staticData: unknown, url: string) =>
	(staticData as StaticData | undefined)?.[STATIC_KEY]?.webhooks?.[url];

const message = (trigger: string, content: unknown) => ({
	uuid: '3ec8991b-de1e-4e0b-a890-4623f9d4f5fc',
	user_id: 1,
	user_group_id: 1,
	trigger,
	response: 'RELEVANT',
	url: PRODUCTION_URL,
	version: 'v0',
	content,
});

const transaction = {
	id: 12,
	created_at: '2026-12-11T14:20:30+00:00',
	updated_at: '2026-12-11T14:20:30+00:00',
	user: 1,
	group_title: null,
	transactions: [
		{
			user: 1,
			transaction_journal_id: '15',
			type: 'withdrawal',
			amount: '12.50',
			description: 'Coffee / café "x"',
			currency_symbol: '€',
			notes: null,
		},
	],
	links: [{ rel: 'self', uri: '/transactions/12' }],
};

describe('Trigger: in the editor', () => {
	it('has a subtitle for a list of events, and for one event from an expression', () => {
		expect(triggerSubtitle(setup({ events: ['STORE_TRANSACTION', 'STORE_BUDGET'] }))).toBe(
			'STORE_TRANSACTION, STORE_BUDGET',
		);
		expect(triggerSubtitle(setup({ events: '={{ "ANY" }}' }))).toBe('ANY');
	});
});

describe('Trigger: activating a workflow', () => {
	it('creates an active webhook for the address n8n gives the node, and keeps its secret', async () => {
		const run = await runHook(setup(), 'checkExists');
		expect(run).toMatchObject({ result: false, url: PRODUCTION_URL, staticDataChanged: false });
		// Nothing stored, so nothing to ask Firefly III about.
		expect(sent()).toEqual([]);

		const created = await runHook(setup(), 'create');
		expect(created.error).toBeUndefined();
		expect(created.result).toBe(true);
		expect(sent()).toEqual(['GET /api/v1/webhooks', 'POST /api/v1/webhooks']);
		expect(bodyOf(1)).toEqual({
			title: TITLE,
			url: PRODUCTION_URL,
			active: true,
			triggers: ['STORE_TRANSACTION'],
			// The default of Payload, which n8n fills in.
			responses: ['RELEVANT'],
			deliveries: ['JSON'],
		});
		expect(server.requests[1].headers).toMatchObject({
			authorization: 'Bearer tok',
			'content-type': 'application/json',
		});

		const [webhook] = webhooks();
		expect(webhook).toMatchObject({ id: '1', active: true, url: PRODUCTION_URL });
		// n8n saves the static data only when it saw a change.
		expect(created.staticDataChanged).toBe(true);
		expect(entryOf(created.staticData, PRODUCTION_URL)).toEqual({
			id: '1',
			secret: webhook.secret,
		});
	});

	it('leaves the webhook alone when n8n starts again', async () => {
		const trigger = openTrigger(setup());
		expect(await trigger.activate()).toEqual({ url: PRODUCTION_URL, created: true });
		server.requests.length = 0;

		expect(await trigger.activate()).toEqual({ url: PRODUCTION_URL, created: false });
		expect(sent()).toEqual(['GET /api/v1/webhooks']);
		expect(webhooks()).toHaveLength(1);
	});

	it('updates the webhook in place when the events or the payload changed', async () => {
		const before = openTrigger(setup());
		await before.activate();
		const [{ secret }] = webhooks();
		server.requests.length = 0;

		const after = openTrigger({
			...setup({ events: ['STORE_BUDGET', 'UPDATE_BUDGET'], payload: 'NONE' }),
			staticData: before.staticData,
		});
		expect((await after.activate()).created).toBe(true);
		expect(sent()).toEqual([
			'GET /api/v1/webhooks',
			'GET /api/v1/webhooks',
			'PUT /api/v1/webhooks/1',
		]);
		expect(webhooks()).toEqual([
			{
				id: '1',
				active: true,
				title: TITLE,
				secret,
				url: PRODUCTION_URL,
				triggers: ['STORE_BUDGET', 'UPDATE_BUDGET'],
				responses: ['NONE'],
				deliveries: ['JSON'],
			},
		]);
		expect(entryOf(after.staticData, PRODUCTION_URL)).toEqual({ id: '1', secret });
	});

	it('turns a webhook back on that was deactivated in Firefly III', async () => {
		const trigger = openTrigger(setup());
		await trigger.activate();
		firefly.change('1', { active: false });

		expect((await trigger.activate()).created).toBe(true);
		expect(webhooks()).toMatchObject([{ id: '1', active: true }]);
	});

	it('creates a new webhook when the old one was deleted in Firefly III', async () => {
		const trigger = openTrigger(setup());
		await trigger.activate();
		firefly.remove('1');

		expect((await trigger.activate()).created).toBe(true);
		const [webhook, ...others] = webhooks();
		expect(others).toEqual([]);
		expect(webhook).toMatchObject({ id: '2', url: PRODUCTION_URL, title: TITLE });
		expect(entryOf(trigger.staticData, PRODUCTION_URL)).toEqual({
			id: '2',
			secret: webhook.secret,
		});
	});

	it('adopts its webhook when the static data was lost', async () => {
		const trigger = openTrigger(setup());
		await trigger.activate();
		trigger.forget();
		server.requests.length = 0;

		// A second webhook with the same title would be refused with 422.
		expect((await trigger.activate()).created).toBe(true);
		expect(sent()).toEqual(['GET /api/v1/webhooks', 'PUT /api/v1/webhooks/1']);
		const [webhook, ...others] = webhooks();
		expect(others).toEqual([]);
		expect(entryOf(trigger.staticData, PRODUCTION_URL)).toEqual({
			id: '1',
			secret: webhook.secret,
		});
	});

	it('stops when n8n has moved, instead of taking or copying the webhook of the old address', async () => {
		const before = openTrigger(setup());
		await before.activate();
		const [old] = webhooks();

		const moved = openTrigger({
			...setup(),
			staticData: before.staticData,
			webhookBaseUrl: 'https://new.n8n.test/webhook',
		});
		await expect(moved.activate()).rejects.toThrow(
			`Firefly III already has a webhook with the title "${TITLE}", which sends to another address`,
		);
		// The same workflow may still run where it was: its webhook is as it was.
		expect(webhooks()).toEqual([old]);
		expect(sent().filter((request) => !request.startsWith('GET'))).toEqual([
			'POST /api/v1/webhooks',
		]);

		// Once the old webhook is deleted in Firefly III, the workflow gets a new
		// one, and what it knew of the old one is forgotten.
		firefly.remove(old.id);
		expect(await moved.activate()).toEqual({
			url: 'https://new.n8n.test/webhook/trigger-webhook-id/webhook',
			created: true,
		});
		expect(entryOf(moved.staticData, PRODUCTION_URL)).toBeUndefined();
		expect(webhooks()).toMatchObject([{ id: '2', title: TITLE }]);
	});

	it('no longer accepts the secret of the old address once a renamed workflow has a webhook of its own', async () => {
		const before = openTrigger(setup());
		await before.activate();
		const [old] = webhooks();

		// A copy of n8n at another address, where the workflow was renamed as the error advises.
		const copy = openTrigger({
			...setup(),
			staticData: before.staticData,
			webhookBaseUrl: 'https://new.n8n.test/webhook',
			workflowName: 'Renamed workflow',
		});
		const { url } = await copy.activate();
		expect(webhooks()).toMatchObject([old, { id: '2', url }]);
		// It knows its own webhook only. The other one is left to the n8n it belongs to.
		expect(entryOf(copy.staticData, PRODUCTION_URL)).toBeUndefined();
		expect(entryOf(copy.staticData, url)?.id).toBe('2');

		const body = message('STORE_TRANSACTION', transaction);
		const forOld = await copy.receive(signedRequest(String(old.secret), body));
		expect(forOld.response).toEqual({ status: 401, body: 'Signature check failed' });
		const own = await copy.receive(signedRequest(String(webhooks()[1].secret), body));
		expect(own.items).toHaveLength(1);

		await copy.deactivate();
		expect(webhooks()).toEqual([old]);
	});

	it('uses the webhook again that a failed activation left in Firefly III', async () => {
		// The server stores the webhook, and its answer is of no use.
		server.setHandler((request) =>
			request.method === 'POST' && firefly.handler(request) !== undefined
				? { body: { data: { type: 'webhooks', id: '1', attributes: {} } } }
				: firefly.handler(request),
		);
		const trigger = openTrigger(setup());
		await expect(trigger.activate()).rejects.toThrow(
			'Firefly III did not return the webhook it saved',
		);
		// n8n clears the workflow with what it had saved, which is nothing.
		expect(sent()).toEqual(['GET /api/v1/webhooks', 'POST /api/v1/webhooks']);
		expect(trigger.staticData).toEqual({});
		expect(webhooks()).toHaveLength(1);

		server.setHandler(firefly.handler);
		server.requests.length = 0;
		expect((await trigger.activate()).created).toBe(true);
		expect(sent()).toEqual(['GET /api/v1/webhooks', 'PUT /api/v1/webhooks/1']);
		const [webhook, ...others] = webhooks();
		expect(others).toEqual([]);
		expect(entryOf(trigger.staticData, PRODUCTION_URL)).toEqual({
			id: '1',
			secret: webhook.secret,
		});
	});

	it('loses its webhook when an update fails, as n8n clears a workflow that could not be activated', async () => {
		const trigger = openTrigger(setup());
		await trigger.activate();

		const changed = openTrigger({
			...setup({ events: ['STORE_BUDGET'] }),
			staticData: trigger.staticData,
		});
		server.setHandler((request) =>
			request.method === 'PUT'
				? { status: 500, body: { message: 'Internal Firefly III Exception' } }
				: firefly.handler(request),
		);
		server.requests.length = 0;
		await expect(changed.activate()).rejects.toThrow('Internal Firefly III Exception');
		// `checkExists`, `create` with its update, then `delete` with what n8n had saved.
		expect(sent()).toEqual([
			'GET /api/v1/webhooks',
			'GET /api/v1/webhooks',
			'PUT /api/v1/webhooks/1',
			'GET /api/v1/webhooks',
			'DELETE /api/v1/webhooks/1',
		]);
		expect(webhooks()).toEqual([]);
		expect(entryOf(changed.staticData, PRODUCTION_URL)).toBeUndefined();

		server.setHandler(firefly.handler);
		expect((await changed.activate()).created).toBe(true);
		expect(webhooks()).toMatchObject([{ id: '2', triggers: ['STORE_BUDGET'] }]);
	});

	it('leaves the webhooks of other workflows and of the user alone', async () => {
		const byHand = firefly.add({ title: 'Mine', url: 'https://example.com/hook' });
		const trigger = openTrigger(setup());
		await trigger.activate();
		await trigger.deactivate();
		expect(webhooks()).toMatchObject([{ id: byHand, title: 'Mine' }]);
	});

	it('finds its webhook on a later page of the list', async () => {
		for (let index = 0; index < 120; index++) {
			firefly.add({ title: `Other ${index}`, url: `https://example.com/hook/${index}` });
		}
		const trigger = openTrigger(setup());
		await trigger.activate();
		server.requests.length = 0;

		expect((await trigger.activate()).created).toBe(false);
		expect(server.requests.map((request) => request.query)).toEqual([
			'limit=100&page=1',
			'limit=100&page=2',
		]);
	});

	it('sends the token of the OAuth2 credential', async () => {
		const run = await runHook(
			{
				authentication: 'oAuth2',
				credentials: {
					baseUrl: server.url,
					clientId: '7',
					clientSecret: 'client-secret',
					authUrl: `${server.url}/oauth/authorize`,
					accessTokenUrl: `${server.url}/oauth/token`,
					grantType: 'pkce',
					authentication: 'header',
					oauthTokenData: { token_type: 'Bearer', access_token: 'oauth-token' },
				},
				parameters: { events: ['ANY'] },
			},
			'create',
		);
		expect(run.error).toBeUndefined();
		expect(server.requests.map((request) => request.headers.authorization)).toEqual([
			'Bearer oauth-token',
			'Bearer oauth-token',
		]);
	});
});

describe('Trigger: what stops an activation', () => {
	it('asks for an event when none was chosen', async () => {
		// The default of Events is an empty list, which n8n fills in.
		const run = await runHook(setup({}), 'create');
		expect(run.error).toMatchObject({
			name: 'NodeOperationError',
			message: "'Events' is required",
		});
		expect(sent()).toEqual([]);
	});

	it.each([
		[{ events: ['ANY', 'STORE_TRANSACTION'] }, 'Any Event cannot be combined with another event'],
		[
			{ events: ['STORE_TRANSACTION', 'STORE_BUDGET'], payload: 'ACCOUNTS' },
			'The payload Accounts of the Transaction cannot be combined with Budget Created',
		],
	])('refuses a combination Firefly III would refuse: %j', async (parameters, message) => {
		const run = await runHook(setup(parameters), 'create');
		expect(run.error?.message).toBe(message);
		expect(sent()).toEqual([]);
		expect(webhooks()).toEqual([]);
	});

	it('says that webhooks may be turned off when the server has none', async () => {
		firefly.setEnabled(false);
		const run = await runHook(setup(), 'create');
		expect(run.error).toMatchObject({
			name: 'NodeApiError',
			httpCode: '404',
			message: 'Firefly III has no webhooks (HTTP 404): they are probably turned off',
		});
		expect(run.error?.description).toContain('Firefly III has no webhooks (HTTP 404)');
		expect(run.error?.description).toContain('ALLOW_WEBHOOKS=true');
		expect(run.staticDataChanged).toBe(false);
	});

	it('passes on what Firefly III says about the address', async () => {
		server.setHandler((request) =>
			request.method === 'POST'
				? {
						status: 422,
						body: {
							message: 'The URL must point to a valid IP address.',
							errors: { url: ['The URL must point to a valid IP address.'] },
						},
					}
				: firefly.handler(request),
		);
		const run = await runHook(setup(), 'create');
		expect(run.error?.message).toBe(
			"Firefly III rejected the data: 'url': The URL must point to a valid IP address.",
		);
		expect(run.staticDataChanged).toBe(false);
	});

	it('fails on a token Firefly III does not take', async () => {
		server.setHandler(() => ({ status: 401, body: { message: 'Unauthenticated.' } }));
		const run = await runHook(setup(), 'create');
		expect(run.error).toMatchObject({
			httpCode: '401',
			message: 'Firefly III rejected the credentials (HTTP 401)',
		});
	});
});

describe('Trigger: deactivating a workflow', () => {
	it('deletes the webhook, once the list has it at the address of the workflow, and forgets it', async () => {
		const trigger = openTrigger(setup());
		await trigger.activate();
		server.requests.length = 0;

		expect(await trigger.deactivate()).toEqual({ result: true });
		expect(sent()).toEqual(['GET /api/v1/webhooks', 'DELETE /api/v1/webhooks/1']);
		expect(webhooks()).toEqual([]);
		expect(entryOf(trigger.staticData, PRODUCTION_URL)).toBeUndefined();
	});

	it('sends nothing for a workflow that has no webhook', async () => {
		const run = await runHook(setup(), 'delete');
		expect(run).toMatchObject({ result: true, staticDataChanged: false });
		expect(sent()).toEqual([]);
	});

	it.each(['6.4.0', '6.7.17'] as const)(
		'forgets a webhook that is gone from Firefly III %s, without a delete',
		async (version) => {
			firefly = webhookRoutes({ version });
			server.setHandler(firefly.handler);
			const trigger = openTrigger(setup());
			await trigger.activate();
			firefly.remove('1');
			server.requests.length = 0;

			expect(await trigger.deactivate()).toEqual({ result: true });
			// No request for the ID, which the two versions answer differently.
			expect(sent()).toEqual(['GET /api/v1/webhooks']);
			expect(entryOf(trigger.staticData, PRODUCTION_URL)).toBeUndefined();
		},
	);

	it('leaves a webhook alone that was pointed at another address in Firefly III', async () => {
		const trigger = openTrigger(setup());
		await trigger.activate();
		firefly.change('1', { url: 'https://other.example/hook' });
		server.requests.length = 0;

		expect(await trigger.deactivate()).toEqual({ result: true });
		expect(sent()).toEqual(['GET /api/v1/webhooks']);
		expect(webhooks()).toMatchObject([{ id: '1', url: 'https://other.example/hook' }]);
		expect(entryOf(trigger.staticData, PRODUCTION_URL)).toBeUndefined();
	});

	it('leaves the webhook of another server alone, which has the ID the node stored', async () => {
		const trigger = openTrigger(setup());
		await trigger.activate();

		// The credential now leads to another Firefly III, where 1 is somebody's own webhook.
		firefly = webhookRoutes();
		server.setHandler(firefly.handler);
		firefly.add({ title: 'Theirs', url: 'https://example.com/hook' });
		server.requests.length = 0;

		expect(await trigger.deactivate()).toEqual({ result: true });
		expect(sent()).toEqual(['GET /api/v1/webhooks']);
		expect(webhooks()).toMatchObject([{ id: '1', title: 'Theirs' }]);
		expect(entryOf(trigger.staticData, PRODUCTION_URL)).toBeUndefined();
	});

	it('does not take webhooks that are turned off for a webhook that is gone', async () => {
		const trigger = openTrigger(setup());
		await trigger.activate();
		const saved = trigger.staticData;
		firefly.setEnabled(false);
		server.requests.length = 0;

		// Not a failure for n8n, which would keep the address of the webhook as its own.
		expect(await trigger.deactivate()).toEqual({ result: false });
		expect(sent()).toEqual(['GET /api/v1/webhooks']);
		expect(trigger.staticData).toEqual(saved);

		// The webhook is still there when webhooks are turned on again, and the
		// next activation finds it as it is.
		firefly.setEnabled(true);
		expect(webhooks()).toHaveLength(1);
		expect((await trigger.activate()).created).toBe(false);
		expect(await trigger.deactivate()).toEqual({ result: true });
		expect(webhooks()).toEqual([]);
	});

	it('says no, and keeps what it knows, when the token no longer works', async () => {
		const trigger = openTrigger(setup());
		await trigger.activate();
		server.setHandler(() => ({ status: 401, body: { message: 'Unauthenticated.' } }));

		const run = await runHook({ ...setup(), staticData: trigger.staticData }, 'delete');
		expect(run.error).toBeUndefined();
		expect(run.result).toBe(false);
		expect(run.staticDataChanged).toBe(false);
		expect(entryOf(run.staticData, PRODUCTION_URL)?.id).toBe('1');
	});
});

describe('Trigger: listening for a test event', () => {
	it('keeps a second webhook for the test address, with a title and a secret of its own', async () => {
		const trigger = openTrigger(setup());
		expect(await trigger.listen()).toEqual({ url: TEST_URL, created: true });
		expect(webhooks()).toMatchObject([
			{
				id: '1',
				url: TEST_URL,
				title: 'n8n: Test workflow / Firefly III Trigger (workflow, test)',
			},
		]);
		// n8n keeps this for the listener only. Nothing is saved for the workflow.
		expect(trigger.staticData).toEqual({});
		expect(entryOf(trigger.testStaticData, TEST_URL)?.id).toBe('1');

		await trigger.stopListening();
		expect(webhooks()).toEqual([]);
	});

	it('does not lose the production webhook of an active workflow', async () => {
		const trigger = openTrigger(setup());
		await trigger.activate();
		const production = entryOf(trigger.staticData, PRODUCTION_URL);
		expect(production?.id).toBe('1');

		await trigger.listen();
		// Both webhooks exist side by side, and the listener knows both.
		expect(webhooks().map((webhook) => [webhook.id, webhook.url])).toEqual([
			['1', PRODUCTION_URL],
			['2', TEST_URL],
		]);
		expect(entryOf(trigger.testStaticData, PRODUCTION_URL)).toEqual(production);
		const test = entryOf(trigger.testStaticData, TEST_URL);
		expect(test?.id).toBe('2');
		expect(test?.secret).not.toBe(production?.secret);

		// A message of the test webhook starts the test run. One of the production
		// webhook does not: each address takes the secret of its own webhook only.
		const body = message('STORE_TRANSACTION', transaction);
		const crossed = await trigger.receive(signedRequest(production?.secret ?? '', body), {
			isTest: true,
		});
		expect(crossed.response).toEqual({ status: 401, body: 'Signature check failed' });
		const testRun = await trigger.receive(signedRequest(test?.secret ?? '', body), {
			isTest: true,
		});
		expect(testRun.items).toHaveLength(1);

		await trigger.stopListening();
		expect(webhooks().map((webhook) => webhook.id)).toEqual(['1']);

		// The production webhook is still known: its next message is accepted.
		expect(entryOf(trigger.staticData, PRODUCTION_URL)).toEqual(production);
		const run = await trigger.receive(signedRequest(production?.secret ?? '', body));
		expect(run.response).toBeUndefined();
		expect(run.items).toHaveLength(1);

		// And the next start of n8n finds it as it is.
		expect((await trigger.activate()).created).toBe(false);
	});

	it('listens again after a listener that was never stopped', async () => {
		const trigger = openTrigger(setup());
		await trigger.listen();
		// n8n lost the listener, and with it what the node stored.
		const again = openTrigger(setup());
		expect((await again.listen()).created).toBe(true);
		expect(webhooks()).toHaveLength(1);
		const [webhook] = webhooks();
		expect(entryOf(again.testStaticData, TEST_URL)).toEqual({
			id: '1',
			secret: webhook.secret,
			test: true,
		});
	});
});

describe('Trigger: a request to the webhook', () => {
	/** An active workflow, and the secret Firefly III signs its messages with. */
	async function active(parameters?: Record<string, unknown>) {
		const trigger = openTrigger(setup(parameters));
		await trigger.activate();
		const [{ secret }] = webhooks();
		return { trigger, secret: String(secret) };
	}

	it('starts the workflow with the record of a signed message', async () => {
		const { trigger, secret } = await active();
		const run = await trigger.receive(
			signedRequest(secret, message('STORE_TRANSACTION', transaction)),
		);
		expect(run.error).toBeUndefined();
		// The node leaves the answer to n8n, which says 200.
		expect(run.response).toBeUndefined();
		expect(run.items).toEqual([
			{
				id: '12',
				created_at: '2026-12-11T14:20:30+00:00',
				updated_at: '2026-12-11T14:20:30+00:00',
				user: 1,
				transactions: [
					{
						user: 1,
						transaction_journal_id: '15',
						type: 'withdrawal',
						amount: '12.50',
						description: 'Coffee / café "x"',
						currency_symbol: '€',
					},
				],
				event: 'STORE_TRANSACTION',
				messageId: '3ec8991b-de1e-4e0b-a890-4623f9d4f5fc',
			},
		]);
	});

	it('accepts a message exactly as a real server sent it', async () => {
		const captured = messages.transactionStored;
		const trigger = openTrigger({
			...setup({ events: ['STORE_TRANSACTION'], options: { maxSignatureAge: 0 } }),
			staticData: {
				[STATIC_KEY]: { webhooks: { [PRODUCTION_URL]: { id: '5', secret: captured.secret } } },
			},
		});
		const run = await trigger.receive({
			headers: { Signature: captured.signature, 'Content-Type': 'application/json' },
			rawBody: captured.body,
		});
		expect(run.response).toBeUndefined();
		expect(run.items).toMatchObject([{ id: '3', event: 'STORE_TRANSACTION' }]);
	});

	it('answers 401 to a signature made with another secret, and starts nothing', async () => {
		const { trigger } = await active();
		const run = await trigger.receive(
			signedRequest('not-the-secret-of-the-webhook', message('STORE_TRANSACTION', transaction)),
		);
		expect(run.items).toBeUndefined();
		expect(run.response).toEqual({ status: 401, body: 'Signature check failed' });
	});

	it('answers 401 to a body that was changed after it was signed', async () => {
		const { trigger, secret } = await active();
		const request = signedRequest(secret, message('STORE_TRANSACTION', transaction));
		const changed = Buffer.from(request.rawBody.toString('utf8').replace('12.50', '99.50'));
		const run = await trigger.receive({ headers: request.headers, rawBody: changed });
		expect(run.items).toBeUndefined();
		expect(run.response).toEqual({ status: 401, body: 'Signature check failed' });
	});

	it('answers 401 to a request without a signature, and to one for a workflow without webhook', async () => {
		const { trigger, secret } = await active();
		const unsigned = await trigger.receive({ rawBody: '{}' });
		expect(unsigned.response).toEqual({ status: 401, body: 'Signature check failed' });

		const inactive = await runWebhook(
			setup(),
			signedRequest(secret, message('STORE_TRANSACTION', transaction)),
		);
		expect(inactive.items).toBeUndefined();
		expect(inactive.response).toEqual({ status: 401, body: 'Signature check failed' });
	});

	it('answers 401 to a message signed more than five minutes ago, unless the option allows it', async () => {
		const { trigger, secret } = await active();
		// A whole second more than the limit, whatever part of a second has gone by.
		const tenMinutesAgo = Math.floor(Date.now() / 1000) - 600;
		const request = signedRequest(secret, message('STORE_TRANSACTION', transaction), tenMinutesAgo);
		const run = await trigger.receive(request);
		expect(run.items).toBeUndefined();
		expect(run.response).toEqual({ status: 401, body: 'Signature too old' });

		for (const maxSignatureAge of [900, 0]) {
			const patient = openTrigger({
				...setup({ events: ['STORE_TRANSACTION'], options: { maxSignatureAge } }),
				staticData: trigger.staticData,
			});
			expect((await patient.receive(request)).items, String(maxSignatureAge)).toHaveLength(1);
		}
	});

	it('returns one item per split when the splits are split out', async () => {
		const { trigger, secret } = await active({
			events: ['STORE_TRANSACTION'],
			options: { splitOut: true },
		});
		const second = { ...transaction.transactions[0], transaction_journal_id: '16' };
		const group = {
			...transaction,
			group_title: 'Two',
			transactions: [transaction.transactions[0], second],
		};
		const run = await trigger.receive(signedRequest(secret, message('UPDATE_TRANSACTION', group)));
		expect(run.items).toMatchObject([
			{ transaction_id: '12', group_title: 'Two', transaction_journal_id: '15' },
			{ transaction_id: '12', group_title: 'Two', transaction_journal_id: '16' },
		]);
	});

	it('returns the message as it arrived when the output is raw', async () => {
		const { trigger, secret } = await active({
			events: ['STORE_TRANSACTION'],
			options: { output: 'raw' },
		});
		const body = message('STORE_TRANSACTION', transaction);
		const run = await trigger.receive(signedRequest(secret, body));
		expect(run.items).toEqual([body]);
	});

	it('returns one item per account, and the event alone for a message without payload', async () => {
		const { trigger, secret } = await active({
			events: ['STORE_TRANSACTION'],
			payload: 'ACCOUNTS',
		});
		const accounts = [
			{ id: '1', name: 'Checking', type: 'asset', iban: null },
			{ id: '2', name: 'Shop', type: 'expense', iban: null },
		];
		const two = await trigger.receive(
			signedRequest(secret, { ...message('STORE_TRANSACTION', accounts), response: 'ACCOUNTS' }),
		);
		const tail = {
			event: 'STORE_TRANSACTION',
			messageId: '3ec8991b-de1e-4e0b-a890-4623f9d4f5fc',
		};
		expect(two.items).toEqual([
			{ id: '1', name: 'Checking', type: 'asset', ...tail },
			{ id: '2', name: 'Shop', type: 'expense', ...tail },
		]);

		const none = await trigger.receive(
			signedRequest(secret, { ...message('STORE_TRANSACTION', []), response: 'NONE' }),
		);
		expect(none.items).toEqual([tail]);
	});

	it('keeps the secret out of everything it returns', async () => {
		const { trigger, secret } = await active({
			events: ['STORE_TRANSACTION'],
			options: { output: 'raw' },
		});
		const accepted = await trigger.receive(
			signedRequest(secret, message('STORE_TRANSACTION', transaction)),
		);
		const refused = await trigger.receive(
			signedRequest('another', message('STORE_TRANSACTION', transaction)),
		);
		expect(JSON.stringify([accepted, refused])).not.toContain(secret);
	});
});
