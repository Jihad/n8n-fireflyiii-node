import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { openTrigger } from '../support/trigger.mjs';
import { connect, servers } from './support.mjs';
import { sendWaitingMessages, startListener } from './webhook-listener.mjs';
import type { Delivery } from './webhook-listener.mjs';

// The trigger node against real servers. The node runs inside n8n-core; a
// listener on this machine plays n8n's HTTP server, and Firefly III in its
// container sends its webhook messages to it. Every expectation here was seen
// on Firefly III 6.4.0 and 6.7.17; where the two differ, the test says so.
//
// The live test files share the servers: every name here starts with "Hook ".
// A delivery is always looked for by the record it is about, so that what
// another file leaves behind is passed over. One event of Firefly III sends
// at most five waiting messages, of all webhooks together, so no more than
// three webhooks are active here at any time.

type Json = Record<string, unknown>;

describe.each(servers)('Trigger on Firefly III $version', (server) => {
	const firefly = connect(server);
	const old = server.version.startsWith('6.4.');
	const flush = () => sendWaitingMessages(server);

	let listener: Awaited<ReturnType<typeof startListener>>;
	let asset: string;

	/** The webhooks Firefly III has now that send to this listener. */
	async function hooks(): Promise<Array<Json & { id: string }>> {
		const reply = await firefly.api('GET', 'webhooks?limit=100');
		const { data } = reply.json as { data: Array<{ id: string; attributes: Json }> };
		return data
			.map((webhook) => ({ ...webhook.attributes, id: webhook.id }))
			.filter((webhook) => String((webhook as Json).url).startsWith(listener.url));
	}

	/**
	 * A workflow with the trigger node, whose webhook addresses lead to the
	 * listener. Each has a name of its own: the title of a webhook is unique.
	 */
	function workflow(name: string, parameters: Json, at = name) {
		const setup = (now: Json) => ({
			credentials: { baseUrl: server.url, accessToken: server.accessToken },
			parameters: now,
			workflowName: `Hook ${name}`,
			webhookBaseUrl: `${listener.url}/${at}/webhook`,
			webhookTestBaseUrl: `${listener.url}/${at}/webhook-test`,
		});
		let trigger = openTrigger(setup(parameters));
		return {
			get staticData() {
				return trigger.staticData;
			},
			/** The same workflow after its node was changed in the editor. */
			change(now: Json) {
				trigger = openTrigger({ ...setup(now), staticData: trigger.staticData });
			},
			forget: () => trigger.forget(),
			async activate() {
				const activation = await trigger.activate();
				listener.register(activation.url, (request) => trigger.receive(request));
				return activation;
			},
			deactivate: () => trigger.deactivate(),
			async listen() {
				const listening = await trigger.listen();
				listener.register(listening.url, (request) => trigger.receive(request, { isTest: true }));
				return listening;
			},
			stopListening: () => trigger.stopListening(),
		};
	}

	const taken = new Set<Delivery>();
	/** The next delivery that fits and that no earlier step has taken. */
	async function next(wanted: (delivery: Delivery) => boolean): Promise<Delivery> {
		const delivery = await listener.waitFor((one) => !taken.has(one) && wanted(one), { flush });
		taken.add(delivery);
		return delivery;
	}

	/** A delivery to one address about one record. */
	const about =
		(url: string, event: string, id: unknown, status = 200) =>
		(delivery: Delivery) =>
			delivery.path === new URL(url).pathname &&
			delivery.status === status &&
			delivery.message.trigger === event &&
			String(delivery.message.content?.id) === String(id);

	const split = (description: string, amount: string) => ({
		type: 'withdrawal',
		date: '2026-12-01',
		amount,
		description,
		source_id: asset,
		destination_name: 'Hook shop',
	});
	const withdrawal = (description: string, amount = '5') =>
		firefly.create('transactions', { transactions: [split(description, amount)] });

	beforeAll(async () => {
		listener = await startListener();
		asset = await firefly.create('accounts', {
			name: 'Hook checking',
			type: 'asset',
			account_role: 'defaultAsset',
		});
	});

	afterAll(async () => {
		// Whatever a failed test left behind: a webhook that stays would keep
		// sending to an address nobody listens at, for every later test file.
		for (const webhook of await hooks()) await firefly.api('DELETE', `webhooks/${webhook.id}`);
		await listener.close();
	});

	describe('transactions', () => {
		const events = ['STORE_TRANSACTION', 'UPDATE_TRANSACTION', 'DESTROY_TRANSACTION'];
		let hook: ReturnType<typeof workflow>;
		let url: string;
		let one: string;
		let two: string;

		beforeAll(async () => {
			hook = workflow('tx', { events });
			({ url } = await hook.activate());
		});
		afterAll(async () => {
			await hook.deactivate();
		});

		it('creates an active webhook for its address when the workflow is activated', async () => {
			const [webhook, ...others] = await hooks();
			expect(others).toEqual([]);
			expect(webhook).toMatchObject({
				url,
				active: true,
				title: 'n8n: Hook tx / Firefly III Trigger (workflow)',
				responses: ['RELEVANT'],
				deliveries: ['JSON'],
			});
			expect([...(webhook.triggers as string[])].sort()).toEqual([...events].sort());
			expect(String(webhook.secret)).toMatch(/^\S{24}$/);
		});

		it('starts the workflow with a new transaction', async () => {
			// A slash, a quote and a letter outside ASCII: Firefly III writes them
			// in a way JavaScript does not, and signs what it wrote.
			one = await withdrawal('Hook one / café "x"', '12.50');
			const delivery = await next(about(url, 'STORE_TRANSACTION', one));
			expect(delivery.headers['user-agent']).toBe(`FireflyIII/${server.version}`);
			expect(delivery.items).toHaveLength(1);
			const [item] = delivery.items;
			expect(item).toMatchObject({
				// As text, the way the action node returns the ID of a transaction.
				id: one,
				event: 'STORE_TRANSACTION',
				messageId: delivery.message.uuid,
			});
			expect(item.transactions).toMatchObject([
				{
					type: 'withdrawal',
					description: 'Hook one / café "x"',
					amount: '12.50',
					source_id: asset,
					source_name: 'Hook checking',
					destination_name: 'Hook shop',
				},
			]);
			expect(item).not.toHaveProperty('links');
			expect(JSON.stringify(item)).not.toContain('null');
		});

		it('starts it once for a transaction with two splits', async () => {
			two = await firefly.create('transactions', {
				group_title: 'Hook two',
				transactions: [split('Hook two a', '1'), split('Hook two b', '2')],
			});
			const delivery = await next(about(url, 'STORE_TRANSACTION', two));
			expect(delivery.items).toHaveLength(1);
			expect(delivery.items[0]).toMatchObject({ id: two, group_title: 'Hook two' });
			const descriptions = (delivery.items[0].transactions as Json[]).map(
				(entry) => entry.description,
			);
			expect(descriptions.sort()).toEqual(['Hook two a', 'Hook two b']);
		});

		it('starts it when a transaction is updated', async () => {
			const [{ transaction_journal_id: journal }] = await firefly.splits(one);
			await firefly.api('PUT', `transactions/${one}`, {
				transactions: [{ transaction_journal_id: journal, description: 'Hook one changed' }],
			});
			const delivery = await next(about(url, 'UPDATE_TRANSACTION', one));
			expect(delivery.items).toMatchObject([
				{
					id: one,
					event: 'UPDATE_TRANSACTION',
					transactions: [{ description: 'Hook one changed' }],
				},
			]);
		});

		it('starts it when a transaction is deleted, on newer versions without the splits', async () => {
			await firefly.api('DELETE', `transactions/${two}`);
			const delivery = await next(about(url, 'DESTROY_TRANSACTION', two));
			expect(delivery.items).toHaveLength(1);
			expect(delivery.items[0]).toMatchObject({ id: two, event: 'DESTROY_TRANSACTION' });
			// 6.4.0 still sends what was deleted.
			expect(delivery.items[0].transactions).toHaveLength(old ? 2 : 0);
		});

		it('answers 401 to a request Firefly III did not sign', async () => {
			const body = JSON.stringify({ trigger: 'STORE_TRANSACTION', content: { id: 1 } });
			const path = new URL(url).pathname;
			const forged = await fetch(`${listener.localUrl}${path}`, {
				method: 'POST',
				headers: {
					'content-type': 'application/json',
					signature: `t=${Math.floor(Date.now() / 1000)},v1=${'ab'.repeat(32)}`,
				},
				body,
			});
			expect(forged.status).toBe(401);
			expect(await forged.text()).toBe('Signature check failed');

			const unsigned = await fetch(`${listener.localUrl}${path}`, { method: 'POST', body });
			expect(unsigned.status).toBe(401);
		});

		it('answers 401 to another webhook with its address, which Firefly III records as failed', async () => {
			// Made by hand, so with a secret the node does not know.
			const stranger = await firefly.create('webhooks', {
				title: 'Hook stranger',
				url,
				active: true,
				triggers: ['STORE_TRANSACTION'],
				responses: ['RELEVANT'],
				deliveries: ['JSON'],
			});
			try {
				const id = await withdrawal('Hook for two webhooks');
				// The webhook of the node is accepted, the other one is refused.
				await next(about(url, 'STORE_TRANSACTION', id));
				const refused = await next(about(url, 'STORE_TRANSACTION', id, 401));
				expect(refused.text).toBe('Signature check failed');
				expect(refused.items).toEqual([]);

				const messagesOf = async () => {
					const reply = await firefly.api('GET', `webhooks/${stranger}/messages`);
					return (reply.json as { data: Array<{ id: string; attributes: Json }> }).data;
				};
				await expect
					.poll(async () => (await messagesOf())[0]?.attributes.errored, { timeout: 10_000 })
					.toBe(true);
				const [message] = await messagesOf();
				const attempts = await firefly.api(
					'GET',
					`webhooks/${stranger}/messages/${message.id}/attempts`,
				);
				expect(attempts.json).toMatchObject({ data: [{ attributes: { status_code: 401 } }] });
			} finally {
				// Its messages go with it, so nothing is sent again.
				await firefly.api('DELETE', `webhooks/${stranger}`);
			}
		});
	});

	describe('budgets', () => {
		let hook: ReturnType<typeof workflow>;
		let url: string;
		let budget: string;
		let limit: string;

		beforeAll(async () => {
			hook = workflow('budget', {
				events: ['STORE_BUDGET', 'UPDATE_BUDGET', 'DESTROY_BUDGET', 'STORE_UPDATE_BUDGET_LIMIT'],
			});
			({ url } = await hook.activate());
		});
		afterAll(async () => {
			await hook.deactivate();
		});

		it('starts the workflow with a new budget, and with a changed one', async () => {
			budget = await firefly.create('budgets', { name: 'Hook budget' });
			const stored = await next(about(url, 'STORE_BUDGET', budget));
			expect(stored.items).toMatchObject([
				{ id: budget, name: 'Hook budget', active: true, event: 'STORE_BUDGET' },
			]);

			await firefly.api('PUT', `budgets/${budget}`, { name: 'Hook budget changed' });
			const updated = await next(about(url, 'UPDATE_BUDGET', budget));
			expect(updated.items).toMatchObject([{ id: budget, name: 'Hook budget changed' }]);
		});

		it('starts it for a new budget limit: 6.4.0 sends the limit, newer versions the budget', async () => {
			limit = await firefly.create(`budgets/${budget}/limits`, {
				start: '2026-12-01',
				end: '2026-12-31',
				amount: '100',
			});
			const delivery = await next(about(url, 'STORE_UPDATE_BUDGET_LIMIT', old ? limit : budget));
			expect(delivery.items).toHaveLength(1);
			const [item] = delivery.items;
			if (old) {
				expect(item).toMatchObject({ id: limit, budget_id: budget });
				expect(Number(item.amount)).toBe(100);
			} else {
				// Nothing in the message says which limit it was, or what it is now.
				expect(item).toMatchObject({ id: budget, name: 'Hook budget changed' });
				expect(item).not.toHaveProperty('budget_id');
				expect(item).not.toHaveProperty('amount');
			}
		});

		it('starts it for a changed budget limit, under the same event', async () => {
			await firefly.api('PUT', `budgets/${budget}/limits/${limit}`, { amount: '150' });
			const delivery = await next(about(url, 'STORE_UPDATE_BUDGET_LIMIT', old ? limit : budget));
			expect(delivery.items).toHaveLength(1);
			if (old) expect(Number(delivery.items[0].amount)).toBe(150);
			else expect(delivery.items[0]).toMatchObject({ id: budget, name: 'Hook budget changed' });
		});

		it('for a deleted budget limit, starts it on newer versions only, with the budget', async () => {
			await firefly.api('DELETE', `budgets/${budget}/limits/${limit}`);
			const stored = about(url, 'STORE_UPDATE_BUDGET_LIMIT', old ? limit : budget);
			if (old) {
				// 6.4.0 has no message for it: nothing waits, and nothing arrives.
				await flush();
				await listener.pause(1500);
				expect(listener.deliveries.filter((one) => !taken.has(one) && stored(one))).toEqual([]);
				return;
			}
			const delivery = await next(stored);
			expect(delivery.items).toMatchObject([{ id: budget, event: 'STORE_UPDATE_BUDGET_LIMIT' }]);
		});

		it('starts it for a deleted budget, which newer versions send with the next event only', async () => {
			await firefly.api('DELETE', `budgets/${budget}`);
			// `next` runs the cron job of Firefly III when nothing arrives by itself.
			const delivery = await next(about(url, 'DESTROY_BUDGET', budget));
			expect(delivery.items).toMatchObject([
				{ id: budget, name: 'Hook budget changed', event: 'DESTROY_BUDGET' },
			]);
		});
	});

	describe('the other payloads', () => {
		let hook: ReturnType<typeof workflow>;
		let url: string;

		beforeAll(async () => {
			hook = workflow('payload', { events: ['STORE_TRANSACTION'], payload: 'ACCOUNTS' });
			({ url } = await hook.activate());
		});
		afterAll(async () => {
			await hook.deactivate();
		});

		/** By the payload as well: a message of the webhook as it was before may still be on its way. */
		const toThisHook = (payload: string) => (delivery: Delivery) =>
			delivery.path === new URL(url).pathname &&
			delivery.status === 200 &&
			delivery.message.response === payload;

		it('gives the two accounts of a new withdrawal', async () => {
			await withdrawal('Hook with accounts');
			const delivery = await next(toThisHook('ACCOUNTS'));
			expect(delivery.message.response).toBe('ACCOUNTS');
			expect(delivery.items.map((item) => [item.name, item.type]).sort()).toEqual([
				['Hook checking', 'asset'],
				['Hook shop', 'expense'],
			]);
			for (const item of delivery.items) {
				expect(item).toMatchObject({
					event: 'STORE_TRANSACTION',
					messageId: delivery.message.uuid,
				});
			}
			expect(delivery.items.find((item) => item.type === 'asset')?.id).toBe(asset);
		});

		it('updates the webhook in place when the payload is changed, and then gives the event alone', async () => {
			const [before] = await hooks();
			hook.change({ events: ['STORE_TRANSACTION'], payload: 'NONE' });
			expect(await hook.activate()).toEqual({ url, created: true });
			const [after, ...others] = await hooks();
			expect(others).toEqual([]);
			expect(after).toMatchObject({ id: before.id, secret: before.secret, responses: ['NONE'] });

			await withdrawal('Hook without payload');
			const delivery = await next(toThisHook('NONE'));
			expect(delivery.message).toMatchObject({ response: 'NONE', content: [] });
			expect(delivery.items).toEqual([
				{ event: 'STORE_TRANSACTION', messageId: delivery.message.uuid },
			]);
		});
	});

	describe('any event', () => {
		let hook: ReturnType<typeof workflow>;
		let url: string;

		beforeAll(async () => {
			hook = workflow('any', { events: ['ANY'] });
			({ url } = await hook.activate());
		});
		afterAll(async () => {
			await hook.deactivate();
		});

		it('starts the workflow for a transaction and for a budget, and names the event that happened', async () => {
			expect(await hooks()).toMatchObject([{ triggers: ['ANY'], responses: ['RELEVANT'] }]);

			const transaction = await withdrawal('Hook for any event');
			const stored = await next(about(url, 'STORE_TRANSACTION', transaction));
			expect(stored.items).toMatchObject([{ id: transaction, event: 'STORE_TRANSACTION' }]);

			const budget = await firefly.create('budgets', { name: 'Hook any budget' });
			const budgeted = await next(about(url, 'STORE_BUDGET', budget));
			expect(budgeted.items).toMatchObject([
				{ id: budget, name: 'Hook any budget', event: 'STORE_BUDGET' },
			]);
		});
	});

	describe('the webhook of a workflow', () => {
		const parameters = { events: ['STORE_TRANSACTION'] };
		let hook: ReturnType<typeof workflow>;
		let url: string;

		/** A new transaction arrives at the address and is accepted. */
		async function delivers(to: string, description: string) {
			const id = await withdrawal(description);
			const delivery = await next(about(to, 'STORE_TRANSACTION', id));
			expect(delivery.items).toMatchObject([{ id }]);
			return id;
		}

		beforeAll(() => {
			hook = workflow('life', parameters);
		});
		afterAll(async () => {
			await hook.deactivate();
		});

		it('is created once, and found again when n8n starts again', async () => {
			const first = await hook.activate();
			({ url } = first);
			expect(first.created).toBe(true);
			expect(await hook.activate()).toEqual({ url, created: false });
			expect(await hooks()).toHaveLength(1);
		});

		it('is neither taken nor copied by the same workflow at another address', async () => {
			// As when n8n was moved, or when a copy of the instance is started.
			const moved = workflow('life', parameters, 'moved');
			const failure = await moved.activate().then(
				() => undefined,
				(error: unknown) => String(error),
			);
			expect(failure).toContain(
				'Firefly III already has a webhook with the title "n8n: Hook life / Firefly III Trigger (workflow)", which sends to another address',
			);

			// By itself: Firefly III takes a title once, which is why the node stops.
			const [existing] = await hooks();
			const second = await firefly.api('POST', 'webhooks', {
				title: existing.title,
				url: `${listener.url}/moved/by-hand`,
				active: false,
				triggers: ['STORE_TRANSACTION'],
				responses: ['NONE'],
				deliveries: ['JSON'],
			});
			expect(second.status).toBe(422);
			expect(second.json).toMatchObject({ errors: { title: ['This name is already in use.'] } });
			expect(await hooks()).toEqual([existing]);
		});

		it('has a test webhook beside it while n8n listens for a test event, and outlives it', async () => {
			const [production] = await hooks();
			const listening = await hook.listen();
			expect(listening.created).toBe(true);
			expect(listening.url).not.toBe(url);

			const both = await hooks();
			expect(both.map((webhook) => webhook.url).sort()).toEqual([url, listening.url].sort());
			const test = both.find((webhook) => webhook.url === listening.url);
			expect(test).toMatchObject({
				active: true,
				title: 'n8n: Hook life / Firefly III Trigger (workflow, test)',
			});
			expect(test?.secret).not.toBe(production.secret);

			// One transaction, one message of each webhook, each signed with its own secret.
			const id = await withdrawal('Hook listened for');
			await next(about(listening.url, 'STORE_TRANSACTION', id));
			await next(about(url, 'STORE_TRANSACTION', id));

			await hook.stopListening();
			expect(await hooks()).toMatchObject([{ id: production.id, secret: production.secret }]);
			// The production webhook is still known to the workflow.
			await delivers(url, 'Hook after listening');
			expect(await hook.activate()).toEqual({ url, created: false });
		});

		it('is created again after it was deleted in Firefly III', async () => {
			const [before] = await hooks();
			await firefly.api('DELETE', `webhooks/${before.id}`);

			expect(await hook.activate()).toEqual({ url, created: true });
			const [after, ...others] = await hooks();
			expect(others).toEqual([]);
			expect(after.id).not.toBe(before.id);
			await delivers(url, 'Hook after deletion');
		});

		it('is adopted by its address when the workflow has lost its static data', async () => {
			const [before] = await hooks();
			hook.forget();

			expect(await hook.activate()).toEqual({ url, created: true });
			const [after, ...others] = await hooks();
			expect(others).toEqual([]);
			expect(after).toMatchObject({ id: before.id, secret: before.secret });
			await delivers(url, 'Hook after adoption');
		});

		it('is deleted when the workflow is deactivated, and nothing arrives afterwards', async () => {
			await hook.deactivate();
			expect(await hooks()).toEqual([]);

			const count = listener.deliveries.length;
			await withdrawal('Hook after deactivation');
			await flush();
			await listener.pause(1000);
			expect(listener.deliveries.slice(count)).toEqual([]);
		});

		it('can be deactivated when its webhook is already gone', async () => {
			await hook.activate();
			const [webhook] = await hooks();
			// To the ID of a webhook that is gone, 6.4.0 answers 404 and newer versions 401.
			await firefly.api('DELETE', `webhooks/${webhook.id}`);
			const gone = await firefly.api('DELETE', `webhooks/${webhook.id}`);
			expect(gone.status).toBe(old ? 404 : 401);

			expect(await hook.deactivate()).toEqual({ result: true });
			expect(hook.staticData).toEqual({ 'node:Firefly III Trigger': { webhooks: {} } });
		});

		it('is left alone when it is deactivated after it was pointed at another address', async () => {
			await hook.activate();
			const [webhook] = await hooks();
			const elsewhere = `${listener.url}/elsewhere`;
			const changed = await firefly.api('PUT', `webhooks/${webhook.id}`, {
				url: elsewhere,
				triggers: ['STORE_TRANSACTION'],
				responses: ['RELEVANT'],
				deliveries: ['JSON'],
			});
			expect(changed.status).toBe(200);

			// It is no longer the webhook of this workflow: the node forgets it and deletes nothing.
			expect(await hook.deactivate()).toEqual({ result: true });
			expect(await hooks()).toMatchObject([{ id: webhook.id, url: elsewhere }]);
			expect(hook.staticData).toEqual({ 'node:Firefly III Trigger': { webhooks: {} } });
			await firefly.api('DELETE', `webhooks/${webhook.id}`);
		});

		it.skipIf(old)('says where to turn webhooks on when they are off', async () => {
			// Up to 6.4.x only the environment of the server decides, so there the
			// switch cannot be reached from here.
			const setting = 'configuration/configuration.allow_webhooks';
			expect((await firefly.api('PUT', setting, { value: false })).status).toBe(200);
			try {
				const failure = await hook.activate().then(
					() => undefined,
					(error: unknown) => String(error),
				);
				expect(failure).toContain(
					'Firefly III has no webhooks (HTTP 404): they are probably turned off',
				);
				expect(failure).toContain('ALLOW_WEBHOOKS=true');
			} finally {
				await firefly.api('PUT', setting, { value: true });
			}
			expect((await hook.activate()).created).toBe(true);
		});

		it.skipIf(old)(
			'stays, and is found again, when it is deactivated while webhooks are off',
			async () => {
				const setting = 'configuration/configuration.allow_webhooks';
				const saved = hook.staticData;
				const [webhook] = await hooks();
				expect((await firefly.api('PUT', setting, { value: false })).status).toBe(200);
				try {
					// Turned off, the address of the webhook answers 404, as that of a webhook that is gone.
					expect((await firefly.api('DELETE', `webhooks/${webhook.id}`)).status).toBe(404);
					// The node says no instead of failing, and keeps what it knows.
					expect(await hook.deactivate()).toEqual({ result: false });
					expect(hook.staticData).toEqual(saved);
				} finally {
					await firefly.api('PUT', setting, { value: true });
				}
				expect(await hooks()).toMatchObject([{ id: webhook.id, secret: webhook.secret }]);
				expect(await hook.activate()).toEqual({ url, created: false });
			},
		);
	});
});
