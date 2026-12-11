import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { startMockServer } from '../support/mock-server.mjs';
import type { MockReply } from '../support/mock-server.mjs';
import { callTransport, runNode, runWorkflow, searchList } from '../support/n8n-harness.mjs';

// Every test here runs the built node inside n8n-core's real execution context,
// so the requests go through n8n's own request helpers to a local server.

let server: Awaited<ReturnType<typeof startMockServer>>;

beforeAll(async () => {
	server = await startMockServer();
});
afterAll(async () => {
	await server.close();
});
beforeEach(() => {
	server.reset();
});

const credentials = () => ({ baseUrl: server.url, accessToken: 'tok' });
const setup = (parameters: Record<string, unknown> = {}) => ({
	credentials: credentials(),
	parameters,
});
const getInfo = { resource: 'system', operation: 'getInfo' };

const loginPage = '<!DOCTYPE html><html><body><form>Sign in</form></body></html>';
const loginReply: MockReply = { body: loginPage, headers: { 'content-type': 'text/html' } };
const redirectTo = (location: string): MockReply => ({ status: 302, headers: { location } });

describe('a request with the access token credential', () => {
	it('sends the token and asks for JSON', async () => {
		server.setHandler(() => ({ body: { data: { version: '6.4.0', api_version: '6.4.0' } } }));

		const run = await runNode(setup(getInfo));

		expect(run.error).toBeUndefined();
		expect(run.items).toEqual([
			{
				json: { version: '6.4.0', api_version: '6.4.0' },
				pairedItem: { item: 0 },
				hasError: false,
			},
		]);
		expect(server.requests).toHaveLength(1);
		expect(server.requests[0]).toMatchObject({ method: 'GET', path: '/api/v1/about', query: '' });
		expect(server.requests[0].headers).toMatchObject({
			authorization: 'Bearer tok',
			accept: 'application/json',
		});
	});

	it('accepts a Base URL with spaces and trailing slashes', async () => {
		server.setHandler(() => ({ body: { data: {} } }));
		const run = await runNode({
			credentials: { baseUrl: `  ${server.url}//  `, accessToken: 'tok' },
			parameters: getInfo,
		});
		expect(run.error).toBeUndefined();
		expect(server.requests[0].path).toBe('/api/v1/about');
	});

	it('fails before any request when the Base URL is not a URL', async () => {
		const run = await runNode({
			credentials: { baseUrl: 'firefly.example.com', accessToken: 'tok' },
			parameters: getInfo,
		});
		expect(run.error).toMatchObject({
			name: 'NodeOperationError',
			message: "The 'Base URL' in the Firefly III credential is missing or invalid",
			itemIndex: 0,
		});
	});

	it('sends the custom headers of the credential', async () => {
		server.setHandler(() => ({ body: { data: {} } }));
		await runNode({
			credentials: {
				...credentials(),
				customHeaders: {
					headers: [
						{ name: 'CF-Access-Client-Id', value: 'id.access' },
						{ name: 'CF-Access-Client-Secret', value: 'cf-secret' },
						{ name: 'Authorization', value: 'Basic nope' },
					],
				},
			},
			parameters: getInfo,
		});
		expect(server.requests[0].headers).toMatchObject({
			'cf-access-client-id': 'id.access',
			'cf-access-client-secret': 'cf-secret',
			authorization: 'Bearer tok',
		});
	});

	it('sends the trace ID', async () => {
		server.setHandler(() => ({ body: { data: {} } }));
		const traceId = '123e4567-e89b-12d3-a456-426614174000';
		await runNode(setup({ ...getInfo, options: { traceId } }));
		expect(server.requests[0].headers['x-trace-id']).toBe(traceId);
	});

	it('uses the access token credential when the node has no authentication parameter saved', async () => {
		server.setHandler(() => ({ body: { data: {} } }));
		const run = await runNode({ authentication: undefined, ...setup(getInfo) });
		expect(run.error).toBeUndefined();
		expect(server.requests[0].headers.authorization).toBe('Bearer tok');
	});

	it('keeps the query string as built, including list parameters', async () => {
		server.setHandler(() => ({ body: { data: [] } }));
		await callTransport(setup(), 'apiRequest', {
			method: 'GET',
			path: ['accounts'],
			query: { type: 'asset', tags: ['a b', 'c&d'], empty: '', start: '2026-01-01' },
		});
		expect(server.requests[0].path).toBe('/api/v1/accounts');
		expect(server.requests[0].query).toBe(
			'type=asset&tags%5B%5D=a%20b&tags%5B%5D=c%26d&start=2026-01-01',
		);
	});

	it('encodes a path part so it cannot address another endpoint', async () => {
		server.setHandler(() => ({ body: { data: {} } }));
		await callTransport(setup(), 'apiRequest', { method: 'GET', path: ['tags', 'a/b?c#d'] });
		expect(server.requests[0].path).toBe('/api/v1/tags/a%2Fb%3Fc%23d');
		expect(server.requests[0].query).toBe('');
	});
});

