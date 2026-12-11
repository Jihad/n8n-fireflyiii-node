import { NodeApiError, NodeOperationError } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';

import {
	apiRequest,
	apiRequestAllItems,
	apiRequestFile,
	apiRequestNoContent,
	apiRequestUpload,
	buildQuery,
	describeFieldErrors,
	encodePathSegment,
	fileNameOf,
	normalizeBaseUrl,
} from '../../nodes/FireFlyIII/transport';
import { failure } from '../support/expect-error';
import {
	fakeExecute,
	fakeLoadOptions,
	fakeNode,
	httpError,
	networkError,
} from '../support/fake-context';

describe('normalizeBaseUrl', () => {
	it('trims and removes trailing slashes', () => {
		expect(normalizeBaseUrl('  https://firefly.example.com// ')).toBe(
			'https://firefly.example.com',
		);
	});

	it('keeps a sub-path', () => {
		expect(normalizeBaseUrl('http://host:8080/firefly/')).toBe('http://host:8080/firefly');
	});

	it('removes a pasted /api or /api/v1 ending, which the node adds itself', () => {
		expect(normalizeBaseUrl('https://firefly.example.com/api/v1/')).toBe(
			'https://firefly.example.com',
		);
		expect(normalizeBaseUrl('https://firefly.example.com/api')).toBe('https://firefly.example.com');
		expect(normalizeBaseUrl('https://host/firefly/API/v1')).toBe('https://host/firefly');
		expect(normalizeBaseUrl('https://host/apiary')).toBe('https://host/apiary');
	});

	it('keeps the port and an IPv6 host', () => {
		expect(normalizeBaseUrl('http://[::1]:8080/')).toBe('http://[::1]:8080');
		expect(normalizeBaseUrl('HTTPS://Firefly.Example.com')).toBe('https://firefly.example.com');
	});

	it.each([
		'',
		'   ',
		'firefly.example.com',
		'ftp://firefly.example.com',
		'https://',
		// Each of these would send requests somewhere else, or replace the access token.
		'https://firefly.example.com/?x=1',
		'https://firefly.example.com/#top',
		'https://firefly.example.com?',
		'https://user:password@firefly.example.com',
		'https://user@firefly.example.com',
		'https://firefly.example.com/a b',
		42,
		null,
	])('rejects %j', (value) => {
		expect(normalizeBaseUrl(value)).toBeUndefined();
	});
});

describe('encodePathSegment', () => {
	it('encodes characters that would change the address', () => {
		expect(encodePathSegment('#vacation')).toBe('%23vacation');
		expect(encodePathSegment('home/garden')).toBe('home%2Fgarden');
		expect(encodePathSegment('a b?c')).toBe('a%20b%3Fc');
	});

	it('accepts numbers and trims text', () => {
		expect(encodePathSegment(5)).toBe('5');
		expect(encodePathSegment(' 5 ')).toBe('5');
	});

	it('rejects text that cannot be written in a URL', () => {
		expect(encodePathSegment('a\uD800b')).toBeUndefined();
	});

	it.each(['', '   ', '.', '..', '../accounts/5', 'a/../b', '..\\accounts', './x'])(
		'rejects %j',
		(value) => {
			expect(encodePathSegment(value)).toBeUndefined();
		},
	);
});

describe('buildQuery', () => {
	it('leaves out empty values and keeps zero and false', () => {
		expect(buildQuery({ a: undefined, b: null, c: '', d: 0, e: false, f: 'x' })).toBe(
			'd=0&e=false&f=x',
		);
	});

	it('writes booleans as true and false', () => {
		expect(buildQuery({ force: true })).toBe('force=true');
	});

	it('writes arrays as repeated bracket keys', () => {
		expect(buildQuery({ accounts: [1, '2'], empty: [] })).toBe('accounts%5B%5D=1&accounts%5B%5D=2');
	});

	it('encodes keys and values', () => {
		expect(buildQuery({ query: 'a&b=c d' })).toBe('query=a%26b%3Dc%20d');
	});

	it('does not double the brackets of a key that already has them', () => {
		expect(buildQuery({ 'accounts[]': [1, 2] })).toBe('accounts%5B%5D=1&accounts%5B%5D=2');
	});

	it('survives text that cannot be encoded', () => {
		expect(buildQuery({ query: 'a\uD800b' })).toBe('query=a%EF%BF%BDb');
	});

	it('returns an empty string for no parameters', () => {
		expect(buildQuery(undefined)).toBe('');
	});
});

describe('describeFieldErrors', () => {
	it('lists each field with its messages', () => {
		expect(
			describeFieldErrors({
				'transactions.0.amount': ['The amount field is required.'],
				name: ['Too short.', 'Already in use.'],
			}),
		).toBe(
			"'transactions.0.amount': The amount field is required.; 'name': Too short. Already in use.",
		);
	});

	it('returns nothing for a missing or empty map', () => {
		expect(describeFieldErrors(undefined)).toBeUndefined();
		expect(describeFieldErrors({})).toBeUndefined();
		expect(describeFieldErrors('nope')).toBeUndefined();
	});
});

