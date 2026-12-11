import { createHash } from 'node:crypto';
import { inject } from 'vitest';

import { runNode, searchList } from '../support/n8n-harness.mjs';

/**
 * The servers to test against: one `describe.each(servers)` per test file.
 *
 * @type {import('./servers.mjs').LiveServer[]}
 */
export const servers = inject('fireflyServers');

/** The value of a record picker, as n8n hands it to the node. */
export const picked = (/** @type {unknown} */ value, mode = 'id') => ({
	__rl: true,
	mode,
	value,
});

/** The MD5 of some bytes, as hex: what Firefly III says in the `hash` of an attachment. */
export const md5 = (/** @type {Uint8Array | string} */ bytes) =>
	createHash('md5').update(bytes).digest('hex');

/** @typedef {Record<string, unknown>} Json */

/**
 * What a run of the node can have besides its parameters. `files` are the
 * files of each input item, by the name of the binary field.
 *
 * @typedef {object} RunExtra
 * @property {Json[]} [items]
 * @property {string} [timezone]
 * @property {Array<Record<string, import('../support/n8n-harness.mjs').InputFile> | undefined>} [files]
 */

/**
 * @param {unknown} value
 * @returns {value is Json}
 */
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The built node inside n8n-core, and the API next to it, for one server. The
 * API calls set the scene and read back what the node did.
 *
 * @param {import('./servers.mjs').LiveServer} server
 */