describe('writes', () => {
	it('sends a JSON body on POST', async () => {
		server.setHandler(() => ({ body: { data: { id: '9' } } }));
		const { result, error } = await callTransport(setup(), 'apiRequest', {
			method: 'POST',
			path: ['tags'],
			body: { tag: 'Groceries', date: '2026-12-11' },
		});
		expect(error).toBeUndefined();
		expect(result).toEqual({ data: { id: '9' } });
		expect(server.requests[0].method).toBe('POST');
		expect(server.requests[0].headers['content-type']).toContain('application/json');
		expect(JSON.parse(server.requests[0].body)).toEqual({ tag: 'Groceries', date: '2026-12-11' });
	});

	it('sends a JSON content type on a POST without a body', async () => {
		// Firefly III answers 415 to a write without it, for example Trigger Rule.
		server.setHandler(() => ({ status: 204 }));
		const { error } = await callTransport(setup(), 'apiRequestNoContent', {
			method: 'POST',
			path: ['rules', 4, 'trigger'],
			query: { start: '2026-01-01' },
		});
		expect(error).toBeUndefined();
		expect(server.requests[0]).toMatchObject({
			method: 'POST',
			path: '/api/v1/rules/4/trigger',
			query: 'start=2026-01-01',
		});
		expect(server.requests[0].headers['content-type']).toContain('application/json');
	});

	it('sends a JSON body on PUT', async () => {
		server.setHandler(() => ({ body: { data: { id: '9' } } }));
		await callTransport(setup(), 'apiRequest', {
			method: 'PUT',
			path: ['tags', 9],
			body: { description: 'x' },
		});
		expect(server.requests[0]).toMatchObject({ method: 'PUT', path: '/api/v1/tags/9' });
		expect(JSON.parse(server.requests[0].body)).toEqual({ description: 'x' });
	});

	it('accepts the empty reply of a delete', async () => {
		server.setHandler(() => ({ status: 204 }));
		const { result, error } = await callTransport(setup(), 'apiRequestNoContent', {
			method: 'DELETE',
			path: ['tags', 9],
		});
		expect(error).toBeUndefined();
		expect(result).toBeUndefined();
		expect(server.requests[0]).toMatchObject({
			method: 'DELETE',
			path: '/api/v1/tags/9',
			body: '',
		});
	});

	it('does not follow a redirect, so a write is never reported as done when it was not', async () => {
		server.setHandler((request) =>
			request.path === '/login' ? loginReply : redirectTo('/login?return=%2Fapi%2Fv1%2Ftags'),
		);
		for (const method of ['POST', 'PUT', 'DELETE'] as const) {
			server.requests.length = 0;
			const { result, error } = await callTransport(setup(), 'apiRequestNoContent', {
				method,
				path: ['tags'],
				itemIndex: 3,
			});
			expect(result, method).toBeUndefined();
			expect(error, method).toMatchObject({
				name: 'NodeApiError',
				message: 'Firefly III answered with a redirect (HTTP 302)',
				httpCode: '302',
				itemIndex: 3,
			});
			expect(error?.description, method).toContain('redirected to /login and was not followed');
			expect(error?.description, method).not.toContain('return=');
			expect(
				server.requests.map((request) => request.path),
				method,
			).toEqual(['/api/v1/tags']);
		}
	});
});