describe('request building', () => {
	it('sends a GET with only an Accept header, and follows no redirect', async () => {
		const { context, requests } = fakeExecute({ reply: () => ({ body: { data: [] } }) });
		await apiRequest(context, { method: 'GET', path: ['accounts'], query: { type: 'asset' } });

		expect(requests).toHaveLength(1);
		expect(requests[0].credentialType).toBe('fireflyiiiApi');
		expect(requests[0].options).toEqual({
			method: 'GET',
			url: 'https://firefly.test/api/v1/accounts?type=asset',
			headers: { Accept: 'application/json' },
			json: true,
			returnFullResponse: true,
			disableFollowRedirect: true,
		});
	});

	it.each(['GET', 'POST', 'PUT', 'DELETE'] as const)(
		'never follows a redirect on %s',
		async (method) => {
			const { context, requests } = fakeExecute();
			await apiRequestNoContent(context, { method, path: ['tags', 1] });
			expect(requests[0].options.disableFollowRedirect).toBe(true);
		},
	);

	it('sends a POST body as JSON and does not follow redirects', async () => {
		const { context, requests } = fakeExecute();
		await apiRequest(context, { method: 'POST', path: ['tags'], body: { tag: 'x' } });

		expect(requests[0].options).toMatchObject({
			method: 'POST',
			url: 'https://firefly.test/api/v1/tags',
			headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
			body: { tag: 'x' },
			disableFollowRedirect: true,
		});
	});

	it('keeps the JSON content type on a write without a body', async () => {
		const { context, requests } = fakeExecute({ reply: () => ({ statusCode: 204, body: '' }) });
		await apiRequestNoContent(context, { method: 'POST', path: ['rules', 7, 'trigger'] });

		expect(requests[0].options.headers).toEqual({
			Accept: 'application/json',
			'Content-Type': 'application/json',
		});
		expect('body' in requests[0].options).toBe(false);
		expect(requests[0].options.disableFollowRedirect).toBe(true);
	});

	it('sends a DELETE without a body or content type', async () => {
		const { context, requests } = fakeExecute({ reply: () => ({ statusCode: 204, body: '' }) });
		await apiRequestNoContent(context, { method: 'DELETE', path: ['accounts', '5'] });

		expect(requests[0].options).toEqual({
			method: 'DELETE',
			url: 'https://firefly.test/api/v1/accounts/5',
			headers: { Accept: 'application/json' },
			json: true,
			returnFullResponse: true,
			disableFollowRedirect: true,
		});
	});

	it('ignores a body given to a GET or DELETE', async () => {
		const { context, requests } = fakeExecute();
		await apiRequest(context, { method: 'GET', path: ['about'], body: { a: 1 } });
		expect('body' in requests[0].options).toBe(false);
	});

	it('encodes each path segment', async () => {
		const { context, requests } = fakeExecute();
		await apiRequest(context, { method: 'GET', path: ['tags', '#vacation'] });
		expect(requests[0].options.url).toBe('https://firefly.test/api/v1/tags/%23vacation');
	});

	it('adds the trace ID header when given', async () => {
		const { context, requests } = fakeExecute();
		const traceId = '123e4567-e89b-12d3-a456-426614174000';
		await apiRequest(context, { method: 'GET', path: ['about'], traceId });
		expect(requests[0].options.headers).toEqual({
			Accept: 'application/json',
			'X-Trace-Id': traceId,
		});
	});

	it('uses the OAuth2 credential when the node is set to OAuth2', async () => {
		const { context, requests } = fakeExecute({ parameters: { authentication: 'oAuth2' } });
		await apiRequest(context, { method: 'GET', path: ['about'] });
		expect(requests[0].credentialType).toBe('fireflyiiiOAuth2Api');
	});

	it('reads the authentication mode in a picker search', async () => {
		const tokenMode = fakeLoadOptions();
		await apiRequest(tokenMode.context, { method: 'GET', path: ['about'] });
		expect(tokenMode.requests[0].credentialType).toBe('fireflyiiiApi');

		const oauthMode = fakeLoadOptions({ parameters: { authentication: 'oAuth2' } });
		await apiRequest(oauthMode.context, { method: 'GET', path: ['about'] });
		expect(oauthMode.requests[0].credentialType).toBe('fireflyiiiOAuth2Api');
	});

	it('passes Ignore SSL Issues on explicitly', async () => {
		const on = fakeExecute({
			credentials: { baseUrl: 'https://firefly.test', ignoreSSLIssues: true },
		});
		await apiRequest(on.context, { method: 'GET', path: ['about'] });
		expect(on.requests[0].options.skipSslCertificateValidation).toBe(true);

		const off = fakeExecute({
			credentials: { baseUrl: 'https://firefly.test', ignoreSSLIssues: false },
		});
		await apiRequest(off.context, { method: 'GET', path: ['about'] });
		expect('skipSslCertificateValidation' in off.requests[0].options).toBe(false);
	});

	it('accepts a base URL with a trailing slash and a sub-path', async () => {
		const { context, requests } = fakeExecute({
			credentials: { baseUrl: 'http://host:8080/firefly/' },
		});
		await apiRequest(context, { method: 'GET', path: ['about'] });
		expect(requests[0].options.url).toBe('http://host:8080/firefly/api/v1/about');
	});

	it('stops before sending when the base URL is not a URL', async () => {
		const { context, requests } = fakeExecute({ credentials: { baseUrl: 'firefly.local' } });
		const error = await failure(
			apiRequest(context, { method: 'GET', path: ['about'], itemIndex: 2 }),
		);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toContain('Base URL');
		expect(error.context.itemIndex).toBe(2);
		expect(requests).toHaveLength(0);
	});

	it.each([[['accounts', '']], [['accounts', '../budgets']], [['tags', '..']]])(
		'stops before sending for the path %j',
		async (path) => {
			const { context, requests } = fakeExecute();
			const error = await failure(apiRequest(context, { method: 'GET', path, itemIndex: 1 }));
			expect(error).toBeInstanceOf(NodeOperationError);
			expect(error.context.itemIndex).toBe(1);
			expect(requests).toHaveLength(0);
		},
	);
});

