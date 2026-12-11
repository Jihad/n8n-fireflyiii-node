import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { startMockServer } from '../support/mock-server.mjs';
import { runNode } from '../support/n8n-harness.mjs';

// The server presents a self-signed certificate, generated for this run.

let server: Awaited<ReturnType<typeof startMockServer>>;

beforeAll(async () => {
	server = await startMockServer({ tls: true });
});
afterAll(async () => {
	await server.close();
});
beforeEach(() => {
	server.reset();
});

const parameters = { resource: 'system', operation: 'getInfo' };

const tokenCredential = (ignoreSSLIssues: boolean) => ({
	baseUrl: server.url,
	accessToken: 'tok',
	ignoreSSLIssues,
});

const oAuth2Credential = (ignoreSSLIssues: boolean) => ({
	baseUrl: server.url,
	clientId: '7',
	clientSecret: 'client-secret',
	authUrl: `${server.url}/oauth/authorize`,
	accessTokenUrl: `${server.url}/oauth/token`,
	grantType: 'pkce',
	authentication: 'header',
	scope: '',
	ignoreSSLIssues,
	oauthTokenData: { token_type: 'Bearer', access_token: 'old-token', refresh_token: 'refresh-1' },
});

describe.each([
	['access token', 'accessToken', tokenCredential],
	['OAuth2', 'oAuth2', oAuth2Credential],
] as const)(
	'a self-signed certificate with the %s credential',
	(_label, authentication, credential) => {
		it('is refused by default, with a pointer to the switch', async () => {
			server.setHandler(() => ({ body: { data: { version: '6.4.0' } } }));
			const run = await runNode({ authentication, credentials: credential(false), parameters });
			expect(run.items).toBeUndefined();
			expect(run.error?.name).toBe('NodeApiError');
			expect(run.error?.description).toContain('turn on "Ignore SSL Issues" in the credential');
			expect(server.requests).toHaveLength(0);
		});

		it('is accepted when Ignore SSL Issues is on', async () => {
			server.setHandler(() => ({ body: { data: { version: '6.4.0' } } }));
			const run = await runNode({ authentication, credentials: credential(true), parameters });
			expect(run.error).toBeUndefined();
			expect(run.items?.[0].json).toEqual({ version: '6.4.0' });
			expect(server.requests).toHaveLength(1);
		});
	},
);

describe('an OAuth2 token refresh against a self-signed certificate', () => {
	it('works when Ignore SSL Issues is on', async () => {
		server.setHandler((request) => {
			if (request.path === '/oauth/token') {
				return {
					headers: { 'content-type': 'application/json' },
					body: { token_type: 'Bearer', access_token: 'new-token', refresh_token: 'refresh-2' },
				};
			}
			return request.headers.authorization === 'Bearer new-token'
				? { body: { data: { version: '6.4.0' } } }
				: { status: 401, body: { message: 'Unauthenticated.' } };
		});
		const run = await runNode({
			authentication: 'oAuth2',
			credentials: oAuth2Credential(true),
			parameters,
		});
		expect(run.error).toBeUndefined();
		expect(run.savedTokens).toHaveLength(1);
		expect(server.requests).toHaveLength(3);
	});
});