describe('replies that are not what the API promises', () => {
	it('reports the validation messages of a 422', async () => {
		server.setHandler(() => ({
			status: 422,
			body: {
				message: 'The given data was invalid.',
				errors: {
					'transactions.0.amount': ['The amount must be greater than zero.'],
					'transactions.0.date': ['The date is required.', 'The date is not valid.'],
				},
			},
		}));
		const { error } = await callTransport(setup(), 'apiRequest', {
			method: 'POST',
			path: ['transactions'],
			body: { transactions: [{}] },
			itemIndex: 2,
		});
		expect(error).toEqual({
			name: 'NodeApiError',
			message:
				"Firefly III rejected the data: 'transactions.0.amount': The amount must be greater than zero.; 'transactions.0.date': The date is required. The date is not valid.",
			description: 'The given data was invalid.',
			httpCode: '422',
			itemIndex: 2,
		});
	});

	it('reports a 404 with the message of the server', async () => {
		const run = await runNode(setup(getInfo));
		expect(run.error).toMatchObject({
			name: 'NodeApiError',
			message: 'Resource not found',
			httpCode: '404',
			itemIndex: 0,
		});
	});

	it('reports a 500 with the message of the server', async () => {
		server.setHandler(() => ({
			status: 500,
			body: { message: 'Internal Firefly III Exception.', exception: 'FireflyException' },
		}));
		const run = await runNode(setup(getInfo));
		expect(run.error).toMatchObject({
			message: 'Internal Firefly III Exception.',
			httpCode: '500',
		});
	});

	it('reports a rejected token', async () => {
		server.setHandler(() => ({ status: 401, body: { message: 'Unauthenticated.' } }));
		const run = await runNode(setup(getInfo));
		expect(run.error).toMatchObject({
			name: 'NodeApiError',
			message: 'Firefly III rejected the credentials (HTTP 401)',
			httpCode: '401',
		});
		expect(run.error?.description).toContain('Personal Access Token');
		// n8n repeats a request answered with 401 once, whatever the credential type.
		expect(server.requests).toHaveLength(2);
	});

	it('fails on a web page answered with HTTP 200', async () => {
		server.setHandler(() => ({
			body: loginPage,
			headers: { 'content-type': 'text/html; charset=UTF-8' },
		}));
		const run = await runNode(setup(getInfo));
		expect(run.items).toBeUndefined();
		expect(run.error).toMatchObject({
			name: 'NodeApiError',
			message: 'Firefly III did not answer with JSON',
			httpCode: '200',
			itemIndex: 0,
		});
		expect(run.error?.description).toContain('HTTP 200 with text/html');
	});

	it('does not follow a redirect on a read either', async () => {
		server.setHandler((request) => (request.path === '/login' ? loginReply : redirectTo('/login')));
		const run = await runNode(setup(getInfo));
		expect(run.error).toMatchObject({
			message: 'Firefly III answered with a redirect (HTTP 302)',
			httpCode: '302',
		});
		expect(server.requests.map((request) => request.path)).toEqual(['/api/v1/about']);
	});

	it('does not send the custom headers of the credential to the address a redirect names', async () => {
		const other = await startMockServer();
		try {
			other.setHandler(() => ({ body: { data: { version: 'not Firefly III' } } }));
			server.setHandler(() => redirectTo(`${other.url}/api/v1/about`));
			const run = await runNode({
				credentials: {
					...credentials(),
					customHeaders: { headers: [{ name: 'CF-Access-Client-Secret', value: 'cf-secret' }] },
				},
				parameters: getInfo,
			});
			expect(run.items).toBeUndefined();
			expect(run.error?.httpCode).toBe('302');
			expect(other.requests).toHaveLength(0);
		} finally {
			await other.close();
		}
	});

	it('says so when an error page comes from something in front of Firefly III', async () => {
		server.setHandler(() => ({
			status: 401,
			body: '<html>Sign in</html>',
			headers: { 'content-type': 'text/html' },
		}));
		const run = await runNode(setup(getInfo));
		expect(run.error).toMatchObject({
			message: 'The server answered with HTTP 401, but not from the Firefly III API',
			httpCode: '401',
		});
		expect(run.error?.description).toContain('reverse proxy');
	});

	it('fails on text where a delete should answer with nothing', async () => {
		server.setHandler(() => loginReply);
		const { error } = await callTransport(setup(), 'apiRequestNoContent', {
			method: 'DELETE',
			path: ['tags', 9],
		});
		expect(error).toMatchObject({ message: 'Firefly III did not answer with JSON' });
	});

	it('reports a server that cannot be reached', async () => {
		const closed = await startMockServer();
		await closed.close();
		const run = await runNode({
			credentials: { baseUrl: closed.url, accessToken: 'tok' },
			parameters: getInfo,
			items: [{}, {}],
		});
		expect(run.error).toMatchObject({ name: 'NodeApiError', itemIndex: 0 });
		expect(run.error?.httpCode).toBeUndefined();
		expect(run.error?.message).not.toBe('');
	});
});