describe('responses', () => {
	it('returns a JSON object or array', async () => {
		const object = fakeExecute({ reply: () => ({ body: { data: { id: '1' } } }) });
		expect(await apiRequest(object.context, { method: 'GET', path: ['about'] })).toEqual({
			data: { id: '1' },
		});

		const array = fakeExecute({ reply: () => ({ body: [{ id: '1' }] }) });
		expect(
			await apiRequest(array.context, { method: 'GET', path: ['autocomplete', 'tags'] }),
		).toEqual([{ id: '1' }]);
	});

	it('rejects a successful reply that is not JSON', async () => {
		const { context } = fakeExecute({
			reply: () => ({ body: '<html>Sign in</html>', headers: { 'content-type': 'text/html' } }),
		});
		const error = await failure(
			apiRequest(context, { method: 'GET', path: ['about'], itemIndex: 4 }),
		);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('Firefly III did not answer with JSON');
		expect(error.description).toContain('text/html');
		expect(error.context.itemIndex).toBe(4);
	});

	it('rejects an empty reply where a document is expected', async () => {
		const { context } = fakeExecute({ reply: () => ({ statusCode: 204, body: '' }) });
		const error = await failure(apiRequest(context, { method: 'GET', path: ['about'] }));
		expect(error.message).toBe('Firefly III did not answer with JSON');
	});

	it('accepts an empty or JSON reply where none is needed', async () => {
		for (const reply of [
			{ statusCode: 204, body: '' },
			{ statusCode: 204, body: undefined },
			{ statusCode: 200, body: { ok: true } },
		]) {
			const { context } = fakeExecute({ reply: () => reply });
			await expect(
				apiRequestNoContent(context, { method: 'DELETE', path: ['tags', '1'] }),
			).resolves.toBeUndefined();
		}
	});

	it('rejects a page of text where no content is needed', async () => {
		const { context } = fakeExecute({
			reply: () => ({ statusCode: 200, body: '<html>Sign in</html>' }),
		});
		const error = await failure(
			apiRequestNoContent(context, { method: 'DELETE', path: ['tags', '1'] }),
		);
		expect(error.message).toBe('Firefly III did not answer with JSON');
	});
});