export function connect(server) {
	const credentials = { baseUrl: server.url, accessToken: server.accessToken };

	/**
	 * One call to the API of Firefly III.
	 *
	 * @param {'GET' | 'POST' | 'PUT' | 'DELETE'} method
	 * @param {string} path Below `/api/v1/`, with its query string.
	 * @param {Json} [body]
	 * @returns {Promise<{ status: number, json: unknown, text: string }>} `text` is the
	 *   reply as it came, for one that is not JSON, such as an export.
	 */
	async function api(method, path, body) {
		const response = await fetch(`${server.url}/api/v1/${path}`, {
			method,
			headers: {
				accept: 'application/json',
				authorization: `Bearer ${server.accessToken}`,
				'content-type': 'application/json',
			},
			body: body === undefined ? undefined : JSON.stringify(body),
		});
		const text = await response.text();
		/** @type {unknown} */
		let json;
		try {
			json = text === '' ? undefined : JSON.parse(text);
		} catch {
			json = text.slice(0, 300);
		}
		return { status: response.status, json, text };
	}

	/**
	 * The `data` of a reply that must be a success.
	 *
	 * @param {'GET' | 'POST' | 'PUT'} method
	 * @param {string} path
	 * @param {Json} [body]
	 * @returns {Promise<unknown>}
	 */
	async function dataOf(method, path, body) {
		const reply = await api(method, path, body);
		if (reply.status >= 300 || !isObject(reply.json)) {
			throw new Error(`${method} ${path} answered ${reply.status}: ${JSON.stringify(reply.json)}`);
		}
		return reply.json.data;
	}

	/**
	 * Runs the node once and returns its items. A node that fails fails the test.
	 *
	 * @param {Json} parameters
	 * @param {RunExtra} [extra]
	 * @returns {Promise<import('../support/n8n-harness.mjs').OutputItem[]>}
	 */
	async function itemsOf(parameters, extra = {}) {
		const result = await runNode({ credentials, parameters, ...extra });
		if (result.error !== undefined || result.items === undefined) {
			const { message = 'no items', description = '' } = result.error ?? {};
			throw new Error(`The node failed: ${message} ${description}`.trim());
		}
		return result.items;
	}

	/**
	 * Sends bytes as the body of a POST and returns what Firefly III answers,
	 * whatever its status.
	 *
	 * @param {string} path Below `/api/v1/`, such as `attachments/3/upload`.
	 * @param {string | Uint8Array} content
	 * @param {string} [contentType]
	 * @returns {Promise<{ status: number, text: string, contentType: string }>}
	 */
	async function uploadReply(path, content, contentType = 'application/octet-stream') {
		const response = await fetch(`${server.url}/api/v1/${path}`, {
			method: 'POST',
			headers: {
				accept: 'application/json',
				authorization: `Bearer ${server.accessToken}`,
				'content-type': contentType,
			},
			body: content,
		});
		return {
			status: response.status,
			text: await response.text(),
			contentType: response.headers.get('content-type') ?? '',
		};
	}

	return {
		api,

		/**
		 * Runs the node once and returns the JSON of its items. A node that fails
		 * fails the test.
		 *
		 * @param {Json} parameters
		 * @param {RunExtra} [extra]
		 * @returns {Promise<Json[]>}
		 */
		async run(parameters, extra = {}) {
			return (await itemsOf(parameters, extra)).map((item) => item.json);
		},

		/**
		 * Runs the node once and returns its items whole: the JSON and, for an
		 * operation that returns files, each file as n8n stored it.
		 */
		runItems: itemsOf,

		/**
		 * Sends bytes as the body of a POST, which is how the content of an
		 * attachment gets to Firefly III.
		 *
		 * @param {string} path Below `/api/v1/`, such as `attachments/3/upload`.
		 * @param {string | Uint8Array} content
		 * @returns {Promise<void>}
		 */
		async upload(path, content) {
			const reply = await uploadReply(path, content);
			if (reply.status >= 300) {
				throw new Error(`POST ${path} answered ${reply.status}: ${reply.text}`);
			}
		},

		uploadReply,

		/**
		 * Asks for a file and returns the reply with its bytes, whatever its status.
		 *
		 * @param {string} path Below `/api/v1/`, such as `attachments/3/download`.
		 * @param {string} [accept]
		 * @returns {Promise<{ status: number, bytes: Buffer, contentType: string, disposition: string }>}
		 */
		async file(path, accept = 'application/json') {
			const response = await fetch(`${server.url}/api/v1/${path}`, {
				headers: { accept, authorization: `Bearer ${server.accessToken}` },
			});
			return {
				status: response.status,
				bytes: Buffer.from(await response.arrayBuffer()),
				contentType: response.headers.get('content-type') ?? '',
				disposition: response.headers.get('content-disposition') ?? '',
			};
		},

		/**
		 * Runs the node once and returns the error it must fail with.
		 *
		 * @param {Json} parameters
		 * @param {RunExtra} [extra]
		 * @returns {Promise<import('../support/n8n-harness.mjs').NodeFailure>}
		 */
		async fail(parameters, extra = {}) {
			const result = await runNode({ credentials, parameters, ...extra });
			if (result.error === undefined) {
				throw new Error(`The node was expected to fail: ${JSON.stringify(result.items)}`);
			}
			return result.error;
		},

		/**
		 * What a record picker offers.
		 *
		 * @param {string} method Name of the function in `methods.listSearch`.
		 * @param {string} [filter]
		 * @param {Json} [parameters] The parameters the editor holds.
		 * @param {string} [pickerPath] Where the picker is, such as `parameters.source`.
		 * @returns {Promise<Array<{ name: string, value: unknown }>>}
		 */
		async search(method, filter = '', parameters = {}, pickerPath = '') {
			const found = await searchList({ credentials, parameters, pickerPath }, method, filter);
			if (found.error !== undefined || found.results === undefined) {
				throw new Error(`The search failed: ${found.error?.message ?? 'no results'}`);
			}
			return found.results;
		},

		/**
		 * Creates a record through the API and returns its ID.
		 *
		 * @param {string} path
		 * @param {Json} body
		 * @returns {Promise<string>}
		 */
		async create(path, body) {
			const data = await dataOf('POST', path, body);
			if (!isObject(data) || typeof data.id !== 'string') {
				throw new Error(`POST ${path} returned no record`);
			}
			return data.id;
		},

		/**
		 * The attributes of one record, as the API returns them now.
		 *
		 * @param {string} path Such as `accounts/7`.
		 * @returns {Promise<Json>}
		 */
		async attributes(path) {
			const data = await dataOf('GET', path);
			if (!isObject(data) || !isObject(data.attributes)) {
				throw new Error(`GET ${path} returned no record`);
			}
			return data.attributes;
		},

		/**
		 * The splits of a transaction, as the API returns them now.
		 *
		 * @param {unknown} transactionId
		 * @returns {Promise<Json[]>}
		 */
		async splits(transactionId) {
			const data = await dataOf('GET', `transactions/${String(transactionId)}`);
			const list =
				isObject(data) && isObject(data.attributes) ? data.attributes.transactions : undefined;
			if (!Array.isArray(list))
				throw new Error(`Transaction ${String(transactionId)} has no splits`);
			return list.filter(isObject);
		},
	};
}