describe('a request for a file', () => {
	// Bytes that are not text: the second one is no valid UTF-8.
	const bytes = Buffer.from([0x69, 0x64, 0x0a, 0xff, 0x00, 0xc3, 0xa9]);
	const download = (body: Buffer = bytes): MockReply => ({
		body,
		headers: {
			'content-type': 'application/octet-stream',
			'content-disposition': 'attachment; filename=2026-12-11-export-accounts.csv',
		},
	});
	const exportAccounts = { method: 'GET' as const, path: ['data', 'export', 'accounts'] };
	const file = (result: unknown) =>
		result as { data: Buffer; contentType: string; fileName?: string };

	it('returns the bytes as they were sent, with the name of the file', async () => {
		server.setHandler(() => download());
		const { result, error } = await callTransport(
			{
				credentials: {
					...credentials(),
					customHeaders: { headers: [{ name: 'CF-Access-Client-Secret', value: 'cf-secret' }] },
				},
			},
			'apiRequestFile',
			{ ...exportAccounts, query: { start: '2026-01-01', accounts: '1,2' } },
		);

		expect(error).toBeUndefined();
		expect(Buffer.isBuffer(file(result).data)).toBe(true);
		expect([...file(result).data]).toEqual([...bytes]);
		expect(file(result).contentType).toBe('application/octet-stream');
		expect(file(result).fileName).toBe('2026-12-11-export-accounts.csv');

		expect(server.requests).toHaveLength(1);
		expect(server.requests[0]).toMatchObject({
			method: 'GET',
			path: '/api/v1/data/export/accounts',
			query: 'start=2026-01-01&accounts=1%2C2',
		});
		expect(server.requests[0].headers).toMatchObject({
			authorization: 'Bearer tok',
			accept: 'application/json',
			'cf-access-client-secret': 'cf-secret',
		});
	});

	it('returns an empty file as one', async () => {
		server.setHandler(() => download(Buffer.alloc(0)));
		const { result, error } = await callTransport(setup(), 'apiRequestFile', exportAccounts);
		expect(error).toBeUndefined();
		expect(file(result).data).toHaveLength(0);
	});

	it('fails on a web page answered with HTTP 200, instead of returning it as the file', async () => {
		server.setHandler(() => loginReply);
		const { result, error } = await callTransport(setup(), 'apiRequestFile', {
			...exportAccounts,
			itemIndex: 3,
		});
		expect(result).toBeUndefined();
		expect(error).toMatchObject({
			name: 'NodeApiError',
			message: 'Firefly III did not answer with a file',
			httpCode: '200',
			itemIndex: 3,
		});
		expect(error?.description).toContain('HTTP 200 with text/html');
		expect(error?.description).toContain('reverse proxy');
	});

	it('does not follow a redirect to a file somewhere else', async () => {
		const other = await startMockServer();
		try {
			other.setHandler(() => download());
			server.setHandler(() => redirectTo(`${other.url}/api/v1/data/export/accounts?token=x`));
			const { result, error } = await callTransport(
				{
					credentials: {
						...credentials(),
						customHeaders: { headers: [{ name: 'CF-Access-Client-Secret', value: 'cf-secret' }] },
					},
				},
				'apiRequestFile',
				exportAccounts,
			);
			expect(result).toBeUndefined();
			expect(error).toMatchObject({
				message: 'Firefly III answered with a redirect (HTTP 302)',
				httpCode: '302',
			});
			expect(error?.description).not.toContain('token=');
			expect(other.requests).toHaveLength(0);
		} finally {
			await other.close();
		}
	});

	// n8n hands the body of an error reply over as bytes as well.
	it('reports the validation messages of a 422 like any other request', async () => {
		server.setHandler(() => ({
			status: 422,
			body: {
				message: 'The start must be a date before end.',
				errors: { start: ['The start must be a date before end.'] },
			},
		}));
		const { error } = await callTransport(setup(), 'apiRequestFile', {
			...exportAccounts,
			itemIndex: 2,
		});
		expect(error).toEqual({
			name: 'NodeApiError',
			message: "Firefly III rejected the data: 'start': The start must be a date before end.",
			description: 'The start must be a date before end.',
			httpCode: '422',
			itemIndex: 2,
		});
	});

	it('reports a 404 and a 500 with the message of the server', async () => {
		const missing = await callTransport(setup(), 'apiRequestFile', exportAccounts);
		expect(missing.error).toMatchObject({ message: 'Resource not found', httpCode: '404' });

		server.setHandler(() => ({
			status: 500,
			body: { message: 'Internal Firefly III Exception.', exception: 'FireflyException' },
		}));
		const broken = await callTransport(setup(), 'apiRequestFile', exportAccounts);
		expect(broken.error).toMatchObject({
			message: 'Internal Firefly III Exception.',
			httpCode: '500',
		});
	});

	it('reports a rejected token, and an error page that is not from Firefly III', async () => {
		server.setHandler(() => ({ status: 401, body: { message: 'Unauthenticated.' } }));
		const rejected = await callTransport(setup(), 'apiRequestFile', exportAccounts);
		expect(rejected.error).toMatchObject({
			message: 'Firefly III rejected the credentials (HTTP 401)',
			httpCode: '401',
		});
		expect(server.requests).toHaveLength(2);

		server.setHandler(() => ({
			status: 403,
			body: '<html>Forbidden</html>',
			headers: { 'content-type': 'text/html' },
		}));
		const page = await callTransport(setup(), 'apiRequestFile', exportAccounts);
		expect(page.error).toMatchObject({
			message: 'The server answered with HTTP 403, but not from the Firefly III API',
			httpCode: '403',
		});
		for (const { error } of [rejected, page]) {
			expect(`${error?.message} ${error?.description}`).not.toContain(server.url);
		}
	});
});