describe('errors', () => {
	it('reports a validation error with the failing fields', async () => {
		const body = {
			message: 'The given data was invalid.',
			errors: { 'transactions.0.amount': ['The amount field is required.'] },
		};
		const { context } = fakeExecute({
			reply: () => {
				throw httpError(422, body);
			},
		});
		const error = await failure(
			apiRequest(context, { method: 'POST', path: ['transactions'], body: {}, itemIndex: 3 }),
		);

		expect(error).toBeInstanceOf(NodeApiError);
		// The fields are part of the message: it is all an AI agent or an error item shows.
		expect(error.message).toBe(
			"Firefly III rejected the data: 'transactions.0.amount': The amount field is required.",
		);
		expect(error.description).toBe('The given data was invalid.');
		expect((error as NodeApiError).httpCode).toBe('422');
		expect(error.context.itemIndex).toBe(3);
		expect(error.context.data).toEqual(body);
	});

	it("uses Firefly III's message for a missing record", async () => {
		const { context } = fakeExecute({
			reply: () => {
				throw httpError(404, { message: 'Resource not found', exception: 'NotFoundHttpException' });
			},
		});
		const error = await failure(apiRequest(context, { method: 'GET', path: ['accounts', '999'] }));
		expect(error.message).toBe('Resource not found');
		expect((error as NodeApiError).httpCode).toBe('404');
	});

	it('explains a rejected access token', async () => {
		const { context } = fakeExecute({
			reply: () => {
				throw httpError(401, { message: 'Unauthenticated.' });
			},
		});
		const error = await failure(apiRequest(context, { method: 'GET', path: ['about'] }));
		expect(error.message).toBe('Firefly III rejected the credentials (HTTP 401)');
		expect(error.description).toContain('Personal Access Token');
	});

	it('explains a rejected OAuth2 connection', async () => {
		const { context } = fakeExecute({
			parameters: { authentication: 'oAuth2' },
			reply: () => {
				throw httpError(401, { message: 'Unauthenticated.' });
			},
		});
		const error = await failure(apiRequest(context, { method: 'GET', path: ['about'] }));
		expect(error.description).toContain('Reconnect the OAuth2 credential');
	});

	it('explains a redirect and leaves the query string of its target out', async () => {
		const { context } = fakeExecute({
			reply: () => {
				throw httpError(302, '', { location: 'https://sso.example.com/login?rd=secret' });
			},
		});
		const error = await failure(
			apiRequest(context, { method: 'POST', path: ['transactions'], body: {}, itemIndex: 0 }),
		);
		expect(error.message).toBe('Firefly III answered with a redirect (HTTP 302)');
		expect(error.description).toContain('to https://sso.example.com/login and was not followed');
		expect(error.description).not.toContain('secret');
		expect((error as NodeApiError).httpCode).toBe('302');
	});

	it.each([301, 303, 307, 308])('treats HTTP %i as a redirect too', async (status) => {
		const { context } = fakeExecute({
			reply: () => {
				throw httpError(status, '', { location: '/login#frag' });
			},
		});
		const error = await failure(apiRequest(context, { method: 'GET', path: ['about'] }));
		expect(error.message).toBe(`Firefly III answered with a redirect (HTTP ${status})`);
		expect(error.description).toContain('to /login and was not followed');
	});

	it.each([
		[401, '<html>Sign in to Authelia</html>'],
		[403, '<html>Forbidden</html>'],
		[404, '<html>nginx: not found</html>'],
		[502, '<html>Bad Gateway</html>'],
		[503, ''],
	])(
		'says that an HTTP %i that is not JSON did not come from Firefly III',
		async (status, body) => {
			const { context } = fakeExecute({
				reply: () => {
					throw httpError(status, body);
				},
			});
			const error = await failure(
				apiRequest(context, { method: 'GET', path: ['about'], itemIndex: 1 }),
			);
			expect((error as NodeApiError).httpCode).toBe(String(status));
			expect(error.message).toBe(
				`The server answered with HTTP ${status}, but not from the Firefly III API`,
			);
			expect(error.description).toContain('reverse proxy');
			expect(error.description).not.toContain('Personal Access Token');
			expect(error.context.itemIndex).toBe(1);
		},
	);

	it('keeps the message of a connection failure and adds where it failed', async () => {
		const { context } = fakeExecute({
			reply: () => {
				throw networkError('ECONNREFUSED', 'connect ECONNREFUSED 127.0.0.1:1');
			},
		});
		const error = await failure(
			apiRequest(context, { method: 'GET', path: ['about'], itemIndex: 5 }),
		);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).not.toBe('');
		expect(`${error.message} ${error.description}`).toContain('ECONNREFUSED 127.0.0.1:1');
		expect((error as NodeApiError).httpCode).toBeNull();
		expect(error.context.itemIndex).toBe(5);
	});

	it('names a timeout as one', async () => {
		const { context } = fakeExecute({
			reply: () => {
				throw networkError('ECONNABORTED', 'timeout of 300000ms exceeded');
			},
		});
		const error = await failure(apiRequest(context, { method: 'GET', path: ['about'] }));
		expect(error.message).toBe('The request to Firefly III timed out');
		expect(error.description).toBe('timeout of 300000ms exceeded');
	});

	it('leaves out failure text that holds an address, which could carry a secret', async () => {
		const { context } = fakeExecute({
			reply: () => {
				throw networkError('EFAIL', 'failed for https://firefly.test/api/v1/cron/secret-token');
			},
		});
		const error = await failure(
			apiRequest(context, { method: 'GET', path: ['cron', 'secret-token'] }),
		);
		expect(error.description ?? '').not.toContain('secret-token');
	});

	it("keeps n8n's marker on an OAuth2 credential that must be reconnected", async () => {
		const reconnect = new NodeApiError(
			fakeNode(),
			{},
			{
				message: 'The credential needs to be reconnected',
				description: 'Open the credential and connect it again.',
				level: 'warning',
				failure: { cause: 'credential-invalid' },
			},
		);
		const { context } = fakeExecute({
			parameters: { authentication: 'oAuth2' },
			reply: () => {
				throw reconnect;
			},
		});
		const error = await failure(
			apiRequest(context, { method: 'GET', path: ['about'], itemIndex: 2 }),
		);
		expect(error.message).toBe('The credential needs to be reconnected');
		expect(error.description).toBe('Open the credential and connect it again.');
		expect(error).toMatchObject({ level: 'warning', failure: { cause: 'credential-invalid' } });
		expect(error.context.itemIndex).toBe(2);
	});

	it('stops before sending when the OAuth2 credential was never connected', async () => {
		const { context, requests } = fakeExecute({
			parameters: { authentication: 'oAuth2' },
			credentials: { baseUrl: 'https://firefly.test', clientId: '7' },
		});
		const error = await failure(
			apiRequest(context, { method: 'GET', path: ['about'], itemIndex: 4 }),
		);
		expect(error.message).toBe('The Firefly III OAuth2 credential is not connected');
		expect(error.context.itemIndex).toBe(4);
		expect(requests).toHaveLength(0);
	});

	it('points at Ignore SSL Issues for a certificate failure', async () => {
		const { context } = fakeExecute({
			reply: () => {
				throw networkError('DEPTH_ZERO_SELF_SIGNED_CERT', 'self-signed certificate');
			},
		});
		const error = await failure(apiRequest(context, { method: 'GET', path: ['about'] }));
		expect(error.description).toContain('Ignore SSL Issues');
	});
});

