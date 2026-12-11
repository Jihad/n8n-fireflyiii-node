import { randomBytes } from 'node:crypto';

/**
 * The `/webhooks` routes of Firefly III, for the mock server: the webhooks of
 * one user, kept in memory, with the answers seen on real servers (6.4.0 and
 * 6.7.17). Pass `handler` to the mock server's `setHandler`.
 *
 * @typedef {object} WebhookRoutes
 * @property {import('./mock-server.mjs').MockHandler} handler
 * @property {() => Array<Record<string, any>>} list The webhooks as the API returns them.
 * @property {(attributes: Record<string, unknown>) => string} add Stores a webhook as it is, the
 *   way a user creates one by hand, and returns its ID.
 * @property {(id: string) => void} remove Deletes a webhook behind the node's back.
 * @property {(id: string, attributes: Record<string, unknown>) => void} change Changes a webhook
 *   behind the node's back.
 * @property {(on: boolean) => void} setEnabled Turns webhooks on or off, as the server's setting does.
 */

/** @param {unknown} value */
const isList = (value) => Array.isArray(value) && value.length > 0;

/**
 * @param {number} status
 * @param {string} field
 * @param {string} message
 * @returns {import('./mock-server.mjs').MockReply}
 */
const refused = (status, field, message) => ({
	status,
	body: { message, errors: { [field]: [message] } },
});

/**
 * @param {{ version?: '6.4.0' | '6.7.17' }} [options] The version decides the answer to an unknown ID.
 * @returns {WebhookRoutes}
 */
export function webhookRoutes(options = {}) {
	/** @type {Map<string, Record<string, any>>} */
	const webhooks = new Map();
	let nextId = 1;
	let enabled = true;

	/** @param {string} id */
	const record = (id) => ({
		type: 'webhooks',
		id,
		attributes: { ...webhooks.get(id) },
		links: { self: `/webhooks/${id}` },
	});

	/** To the ID of a webhook that does not exist, newer versions answer as to a bad token. */
	const unknown = () =>
		options.version === '6.4.0'
			? { status: 404, body: { message: 'Resource not found', exception: 'NotFoundHttpException' } }
			: {
					status: 401,
					body: { message: 'Unauthenticated.', exception: 'AuthenticationException' },
				};

	/**
	 * What both servers refuse in a create or an update.
	 *
	 * @param {Record<string, any>} body
	 * @param {string | undefined} id The webhook that is updated.
	 */
	const check = (body, id) => {
		for (const field of ['trigger', 'response', 'delivery']) {
			if (field in body) return refused(422, field, 'You must not submit anything in field.');
		}
		for (const field of ['triggers', 'responses', 'deliveries']) {
			if (!isList(body[field])) return refused(422, field, `The ${field} field is required.`);
		}
		if (id === undefined && typeof body.title !== 'string') {
			return refused(422, 'title', 'The title field is required.');
		}
		const taken = [...webhooks].some(
			([other, attributes]) => other !== id && attributes.title === body.title,
		);
		if (taken) return refused(422, 'title', 'This name is already in use.');
		if (body.triggers.includes('ANY') && body.triggers.length > 1) {
			return refused(
				422,
				'triggers.0',
				'If you select the "Any event"-trigger, you may not select any other triggers.',
			);
		}
		const budgetEvent = body.triggers.some((/** @type {string} */ name) => name.includes('BUDGET'));
		if (body.responses.includes('ACCOUNTS') && (budgetEvent || body.triggers.includes('ANY'))) {
			return refused(422, 'responses.0', 'The trigger and the response cannot be combined.');
		}
		return undefined;
	};

	/** @type {import('./mock-server.mjs').MockHandler} */
	const handler = (request) => {
		const match = /^\/api\/v1\/webhooks(?:\/([^/]+))?$/.exec(request.path);
		// Turned off, every address of a webhook answers like one that does not exist.
		if (match === null || !enabled) return undefined;
		const id = match[1];
		const body = request.body === '' ? {} : JSON.parse(request.body);

		if (id === undefined && request.method === 'GET') {
			const query = new URLSearchParams(request.query);
			const limit = Number(query.get('limit') ?? 50);
			const page = Number(query.get('page') ?? 1);
			const all = [...webhooks.keys()].map(record);
			return {
				body: {
					data: all.slice((page - 1) * limit, page * limit),
					meta: {
						pagination: {
							total: all.length,
							per_page: limit,
							current_page: page,
							total_pages: Math.max(Math.ceil(all.length / limit), 1),
						},
					},
				},
			};
		}
		if (id === undefined && request.method === 'POST') {
			const problem = check(body, undefined);
			if (problem !== undefined) return problem;
			const created = String(nextId++);
			webhooks.set(created, {
				// A webhook that is created without it never sends anything.
				active: body.active === true,
				title: body.title,
				secret: randomBytes(18).toString('base64url'),
				triggers: body.triggers,
				deliveries: body.deliveries,
				responses: body.responses,
				url: body.url,
			});
			// 200, not 201.
			return { body: { data: record(created) } };
		}
		if (id === undefined) return { status: 405, body: { message: 'Method not allowed' } };

		const stored = webhooks.get(id);
		if (stored === undefined) return unknown();
		if (request.method === 'GET') return { body: { data: record(id) } };
		if (request.method === 'DELETE') {
			webhooks.delete(id);
			return { status: 204 };
		}
		if (request.method === 'PUT') {
			const problem = check(body, id);
			if (problem !== undefined) return problem;
			for (const field of ['active', 'title', 'url', 'triggers', 'responses', 'deliveries']) {
				// The secret stays: `secret: true` is taken and ignored.
				if (field in body) stored[field] = body[field];
			}
			return { body: { data: record(id) } };
		}
		return { status: 405, body: { message: 'Method not allowed' } };
	};

	return {
		handler,
		list: () => [...webhooks.keys()].map(record),
		add(attributes) {
			const id = String(nextId++);
			webhooks.set(id, {
				active: true,
				secret: randomBytes(18).toString('base64url'),
				triggers: ['STORE_TRANSACTION'],
				responses: ['RELEVANT'],
				deliveries: ['JSON'],
				...attributes,
			});
			return id;
		},
		remove(id) {
			webhooks.delete(id);
		},
		change(id, attributes) {
			Object.assign(webhooks.get(id) ?? {}, attributes);
		},
		setEnabled(on) {
			enabled = on;
		},
	};
}
