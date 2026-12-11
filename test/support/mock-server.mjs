import http from 'node:http';
import https from 'node:https';
import selfsigned from 'selfsigned';

/**
 * @typedef {object} RecordedRequest
 * @property {string} method
 * @property {string} path Path without the query string.
 * @property {string} query Raw query string, without the question mark.
 * @property {Record<string, string | string[] | undefined>} headers
 * @property {string} body The body read as text.
 * @property {Buffer} raw The body as it arrived, for one that is not text.
 */

/**
 * @typedef {object} MockReply
 * @property {number} [status] Defaults to 200.
 * @property {Record<string, string>} [headers]
 * @property {unknown} [body] An object is sent as JSON, a string or a Buffer as it is, nothing as an empty body.
 */

/**
 * @typedef {(request: RecordedRequest) => MockReply | undefined} MockHandler
 */

/**
 * @typedef {object} MockServer
 * @property {string} url Base URL without a trailing slash.
 * @property {RecordedRequest[]} requests Every request received since the last reset.
 * @property {(handler: MockHandler) => void} setHandler
 * @property {() => void} reset Forgets recorded requests and the handler.
 * @property {() => Promise<void>} close
 */

/**
 * Starts a server on a free local port that records what it receives and
 * answers from the current handler. Without a handler, or when the handler
 * returns nothing, it answers 404 the way Firefly III does.
 *
 * @param {{ tls?: boolean }} [options] `tls` serves HTTPS with a self-signed certificate.
 * @returns {Promise<MockServer>}
 */
export async function startMockServer(options = {}) {
	/** @type {RecordedRequest[]} */
	const requests = [];
	/** @type {MockHandler | undefined} */
	let handler;

	/** @type {http.RequestListener} */
	const listener = (request, response) => {
		const chunks = [];
		request.on('data', (chunk) => chunks.push(chunk));
		request.on('end', () => {
			const [path, query = ''] = (request.url ?? '').split('?');
			const raw = Buffer.concat(chunks);
			/** @type {RecordedRequest} */
			const recorded = {
				method: request.method ?? '',
				path,
				query,
				headers: request.headers,
				body: raw.toString('utf8'),
				raw,
			};
			requests.push(recorded);

			const reply = handler?.(recorded) ?? {
				status: 404,
				body: { message: 'Resource not found', exception: 'NotFoundHttpException' },
			};
			const headers = { ...reply.headers };
			/** @type {string | Buffer} */
			let payload = '';
			if (typeof reply.body === 'string' || Buffer.isBuffer(reply.body)) {
				payload = reply.body;
			} else if (reply.body !== undefined) {
				payload = JSON.stringify(reply.body);
				headers['content-type'] ??= 'application/vnd.api+json';
			}
			response.writeHead(reply.status ?? 200, headers);
			response.end(payload);
		});
	};

	let server;
	if (options.tls) {
		const pems = await selfsigned.generate([{ name: 'commonName', value: 'localhost' }], {
			days: 1,
			keySize: 2048,
		});
		server = https.createServer({ key: pems.private, cert: pems.cert }, listener);
	} else {
		server = http.createServer(listener);
	}

	await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
	const address = server.address();
	const port = typeof address === 'object' && address !== null ? address.port : 0;

	return {
		url: `${options.tls ? 'https' : 'http'}://127.0.0.1:${port}`,
		requests,
		setHandler(next) {
			handler = next;
		},
		reset() {
			requests.length = 0;
			handler = undefined;
		},
		close: async () =>
			await new Promise((resolve) => {
				server.closeAllConnections?.();
				server.close(() => resolve(undefined));
			}),
	};
}