describe('apiRequestAllItems', () => {
	const page = (current: number, total: number, rows: number) => ({
		body: {
			data: Array.from({ length: rows }, (_, index) => ({ id: `${current}-${index}` })),
			meta: { pagination: { current_page: current, total_pages: total } },
		},
	});
	const queries = (requests: Array<{ options: { url: string } }>) =>
		requests.map((request) => request.options.url.split('?')[1]);

	it('walks every page when no limit is given', async () => {
		const { context, requests } = fakeExecute({
			reply: (_request, index) => page(index + 1, 3, index === 2 ? 10 : 100),
		});
		const rows = await apiRequestAllItems(context, {
			method: 'GET',
			path: ['transactions'],
			query: { type: 'withdrawal' },
		});

		expect(rows).toHaveLength(210);
		expect(queries(requests)).toEqual([
			'type=withdrawal&limit=100&page=1',
			'type=withdrawal&limit=100&page=2',
			'type=withdrawal&limit=100&page=3',
		]);
	});

	it('asks for only as many rows as a small limit needs', async () => {
		const { context, requests } = fakeExecute({ reply: () => page(1, 40, 2) });
		const rows = await apiRequestAllItems(context, { method: 'GET', path: ['accounts'] }, 2);
		expect(rows).toHaveLength(2);
		expect(queries(requests)).toEqual(['limit=2&page=1']);
	});

	it('stops in the middle of a page once the limit is met', async () => {
		const { context, requests } = fakeExecute({
			reply: (_request, index) => page(index + 1, 5, 100),
		});
		const rows = await apiRequestAllItems(context, { method: 'GET', path: ['accounts'] }, 150);
		expect(rows).toHaveLength(150);
		expect(queries(requests)).toEqual(['limit=100&page=1', 'limit=100&page=2']);
	});

	it('treats a reply without pagination as one page', async () => {
		const { context, requests } = fakeExecute({
			reply: () => ({ body: { data: [{ id: '1' }, { id: '2' }] } }),
		});
		const rows = await apiRequestAllItems(context, { method: 'GET', path: ['rules'] });
		expect(rows).toEqual([{ id: '1' }, { id: '2' }]);
		expect(requests).toHaveLength(1);
	});

	it('stops on an empty page even if more are announced', async () => {
		const { context, requests } = fakeExecute({ reply: () => page(1, 99, 0) });
		expect(await apiRequestAllItems(context, { method: 'GET', path: ['bills'] })).toEqual([]);
		expect(requests).toHaveLength(1);
	});

	it('stops with an error when the server ignores the page it was asked for', async () => {
		// Without this the same page would be read again and again.
		const { context, requests } = fakeExecute({ reply: () => page(1, 3, 2) });
		const error = await failure(
			apiRequestAllItems(context, { method: 'GET', path: ['bills'], itemIndex: 6 }),
		);
		expect(error.message).toBe('Firefly III returned page 1 when page 2 was asked for');
		expect(error.context.itemIndex).toBe(6);
		expect(requests).toHaveLength(2);
	});

	it('counts pages itself when the server does not say which page it sent', async () => {
		const { context, requests } = fakeExecute({
			reply: (_request, index) => ({
				body: { data: [{ id: String(index) }], meta: { pagination: { total_pages: 3 } } },
			}),
		});
		const records = await apiRequestAllItems(context, { method: 'GET', path: ['bills'] });
		expect(records).toHaveLength(3);
		expect(requests).toHaveLength(3);
	});

	it('sends nothing for a limit of zero', async () => {
		const { context, requests } = fakeExecute();
		expect(await apiRequestAllItems(context, { method: 'GET', path: ['bills'] }, 0)).toEqual([]);
		expect(requests).toHaveLength(0);
	});
});