describe('lists', () => {
	const TOTAL = 250;

	function serveList() {
		server.setHandler((request) => {
			const query = new URLSearchParams(request.query);
			const page = Number(query.get('page'));
			const limit = Number(query.get('limit'));
			const first = (page - 1) * limit;
			const count = Math.max(0, Math.min(limit, TOTAL - first));
			return {
				body: {
					data: Array.from({ length: count }, (_, index) => ({ id: String(first + index + 1) })),
					meta: {
						pagination: {
							total: TOTAL,
							count,
							per_page: limit,
							current_page: page,
							total_pages: Math.ceil(TOTAL / limit),
						},
					},
				},
			};
		});
	}

	const list = async (limit?: number) => {
		const { result, error } = await callTransport(
			setup(),
			'apiRequestAllItems',
			{ method: 'GET', path: ['accounts'], query: { type: 'asset' } },
			limit,
		);
		expect(error).toBeUndefined();
		return result as Array<{ id: string }>;
	};

	it('fetches every page', async () => {
		serveList();
		const records = await list();
		expect(records).toHaveLength(TOTAL);
		expect(records[0].id).toBe('1');
		expect(records[TOTAL - 1].id).toBe(String(TOTAL));
		expect(server.requests.map((request) => request.query)).toEqual([
			'type=asset&limit=100&page=1',
			'type=asset&limit=100&page=2',
			'type=asset&limit=100&page=3',
		]);
	});

	it('stops at the limit, across pages', async () => {
		serveList();
		const records = await list(150);
		expect(records).toHaveLength(150);
		expect(records[149].id).toBe('150');
		expect(server.requests).toHaveLength(2);
	});

	it('asks for no more rows than the limit', async () => {
		serveList();
		const records = await list(5);
		expect(records.map((record) => record.id)).toEqual(['1', '2', '3', '4', '5']);
		expect(server.requests.map((request) => request.query)).toEqual(['type=asset&limit=5&page=1']);
	});
});

