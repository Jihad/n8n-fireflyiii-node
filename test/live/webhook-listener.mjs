import { execFile } from 'node:child_process';
import http from 'node:http';
import { promisify } from 'node:util';

// What the live test of the trigger needs from the machine it runs on: a
// listener the Firefly III containers can send their webhook messages to, a
// clock to wait with, and Firefly III's cron job to send what waits.

const run = promisify(execFile);
const pause = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @typedef {object} WebhookRequest What the listener hands on: a request as n8n would read it.
 * @property {Record<string, string>} headers
 * @property {Buffer} rawBody
 */

/**
 * @typedef {object} Delivery One request the listener received, and what became of it.
 * @property {string} path
 * @property {Record<string, string>} headers
 * @property {Record<string, any>} message The body, parsed. Empty when it is not JSON.
 * @property {number} status What the listener answered: 200 when the node started the workflow.
 * @property {string} [text] The body of an answer the node gave itself.
 * @property {Array<Record<string, any>>} items What the node started the workflow with. Empty when it refused.
 */

/**
 * @typedef {(request: WebhookRequest) => Promise<import('../support/n8n-harness.mjs').WebhookRun>} Receiver
 */

/**
 * Starts an HTTP server that plays n8n's part for the requests of Firefly III:
 * it hands each one to the node that is registered for its path, and answers
 * what n8n would answer. It listens on every interface, because a container
 * reaches the host through one that is not the loopback (on Linux; Docker
 * Desktop forwards to the loopback).
 */
export async function startListener() {
	/** @type {Delivery[]} */
	const deliveries = [];
	/** @type {Map<string, Receiver>} */
	const receivers = new Map();

	const server = http.createServer((request, response) => {
		/** @type {Buffer[]} */
		const chunks = [];
		request.on('data', (chunk) => chunks.push(chunk));
		request.on('end', async () => {
			const path = (request.url ?? '').split('?')[0];
			const rawBody = Buffer.concat(chunks);
			const headers = /** @type {Record<string, string>} */ (request.headers);
			/** @type {Record<string, any>} */
			let message = {};
			try {
				message = JSON.parse(rawBody.toString('utf8'));
			} catch {
				// Kept empty: a forged request need not be JSON.
			}

			const receiver = receivers.get(path);
			/** @type {Delivery} */
			const delivery = { path, headers, message, status: 404, items: [] };
			if (receiver !== undefined) {
				const result = await receiver({ headers, rawBody }).catch((error) => ({ error }));
				if (result.error !== undefined) {
					delivery.status = 500;
				} else if (result.response !== undefined) {
					delivery.status = result.response.status ?? 200;
					delivery.text = String(result.response.body ?? '');
				} else {
					// The node left the answer to n8n.
					delivery.status = 200;
					delivery.text = '{"message":"Workflow was started"}';
					delivery.items = result.items ?? [];
				}
			}
			response.writeHead(delivery.status);
			response.end(delivery.text ?? '');
			deliveries.push(delivery);
		});
	});

	await new Promise((resolve) => server.listen(0, '0.0.0.0', () => resolve(undefined)));
	const address = server.address();
	const port = typeof address === 'object' && address !== null ? address.port : 0;

	return {
		/** The listener as a Firefly III container reaches it. */
		url: `http://host.docker.internal:${port}`,
		/** The listener as the test itself reaches it. */
		localUrl: `http://127.0.0.1:${port}`,
		deliveries,

		/**
		 * Hands the requests to one address on to a node.
		 *
		 * @param {string} url The address n8n gave the node, as the containers reach it.
		 * @param {Receiver} receiver
		 */
		register(url, receiver) {
			receivers.set(new URL(url).pathname, receiver);
		},

		/**
		 * Waits for a delivery, among those that arrived and those that still
		 * come. The servers are shared: deliveries about the records of another
		 * test are passed over, never taken for a failure.
		 *
		 * @param {(delivery: Delivery) => boolean} wanted
		 * @param {{ timeoutMs?: number, flush?: () => Promise<void> }} [options] `flush` is called
		 *   when the delivery has not come after a few seconds, to make the server send what waits.
		 * @returns {Promise<Delivery>}
		 */
		async waitFor(wanted, options = {}) {
			const deadline = Date.now() + (options.timeoutMs ?? 30_000);
			let nextFlush = Date.now() + 4000;
			for (;;) {
				const found = deliveries.find(wanted);
				if (found !== undefined) return found;
				if (Date.now() > deadline) {
					const seen = deliveries.map(
						(delivery) => `${delivery.status} ${delivery.path} ${delivery.message.trigger ?? ''}`,
					);
					throw new Error(`No such delivery arrived. Received: ${JSON.stringify(seen)}`);
				}
				if (options.flush !== undefined && Date.now() > nextFlush) {
					await options.flush();
					nextFlush = Date.now() + 4000;
				}
				await pause(100);
			}
		},

		/** Waits, for a test of something that must not arrive. */
		pause,

		close: async () =>
			await new Promise((resolve) => {
				server.closeAllConnections?.();
				server.close(() => resolve(undefined));
			}),
	};
}

/**
 * Makes Firefly III send the webhook messages that wait. One event sends at
 * most five messages, of all webhooks together, and newer versions do not send
 * the message of a deleted budget at all until something else happens.
 *
 * The command must not block this process: the messages it sends are answered
 * by the listener above.
 *
 * @param {import('./servers.mjs').LiveServer} server
 */
export async function sendWaitingMessages(server) {
	await run('docker', [
		'exec',
		server.container,
		'php',
		'artisan',
		'firefly-iii:cron',
		'--force',
		'--send-webhook-messages',
	]);
}