describe('fileNameOf', () => {
	it.each([
		['attachment; filename=2026-12-11-export-accounts.csv', '2026-12-11-export-accounts.csv'],
		['attachment; filename="Invoice 12.pdf"', 'Invoice 12.pdf'],
		['attachment; filename="a;b \\"c\\".txt"', 'a;b "c".txt'],
		['Attachment;FileName = report.csv ; size=4', 'report.csv'],
		// Only the last part of a path: the name must not lead out of a folder.
		['attachment; filename="../../etc/passwd"', 'passwd'],
		['attachment; filename="C:\\\\temp\\\\x.csv"', 'x.csv'],
	])('reads %j', (header, name) => {
		expect(fileNameOf(header)).toBe(name);
	});

	it.each(['', 'attachment', 'attachment; filename=', 'attachment; filename=".."', 'inline'])(
		'finds no name in %j',
		(header) => {
			expect(fileNameOf(header)).toBeUndefined();
		},
	);
});

describe('apiRequestFile', () => {
	const csv = Buffer.from('id,name\n1,"Caf\u00e9"\n', 'utf8');
	const download = (body: unknown = csv, name = 'filename=2026-12-11-export-accounts.csv') => ({
		headers: {
			'content-type': 'application/octet-stream',
			'content-disposition': `attachment; ${name}`,
		},
		body,
	});
	const exportAccounts = { method: 'GET' as const, path: ['data', 'export', 'accounts'] };

	it('asks for the bytes, and keeps every rule of the other requests', async () => {
		const { context, requests } = fakeExecute({
			credentials: { baseUrl: 'https://firefly.test', ignoreSSLIssues: true },
			reply: () => download(),
		});
		const traceId = '123e4567-e89b-12d3-a456-426614174000';
		await apiRequestFile(context, { ...exportAccounts, query: { start: '2026-01-01' }, traceId });

		expect(requests).toHaveLength(1);
		expect(requests[0].credentialType).toBe('fireflyiiiApi');
		expect(requests[0].options).toEqual({
			method: 'GET',
			url: 'https://firefly.test/api/v1/data/export/accounts?start=2026-01-01',
			// Firefly III sends the file whatever is accepted, and its errors stay JSON.
			headers: { Accept: 'application/json', 'X-Trace-Id': traceId },
			json: true,
			returnFullResponse: true,
			disableFollowRedirect: true,
			skipSslCertificateValidation: true,
			encoding: 'arraybuffer',
		});
	});

	it('leaves the other requests without an encoding', async () => {
		const { context, requests } = fakeExecute();
		await apiRequest(context, { method: 'GET', path: ['about'] });
		expect('encoding' in requests[0].options).toBe(false);
	});

	it('returns the bytes untouched, the media type and the name of the file', async () => {
		const { context } = fakeExecute({
			reply: () => ({
				headers: {
					'content-type': 'Application/Octet-Stream; charset=binary',
					'content-disposition': 'attachment; filename=2026-12-11-export-accounts.csv',
				},
				body: csv,
			}),
		});
		const file = await apiRequestFile(context, exportAccounts);
		expect(file.data).toBe(csv);
		expect(file.contentType).toBe('application/octet-stream');
		expect(file.fileName).toBe('2026-12-11-export-accounts.csv');
	});

	it('accepts a file that is empty, and one the server gave no name', async () => {
		const { context } = fakeExecute({
			reply: () => ({ headers: { 'content-disposition': 'attachment' }, body: Buffer.alloc(0) }),
		});
		const file = await apiRequestFile(context, exportAccounts);
		expect(file.data).toHaveLength(0);
		expect(file.contentType).toBe('');
		expect(file.fileName).toBeUndefined();
	});

	it('takes a web page for the file it is when Firefly III sends it as a download', async () => {
		// An attachment may be an HTML file. The header decides, not the body.
		const page = Buffer.from('<!DOCTYPE html><html><body>Receipt</body></html>');
		const { context } = fakeExecute({ reply: () => download(page, 'filename="receipt.html"') });
		const file = await apiRequestFile(context, {
			method: 'GET',
			path: ['attachments', 3, 'download'],
		});
		expect(file.data).toBe(page);
		expect(file.fileName).toBe('receipt.html');
	});

	it.each([
		['a login page', { 'content-type': 'text/html; charset=UTF-8' }, '<html>Sign in</html>'],
		['text without a type', {}, 'Access denied'],
		['a JSON document', { 'content-type': 'application/json' }, '{"data":[]}'],
		['a page shown in place', { 'content-disposition': 'inline' }, '<html></html>'],
	])('fails on %s answered with HTTP 200', async (_what, headers, text) => {
		const { context } = fakeExecute({ reply: () => ({ headers, body: Buffer.from(text) }) });
		const error = await failure(apiRequestFile(context, { ...exportAccounts, itemIndex: 4 }));
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('Firefly III did not answer with a file');
		expect(error.description).toContain('HTTP 200 with');
		expect(error.description).toContain('reverse proxy');
		expect((error as NodeApiError).httpCode).toBe('200');
		expect(error.context.itemIndex).toBe(4);
	});

	it('fails when the body did not arrive as bytes', async () => {
		// Text may have been decoded on the way, which damages a file.
		const { context } = fakeExecute({ reply: () => download('id,name\n') });
		const error = await failure(apiRequestFile(context, exportAccounts));
		expect(error.message).toBe('Firefly III did not answer with a file');
	});

	// An error reply arrives as bytes too. It must read like the error of any other request.
	const asBytes = (body: unknown) => Buffer.from(JSON.stringify(body));

	it('reports a validation error with the failing fields', async () => {
		const body = {
			message: 'The start must be a date before end.',
			errors: { start: ['The start must be a date before end.'] },
		};
		const { context } = fakeExecute({
			reply: () => {
				throw httpError(422, asBytes(body));
			},
		});
		const error = await failure(apiRequestFile(context, { ...exportAccounts, itemIndex: 2 }));
		expect(error.message).toBe(
			"Firefly III rejected the data: 'start': The start must be a date before end.",
		);
		expect(error.description).toBe('The start must be a date before end.');
		expect((error as NodeApiError).httpCode).toBe('422');
		expect(error.context.itemIndex).toBe(2);
		expect(error.context.data).toEqual(body);
	});

	it("uses Firefly III's message for an error of the server", async () => {
		const { context } = fakeExecute({
			reply: () => {
				throw httpError(
					500,
					asBytes({ message: 'Internal Firefly III Exception.', exception: 'FireflyException' }),
				);
			},
		});
		const error = await failure(apiRequestFile(context, exportAccounts));
		expect(error.message).toBe('Internal Firefly III Exception.');
		expect((error as NodeApiError).httpCode).toBe('500');
	});

	it('explains a rejected access token', async () => {
		const { context } = fakeExecute({
			reply: () => {
				throw httpError(401, asBytes({ message: 'Unauthenticated.' }));
			},
		});
		const error = await failure(apiRequestFile(context, exportAccounts));
		expect(error.message).toBe('Firefly III rejected the credentials (HTTP 401)');
	});

	it('says that an error page did not come from Firefly III', async () => {
		const { context } = fakeExecute({
			reply: () => {
				throw httpError(401, Buffer.from('<html>Sign in to Authelia</html>'));
			},
		});
		const error = await failure(apiRequestFile(context, exportAccounts));
		expect(error.message).toBe(
			'The server answered with HTTP 401, but not from the Firefly III API',
		);
		expect(error.description).toContain('reverse proxy');
	});

	it('explains a redirect, which it does not follow', async () => {
		const { context } = fakeExecute({
			reply: () => {
				throw httpError(302, Buffer.alloc(0), { location: 'https://sso.example.com/login?rd=x' });
			},
		});
		const error = await failure(apiRequestFile(context, exportAccounts));
		expect(error.message).toBe('Firefly III answered with a redirect (HTTP 302)');
		expect(error.description).toContain('to https://sso.example.com/login and was not followed');
	});

	it('stops before sending for a path that is not allowed', async () => {
		const { context, requests } = fakeExecute();
		const error = await failure(
			apiRequestFile(context, { method: 'GET', path: ['attachments', '..', 'download'] }),
		);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(requests).toHaveLength(0);
	});
});