describe('several input items', () => {
	const cron = { resource: 'system', operation: 'runCron', cliToken: '={{ $json.token }}' };
	const items = [{ token: 'first' }, { token: 'bad' }, { token: 'third' }];

	function serveCron() {
		server.setHandler((request) =>
			request.path.endsWith('/bad')
				? { status: 500, body: { message: 'Invalid token', exception: 'FireflyException' } }
				: { body: { ran: request.path.split('/').pop() } },
		);
	}

	it('stops at the first failing item by default', async () => {
		serveCron();
		const run = await runNode({ ...setup(cron), items });
		expect(run.items).toBeUndefined();
		expect(run.error).toMatchObject({ message: 'Invalid token', httpCode: '500', itemIndex: 1 });
		expect(server.requests.map((request) => request.path)).toEqual([
			'/api/v1/cron/first',
			'/api/v1/cron/bad',
		]);
	});

	it.each(['continueRegularOutput', 'continueErrorOutput'] as const)(
		'returns an error item and carries on with onError "%s"',
		async (onError) => {
			serveCron();
			const run = await runNode({ ...setup(cron), items, onError });
			expect(run.error).toBeUndefined();
			expect(run.items).toEqual([
				{ json: { ran: 'first' }, pairedItem: { item: 0 }, hasError: false },
				{ json: { error: 'Invalid token' }, pairedItem: { item: 1 }, hasError: false },
				{ json: { ran: 'third' }, pairedItem: { item: 2 }, hasError: false },
			]);
			expect(server.requests).toHaveLength(3);
		},
	);
});

