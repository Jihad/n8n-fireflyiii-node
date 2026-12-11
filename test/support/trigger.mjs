import { createHmac } from 'node:crypto';

import { runHook, runWebhook } from './n8n-harness.mjs';

/**
 * JSON as PHP writes it by default, which is how Firefly III writes a message:
 * `/` as `\/` and every character outside ASCII as `\uXXXX`.
 *
 * @param {unknown} value
 */
const phpJson = (value) =>
	JSON.stringify(value)
		.replace(/\//g, '\\/')
		.replace(
			/[\u0080-\uffff]/g,
			(char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
		);

/**
 * A request as Firefly III sends one: the message written the way PHP writes
 * it, and the `Signature` header made with the secret of the webhook.
 *
 * @param {string} secret
 * @param {Record<string, unknown> | string} message An object, or the body as it is.
 * @param {number} [timestamp] In seconds. Defaults to now.
 * @returns {{ headers: Record<string, string>, rawBody: Buffer }}
 */
export function signedRequest(secret, message, timestamp = Math.floor(Date.now() / 1000)) {
	const rawBody = Buffer.from(typeof message === 'string' ? message : phpJson(message), 'utf8');
	const digest = createHmac('sha3-256', secret)
		.update(`${timestamp}.`)
		.update(rawBody)
		.digest('hex');
	return {
		headers: {
			'content-type': 'application/json',
			'user-agent': 'FireflyIII/6.7.17',
			signature: `t=${timestamp},v1=${digest}`,
		},
		rawBody,
	};
}

/**
 * The trigger node of one workflow, with n8n's part played the way n8n plays
 * it (seen in n8n's server code, which is not part of this package):
 *
 * - Activating a workflow runs `checkExists` and, when that says no, `create`.
 *   Deactivating runs `delete`. After either, n8n saves the static data, if a
 *   method changed it.
 * - When `checkExists` or `create` fails, n8n runs `delete` on the static data
 *   it had saved, not on what the failed method left behind, and the
 *   activation fails.
 * - When `delete` fails, n8n writes that to its log, saves nothing, and the
 *   workflow is deactivated all the same.
 * - "Listen for test event" runs the same methods in test mode, on a copy of
 *   the static data that is saved. It keeps that copy for the request it waits
 *   for and for the `delete` that follows, and never saves it.
 *
 * @param {import('./n8n-harness.mjs').TriggerSetup} setup
 */
export function openTrigger(setup) {
	/** What n8n has saved for the workflow. */
	let saved = setup.staticData ?? {};
	/** The copy a test listener works on, while it listens. */
	let listening;

	/**
	 * @param {Record<string, any>} staticData
	 * @param {'checkExists' | 'create' | 'delete'} method
	 * @param {boolean} isTest
	 */
	async function hook(staticData, method, isTest) {
		const run = await runHook({ ...setup, staticData }, method, { isTest });
		if (run.error !== undefined) {
			const { message, description = '' } = run.error;
			throw new Error(`${method} failed: ${message} ${description}`.trim());
		}
		return run;
	}

	/**
	 * @param {Record<string, any>} staticData
	 * @param {boolean} isTest
	 */
	async function register(staticData, isTest) {
		const checked = await hook(staticData, 'checkExists', isTest);
		if (checked.result === true) return { ...checked, created: false };
		const made = await hook(checked.staticData, 'create', isTest);
		return {
			...made,
			staticDataChanged: checked.staticDataChanged || made.staticDataChanged,
			created: true,
		};
	}

	/** `delete` as n8n runs it: a failure is not passed on, and nothing is saved after one. */
	async function clear() {
		const run = await runHook({ ...setup, staticData: saved }, 'delete', { isTest: false });
		if (run.error === undefined && run.staticDataChanged) saved = run.staticData;
		return run;
	}

	return {
		/** The static data n8n has saved. */
		get staticData() {
			return saved;
		},

		/** The static data of the test listener, while it listens. */
		get testStaticData() {
			return listening;
		},

		/** Forgets what n8n has saved, as when a workflow is imported somewhere else. */
		forget() {
			saved = {};
		},

		/**
		 * Activates the workflow. Returns the address of the production webhook
		 * and whether `create` ran.
		 */
		async activate() {
			let run;
			try {
				run = await register(saved, false);
			} catch (error) {
				await clear();
				throw error;
			}
			if (run.staticDataChanged) saved = run.staticData;
			return { url: run.url, created: run.created };
		},

		/** Deactivates the workflow. Returns what `delete` returned, or the error it threw. */
		async deactivate() {
			const run = await clear();
			return { result: run.result, error: run.error };
		},

		/** Starts listening for a test event. Returns the address of the test webhook. */
		async listen() {
			const run = await register(saved, true);
			listening = run.staticData;
			return { url: run.url, created: run.created };
		},

		/** Stops listening: after the test event, or when the user gives up. */
		async stopListening() {
			if (listening !== undefined) await hook(listening, 'delete', true);
			listening = undefined;
		},

		/**
		 * Hands a request to the node: one to the production address, or with
		 * `isTest` one to the test address.
		 *
		 * @param {{ headers?: Record<string, string>, rawBody: Buffer | string }} request
		 * @param {{ isTest?: boolean }} [options]
		 */
		async receive(request, options = {}) {
			const isTest = options.isTest === true;
			const staticData = isTest ? (listening ?? saved) : saved;
			return await runWebhook({ ...setup, staticData }, request, { isTest });
		},
	};
}