describe('apiRequestUpload', () => {
	// Every value a byte can have, in an order of no meaning: no text in any encoding.
	const bytes = Buffer.from(
		Array.from({ length: 256 }, (_value, index) => (index * 73 + 11) % 256),
	);
	const toAttachment = { path: ['attachments', 5, 'upload'] };
	const accepted = () => ({ statusCode: 204, headers: {}, body: '' });

	it('sends the bytes as the body of a POST, and keeps every rule of the other requests', async () => {
		const { context, requests } = fakeExecute({
			credentials: { baseUrl: 'https://firefly.test', ignoreSSLIssues: true },
			reply: accepted,
		});
		const traceId = '123e4567-e89b-12d3-a456-426614174000';
		await expect(
			apiRequestUpload(context, { ...toAttachment, traceId }, bytes),
		).resolves.toBeUndefined();

		expect(requests).toHaveLength(1);
		expect(requests[0].credentialType).toBe('fireflyiiiApi');
		expect(requests[0].options).toEqual({
			method: 'POST',
			url: 'https://firefly.test/api/v1/attachments/5/upload',
			headers: {
				Accept: 'application/json',
				// 6.4.0 answers 415 to any other content type.
				'Content-Type': 'application/octet-stream',
				'X-Trace-Id': traceId,
			},
			body: bytes,
			json: true,
			returnFullResponse: true,
			disableFollowRedirect: true,
			skipSslCertificateValidation: true,
		});
		// The same bytes, not a copy that went through text.
		expect(requests[0].options.body).toBe(bytes);
	});

	it('uses the OAuth2 credential when the node is set to OAuth2', async () => {
		const { context, requests } = fakeExecute({
			parameters: { authentication: 'oAuth2' },
			reply: accepted,
		});
		await apiRequestUpload(context, toAttachment, bytes);
		expect(requests[0].credentialType).toBe('fireflyiiiOAuth2Api');
	});

	it('accepts an empty or a JSON reply, and no page of text', async () => {
		for (const reply of [
			accepted(),
			{ statusCode: 200, body: {} },
			{ statusCode: 200, body: '' },
		]) {
			const { context } = fakeExecute({ reply: () => reply });
			await expect(apiRequestUpload(context, toAttachment, bytes)).resolves.toBeUndefined();
		}
		const { context } = fakeExecute({
			reply: () => ({ headers: { 'content-type': 'text/html' }, body: '<html>Sign in</html>' }),
		});
		const error = await failure(apiRequestUpload(context, toAttachment, bytes));
		expect(error.message).toBe('Firefly III did not answer with JSON');
	});

	// 6.4.0 and 6.7.17: an empty body, and content of a type that is not allowed.
	it('gives a reason to a refusal that comes without one', async () => {
		const { context } = fakeExecute({
			reply: () => {
				throw httpError(422, []);
			},
		});
		const error = await failure(
			apiRequestUpload(context, { ...toAttachment, itemIndex: 2 }, bytes),
		);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error).toMatchObject({ httpCode: '422', context: { itemIndex: 2 } });
		expect(error.message).toBe('Firefly III refused the file (HTTP 422)');
		expect(error.description).toContain('no empty file');
		expect(error.description).toContain('works the type out from the content');
		expect(error.description).not.toContain('reverse proxy');
	});

	it('takes an empty list for a refusal of the file only on an upload, and only with 422', async () => {
		const empty = (status: number) => () => {
			throw httpError(status, []);
		};
		const other = fakeExecute({ reply: empty(422) });
		expect(
			(await failure(apiRequest(other.context, { method: 'POST', path: ['attachments'] }))).message,
		).toBe('The server answered with HTTP 422, but not from the Firefly III API');

		const conflict = fakeExecute({ reply: empty(409) });
		expect((await failure(apiRequestUpload(conflict.context, toAttachment, bytes))).message).toBe(
			'The server answered with HTTP 409, but not from the Firefly III API',
		);
	});

	it.each([
		// nginx in front of Firefly III, with a page of its own (6.7.17).
		[413, '<html><head><title>413 Request Entity Too Large</title></head></html>'],
		[413, { message: 'Payload too large' }],
		// PHP refused the body, and Firefly III says so (6.4.0).
		[500, { message: 'Internal Firefly III Exception: The POST data is too large.' }],
	])('says that the file is too large for the server (HTTP %i)', async (status, body) => {
		const { context } = fakeExecute({
			reply: () => {
				throw httpError(status, body);
			},
		});
		const error = await failure(apiRequestUpload(context, toAttachment, bytes));
		expect(error).toMatchObject({ httpCode: String(status) });
		expect(error.message).toBe(`The file is too large for the server (HTTP ${status})`);
		expect(error.description).toContain('post_max_size');
		expect(error.description).not.toContain('login page');
	});

	it('reports every other failure as for any request', async () => {
		const failing = (thrown: () => never) => fakeExecute({ reply: thrown }).context;
		const missing = await failure(
			apiRequestUpload(
				failing(() => {
					throw httpError(404, { message: 'Resource not found' });
				}),
				toAttachment,
				bytes,
			),
		);
		expect(missing).toMatchObject({ httpCode: '404', message: 'Resource not found' });

		const crashed = await failure(
			apiRequestUpload(
				failing(() => {
					throw httpError(500, { message: 'Internal Firefly III Exception: disk full.' });
				}),
				toAttachment,
				bytes,
			),
		);
		expect(crashed.message).toBe('Internal Firefly III Exception: disk full.');

		const unauthorized = await failure(
			apiRequestUpload(
				failing(() => {
					throw httpError(401, { message: 'Unauthenticated' });
				}),
				toAttachment,
				bytes,
			),
		);
		expect(unauthorized.message).toBe('Firefly III rejected the credentials (HTTP 401)');

		const redirected = await failure(
			apiRequestUpload(
				failing(() => {
					throw httpError(302, '', { location: 'https://sso.example.com/login?rd=x' });
				}),
				toAttachment,
				bytes,
			),
		);
		expect(redirected.message).toBe('Firefly III answered with a redirect (HTTP 302)');

		const refused = await failure(
			apiRequestUpload(
				failing(() => {
					throw networkError('ECONNREFUSED', 'connect ECONNREFUSED 10.0.0.5:8080');
				}),
				toAttachment,
				bytes,
			),
		);
		expect(refused).toMatchObject({ httpCode: null });
		expect(`${refused.message} ${refused.description}`).toContain('ECONNREFUSED');
	});

	it('stops before sending for a path that is not allowed', async () => {
		const { context, requests } = fakeExecute();
		const error = await failure(
			apiRequestUpload(context, { path: ['attachments', '..', 'upload'] }, bytes),
		);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(requests).toHaveLength(0);
	});
});
