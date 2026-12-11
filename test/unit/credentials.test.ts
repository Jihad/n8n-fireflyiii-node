import type { ICredentialDataDecryptedObject, IHttpRequestOptions } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';

import { FireflyiiiApi } from '../../credentials/FireflyiiiApi.credentials';
import { FireflyiiiOAuth2Api } from '../../credentials/FireflyiiiOAuth2Api.credentials';

const request = (): IHttpRequestOptions => ({
	method: 'GET',
	url: 'https://firefly.test/api/v1/about',
	headers: { Accept: 'application/json' },
});

async function authenticate(
	credentials: ICredentialDataDecryptedObject,
	options: IHttpRequestOptions = request(),
): Promise<IHttpRequestOptions> {
	const credential = new FireflyiiiApi();
	if (typeof credential.authenticate !== 'function') {
		throw new Error('The credential must authenticate with a function');
	}
	return await credential.authenticate(credentials, options);
}

describe('Firefly III API credential', () => {
	it('sends the token as a bearer token', async () => {
		const options = await authenticate({ accessToken: 'abc.def.ghi' });
		expect(options.headers).toEqual({
			Accept: 'application/json',
			Authorization: 'Bearer abc.def.ghi',
		});
		expect(options.url).toBe('https://firefly.test/api/v1/about');
	});

	it('accepts a token pasted with a Bearer prefix or line breaks', async () => {
		const options = await authenticate({ accessToken: ' Bearer abc.\ndef.\r\nghi ' });
		expect(options.headers?.Authorization).toBe('Bearer abc.def.ghi');
	});

	it('adds the custom headers', async () => {
		const options = await authenticate({
			accessToken: 'tok',
			customHeaders: {
				headers: [
					{ name: 'CF-Access-Client-Id', value: 'id.access' },
					{ name: ' CF-Access-Client-Secret ', value: 'secret' },
					{ name: '  ', value: 'ignored' },
				],
			},
		});
		expect(options.headers).toEqual({
			'CF-Access-Client-Id': 'id.access',
			'CF-Access-Client-Secret': 'secret',
			Accept: 'application/json',
			Authorization: 'Bearer tok',
		});
	});

	it('never lets a custom header replace the token or a header of the request', async () => {
		const options = await authenticate({
			accessToken: 'tok',
			customHeaders: {
				headers: [
					{ name: 'authorization', value: 'Basic nope' },
					{ name: 'ACCEPT', value: 'text/html' },
				],
			},
		});
		expect(options.headers).toEqual({
			Accept: 'application/json',
			Authorization: 'Bearer tok',
		});
	});

	it('refuses custom headers that describe the connection rather than the caller', async () => {
		const options = await authenticate({
			accessToken: 'tok',
			customHeaders: {
				headers: [
					{ name: 'Host', value: 'evil.example' },
					{ name: 'Content-Length', value: '1' },
					{ name: 'transfer-encoding', value: 'chunked' },
					{ name: 'Connection', value: 'close' },
					{ name: 'X-Kept', value: 'yes' },
				],
			},
		});
		expect(options.headers).toEqual({
			'X-Kept': 'yes',
			Accept: 'application/json',
			Authorization: 'Bearer tok',
		});
	});

	it('gives the same request when n8n authenticates it a second time, as it does after a 401', async () => {
		const credentials = {
			accessToken: 'tok',
			customHeaders: { headers: [{ name: 'CF-Access-Client-Id', value: 'id.access' }] },
		};
		const once = await authenticate(credentials);
		const twice = await authenticate(credentials, once);
		expect(twice).toEqual(once);
	});

	it('survives a custom headers value that is not a list', async () => {
		for (const customHeaders of [undefined, {}, { headers: 'x' }, 'x']) {
			const options = await authenticate({ accessToken: 'tok', customHeaders } as never);
			expect(options.headers?.Authorization).toBe('Bearer tok');
		}
	});

	it('turns certificate checks off only when asked', async () => {
		expect(
			(await authenticate({ accessToken: 't', ignoreSSLIssues: true }))
				.skipSslCertificateValidation,
		).toBe(true);
		expect('skipSslCertificateValidation' in (await authenticate({ accessToken: 't' }))).toBe(
			false,
		);
	});

	it('does not change the request it was given', async () => {
		const original = request();
		await authenticate({ accessToken: 'tok' }, original);
		expect(original).toEqual(request());
	});

	it('tests the connection with a request to the current user, without following redirects', () => {
		const { test } = new FireflyiiiApi();
		expect(test.request).toMatchObject({
			url: '/api/v1/about/user',
			disableFollowRedirect: true,
		});
		expect(test.request.baseURL).toContain('$credentials.baseUrl');
	});

	it('masks the token and the header values', () => {
		const { properties } = new FireflyiiiApi();
		const byName = Object.fromEntries(properties.map((property) => [property.name, property]));
		expect(byName.accessToken.typeOptions).toEqual({ password: true });
		const header = (
			byName.customHeaders.options?.[0] as { values: Array<{ name: string; typeOptions?: object }> }
		).values;
		expect(header.find((field) => field.name === 'value')?.typeOptions).toEqual({ password: true });
	});
});

describe('Firefly III OAuth2 credential', () => {
	const credential = new FireflyiiiOAuth2Api();
	const byName = Object.fromEntries(
		credential.properties.map((property) => [property.name, property]),
	);

	it('keeps the type name saved connections refer to', () => {
		expect(credential.name).toBe('fireflyiiiOAuth2Api');
		expect(credential.extends).toEqual(['oAuth2Api']);
	});

	it('keeps the PKCE grant with header authentication', () => {
		expect(byName.grantType).toMatchObject({ type: 'hidden', default: 'pkce' });
		expect(byName.authentication).toMatchObject({ type: 'hidden', default: 'header' });
		expect(byName.scope).toMatchObject({ type: 'hidden', default: '' });
	});

	it("does not pre-fill the OAuth addresses with a host that is not the user's", () => {
		// A field left at a placeholder host would send the client secret there.
		for (const name of ['authUrl', 'accessTokenUrl']) {
			expect(byName[name], name).toMatchObject({ default: '', required: true });
			expect(byName[name].placeholder, name).toContain('firefly.example.com');
		}
	});

	it('has its own Ignore SSL Issues switch under the name n8n reads', () => {
		expect(byName.ignoreSSLIssues).toMatchObject({ type: 'boolean', default: false });
	});

	it('keeps the fields saved connections already hold', () => {
		for (const name of ['baseUrl', 'clientId', 'clientSecret', 'authUrl', 'accessTokenUrl']) {
			expect(byName[name], name).toBeDefined();
		}
		expect(byName.clientSecret.typeOptions).toEqual({ password: true });
	});
});