// These run the whole workflow engine, so they include what n8n does with the
// node's items afterwards.
describe('a failing item in a workflow', () => {
	const cron = { resource: 'system', operation: 'runCron', cliToken: '={{ $json.token }}' };
	const items = [
		{ token: 'first', keep: 1 },
		{ token: 'bad', keep: 2 },
		{ token: 'third', keep: 3 },
	];

	function serveCron() {
		server.setHandler((request) =>
			request.path.endsWith('/bad')
				? {
						status: 422,
						body: { message: 'The given data was invalid.', errors: { date: ['Not a date.'] } },
					}
				: { body: { ran: request.path.split('/').pop() } },
		);
	}

	it('stops the workflow by default', async () => {
		serveCron();
		const run = await runWorkflow({ ...setup(cron), items });
		expect(run.error).toMatchObject({
			name: 'NodeApiError',
			message: "Firefly III rejected the data: 'date': Not a date.",
			itemIndex: 1,
		});
		expect(run.outputs).toEqual([]);
	});

	it('goes to the error output with its input fields and the reason, the others to the main output', async () => {
		serveCron();
		const run = await runWorkflow({ ...setup(cron), items, onError: 'continueErrorOutput' });
		expect(run.error).toBeUndefined();
		expect(run.outputs).toHaveLength(2);
		expect(run.outputs[0].map((item) => item.json)).toEqual([{ ran: 'first' }, { ran: 'third' }]);
		expect(run.outputs[1].map((item) => item.json)).toEqual([
			{ token: 'bad', keep: 2, error: "Firefly III rejected the data: 'date': Not a date." },
		]);
		expect(run.outputs[1][0].pairedItem).toMatchObject({ item: 1 });
	});

	it('stays in the main output, with the reason, when errors continue on the regular output', async () => {
		serveCron();
		const run = await runWorkflow({ ...setup(cron), items, onError: 'continueRegularOutput' });
		expect(run.error).toBeUndefined();
		expect(run.outputs[0].map((item) => item.json)).toEqual([
			{ ran: 'first' },
			{ error: "Firefly III rejected the data: 'date': Not a date." },
			{ ran: 'third' },
		]);
	});
});

describe('a node saved by version 1 of the package', () => {
	const saved = {
		credentials: { baseUrl: 'http://127.0.0.1:1', accessToken: 'tok' },
		typeVersion: 1,
		parameters: { resource: 'about', operation: 'getSystemInfo' },
		items: [{ keep: 1 }, { keep: 2 }],
	};
	const reason = 'This node was created with n8n-nodes-fireflyiii 1.x and cannot run on version 2';

	it('fails with instructions and sends nothing', async () => {
		const run = await runWorkflow(saved);
		expect(run.error?.name).toBe('NodeOperationError');
		expect(run.error?.message).toBe(reason);
		expect(run.error?.description).toContain('MIGRATION.md');
		expect(run.outputs).toEqual([]);
		expect(server.requests).toHaveLength(0);
	});

	it('does not let the workflow carry on as if it had run, when set to continue', async () => {
		const toErrorOutput = await runWorkflow({ ...saved, onError: 'continueErrorOutput' });
		expect(toErrorOutput.outputs[0]).toEqual([]);
		expect(toErrorOutput.outputs[1].map((item) => item.json)).toEqual([
			{ keep: 1, error: reason },
			{ keep: 2, error: reason },
		]);

		const toMainOutput = await runWorkflow({ ...saved, onError: 'continueRegularOutput' });
		expect(toMainOutput.outputs[0].map((item) => item.json)).toEqual([
			{ error: reason },
			{ error: reason },
		]);
		expect(server.requests).toHaveLength(0);
	});
});

describe('picker searches', () => {
	it('ask the autocomplete endpoint with the credential of the node', async () => {
		server.setHandler(() => ({
			body: [
				{ id: '1', name: 'Checking', type: 'Asset account' },
				{ id: '2', name: 'Cheese shop', type: 'Expense account' },
			],
		}));
		const { results, error } = await searchList(setup(), 'searchAccounts', 'che');
		expect(error).toBeUndefined();
		expect(results).toEqual([
			{ name: 'Checking (Asset account)', value: '1' },
			{ name: 'Cheese shop (Expense account)', value: '2' },
		]);
		expect(server.requests[0]).toMatchObject({
			method: 'GET',
			path: '/api/v1/autocomplete/accounts',
			query: 'query=che&limit=50',
		});
		expect(server.requests[0].headers.authorization).toBe('Bearer tok');
	});

	it('report a rejected token instead of an empty list', async () => {
		server.setHandler(() => ({ status: 401, body: { message: 'Unauthenticated.' } }));
		const { results, error } = await searchList(setup(), 'searchBudgets', '');
		expect(results).toBeUndefined();
		expect(error).toMatchObject({ message: 'Firefly III rejected the credentials (HTTP 401)' });
	});
});
