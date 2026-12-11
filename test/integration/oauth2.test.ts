import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { startMockServer } from '../support/mock-server.mjs';
import type { MockReply } from '../support/mock-server.mjs';
import { callTransport, runNode, searchList } from '../support/n8n-harness.mjs';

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

/** A connected OAuth2 credential, as n8n stores it after the consent screen. */
const credentials = () => ({
	baseUrl: server.url,
	clientId: '7',
	clientSecret: 'client-secret',
	authUrl: `${server.url}/oauth/authorize`,
	accessTokenUrl: `${server.url}/oauth/token`,
	grantType: 'pkce',
	authentication: 'header',
	scope: '',
	authQueryParameters: '',
	ignoreSSLIssues: false,
	oauthTokenData: { token_type: 'Bearer', access_token: 'old-token', refresh_token: 'refresh-1' },
});
const setup = (parameters: Record<string, unknown> = {}) => ({
	authentication: 'oAuth2' as const,
	credentials: credentials(),
	parameters,
});
const getInfo = { resource: 'system', operation: 'getInfo' };

const newTokens = {
	token_type: 'Bearer',
	expires_in: 3600,
	access_token: 'new-token',
	refresh_token: 'refresh-2',
};

describe('a request with the OAuth2 credential', () => {
	it('sends the stored access token', async () => {
		server.setHandler(() => ({ body: { data: { version: '6.4.0' } } }));
		const run = await runNode(setup(getInfo));
		expect(run.error).toBeUndefined();
		expect(run.items?.[0].json).toEqual({ version: '6.4.0' });
		expect(run.savedTokens).toEqual([]);
		expect(server.requests).toHaveLength(1);
		expect(server.requests[0].headers).toMatchObject({
			authorization: 'Bearer old-token',
			accept: 'application/json',
		});
	});

	it('refreshes an expired token, stores the new one and repeats the request', async () => {
		server.setHandler((request) => {
			if (request.path === '/oauth/token') {
				return { body: newTokens, headers: { 'content-type': 'application/json' } };
			}
			return request.headers.authorization === 'Bearer new-token'
				? { body: { data: { version: '6.4.0' } } }
				: { status: 401, body: { message: 'Unauthenticated.' } };
		});

		const run = await runNode(setup(getInfo));

		expect(run.error).toBeUndefined();
		expect(run.items?.[0].json).toEqual({ version: '6.4.0' });
		expect(server.requests.map((request) => `${request.method} ${request.path}`)).toEqual([
			'GET /api/v1/about',
			'POST /oauth/token',
			'GET /api/v1/about',
		]);

		const refresh = new URLSearchParams(server.requests[1].body);
		expect(refresh.get('grant_type')).toBe('refresh_token');
		expect(refresh.get('refresh_token')).toBe('refresh-1');

		expect(run.savedTokens).toHaveLength(1);
		expect(run.savedTokens[0]).toMatchObject({
			access_token: 'new-token',
			refresh_token: 'refresh-2',
		});
	});

	it('refreshes for a write and a picker search too', async () => {
		server.setHandler((request) => {
			if (request.path === '/oauth/token') {
				return { body: newTokens, headers: { 'content-type': 'application/json' } };
			}
			if (request.headers.authorization !== 'Bearer new-token') {
				return { status: 401, body: { message: 'Unauthenticated.' } };
			}
			return request.method === 'POST' ? { body: { data: { id: '9' } } } : { body: [] };
		});

		const write = await callTransport(setup(), 'apiRequest', {
			method: 'POST',
			path: ['tags'],
			body: { tag: 'Groceries' },
		});
		expect(write.error).toBeUndefined();
		expect(write.result).toEqual({ data: { id: '9' } });
		expect(JSON.parse(server.requests[2].body)).toEqual({ tag: 'Groceries' });

		server.requests.length = 0;
		const search = await searchList(setup(), 'searchTags', 'gro');
		expect(search.error).toBeUndefined();
		expect(server.requests.map((request) => request.path)).toEqual([
			'/api/v1/autocomplete/tags',
			'/oauth/token',
			'/api/v1/autocomplete/tags',
		]);
	});

	it('refreshes for a request for a file as well', async () => {
		server.setHandler((request): MockReply => {
			if (request.path === '/oauth/token') {
				return { body: newTokens, headers: { 'content-type': 'application/json' } };
			}
			return request.headers.authorization === 'Bearer new-token'
				? {
						body: Buffer.from('id\n'),
						headers: { 'content-disposition': 'attachment; filename=export.csv' },
					}
				: { status: 401, body: { message: 'Unauthenticated.' } };
		});

		const { result, error, savedTokens } = await callTransport(setup(), 'apiRequestFile', {
			method: 'GET',
			path: ['data', 'export', 'accounts'],
		});

		expect(error).toBeUndefined();
		expect(result).toMatchObject({ fileName: 'export.csv' });
		expect(savedTokens).toHaveLength(1);
		expect(server.requests.map((request) => request.path)).toEqual([
			'/api/v1/data/export/accounts',
			'/oauth/token',
			'/api/v1/data/export/accounts',
		]);
	});

	it('reports rejected credentials when the new token is refused as well', async () => {
		server.setHandler((request) =>
			request.path === '/oauth/token'
				? { body: newTokens, headers: { 'content-type': 'application/json' } }
				: { status: 401, body: { message: 'Unauthenticated.' } },
		);
		const run = await runNode(setup(getInfo));
		expect(run.error).toMatchObject({
			name: 'NodeApiError',
			message: 'Firefly III rejected the credentials (HTTP 401)',
			httpCode: '401',
			itemIndex: 0,
		});
		expect(run.error?.description).toContain('Reconnect the OAuth2 credential');
		expect(server.requests).toHaveLength(3);
	});

	it('says that the credential is not connected, instead of failing inside n8n', async () => {
		const unconnected: Record<string, unknown> = credentials();
		delete unconnected.oauthTokenData;
		const run = await runNode({
			authentication: 'oAuth2',
			credentials: unconnected,
			parameters: getInfo,
		});
		expect(run.error).toMatchObject({
			name: 'NodeOperationError',
			message: 'The Firefly III OAuth2 credential is not connected',
			itemIndex: 0,
		});
		expect(server.requests).toHaveLength(0);
	});

	it('reports a refresh token that was revoked as a credential to reconnect', async () => {
		server.setHandler((request) =>
			request.path === '/oauth/token'
				? {
						status: 400,
						headers: { 'content-type': 'application/json' },
						body: { error: 'invalid_grant', error_description: 'The refresh token is invalid.' },
					}
				: { status: 401, body: { message: 'Unauthenticated.' } },
		);
		const run = await runNode(setup(getInfo));
		expect(run.error?.name).toBe('NodeApiError');
		expect(run.error?.message).not.toBe('Firefly III rejected the credentials (HTTP 401)');
		expect(`${run.error?.message} ${run.error?.description}`).toMatch(/reconnect/i);
		expect(run.savedTokens).toEqual([]);
	});

	it('does not follow a redirect on a write', async () => {
		server.setHandler(() => ({ status: 302, headers: { location: '/login' } }));
		const { error } = await callTransport(setup(), 'apiRequestNoContent', {
			method: 'DELETE',
			path: ['tags', 9],
		});
		expect(error).toMatchObject({ httpCode: '302' });
		expect(server.requests).toHaveLength(1);
	});

	it('reports the validation messages of a 422', async () => {
		server.setHandler(() => ({
			status: 422,
			body: { message: 'The given data was invalid.', errors: { tag: ['The tag is required.'] } },
		}));
		const { error } = await callTransport(setup(), 'apiRequest', {
			method: 'POST',
			path: ['tags'],
			body: {},
			itemIndex: 1,
		});
		expect(error).toMatchObject({
			message: "Firefly III rejected the data: 'tag': The tag is required.",
			description: 'The given data was invalid.',
			httpCode: '422',
			itemIndex: 1,
		});
		expect(server.requests).toHaveLength(1);
	});
});
