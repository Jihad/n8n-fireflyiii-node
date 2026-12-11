import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { startMockServer } from '../support/mock-server.mjs';
import type { MockReply } from '../support/mock-server.mjs';
import { callTransport, runNode } from '../support/n8n-harness.mjs';

// Attachment inside n8n-core's real execution context: what the node sends
// when n8n has filled in the default of every parameter that is shown and
// dropped the ones that are not, how the pages of a list are read, and what
// becomes of the bytes of a file on their way through n8n, in both directions.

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

const setup = (parameters: Record<string, unknown>) => ({
	credentials: { baseUrl: server.url, accessToken: 'tok' },
	parameters: { resource: 'attachment', ...parameters },
});

const picked = (value: unknown, mode = 'id') => ({ __rl: true, mode, value });

const record = (id: string) => ({
	type: 'attachments',
	id,
	attributes: { filename: `file-${id}.pdf`, title: null, size: 10, attachable_type: 'Bill' },
});
const page = (ids: string[], current = 1, total = 1): MockReply => ({
	body: {
		data: ids.map(record),
		meta: { pagination: { current_page: current, total_pages: total } },
	},
});
const sent = () => server.requests.map((request) => `${request.path}?${request.query}`);

describe('Attachment: Get Many inside n8n', () => {
	it('lists all attachments when nothing but the resource is set', async () => {
		server.setHandler(() => page(['1', '2']));
		// Get Many is the default operation, and Anything the default of Attached To.
		const run = await runNode(setup({}));

		expect(run.error).toBeUndefined();
		expect(sent()).toEqual(['/api/v1/attachments?limit=50&page=1']);
		expect(run.items).toEqual([
			{
				json: { id: '1', filename: 'file-1.pdf', size: 10, attachable_type: 'Bill' },
				pairedItem: { item: 0 },
				hasError: false,
			},
			{
				json: { id: '2', filename: 'file-2.pdf', size: 10, attachable_type: 'Bill' },
				pairedItem: { item: 0 },
				hasError: false,
			},
		]);
	});

	it('lists the attachments of the record each item names', async () => {
		server.setHandler((request) => page([request.path.split('/')[4]]));
		const run = await runNode({
			...setup({
				operation: 'getAll',
				attachedTo: 'transaction',
				transactionId: picked('={{ $json.transaction }}'),
				// Left over from another choice of Attached To: n8n does not hand them over.
				accountId: picked('1'),
				tag: picked('Holiday', 'nameOrId'),
			}),
			items: [{ transaction: 12 }, { transaction: '34' }],
		});

		expect(run.error).toBeUndefined();
		expect(sent()).toEqual([
			'/api/v1/transactions/12/attachments?limit=50&page=1',
			'/api/v1/transactions/34/attachments?limit=50&page=1',
		]);
		expect(run.items?.map((item) => [item.json.id, item.pairedItem])).toEqual([
			['12', { item: 0 }],
			['34', { item: 1 }],
		]);
	});

	it('reads every page, and stops at the Limit', async () => {
		server.setHandler((request) => {
			const current = Number(new URLSearchParams(request.query).get('page'));
			return page([`${current}a`, `${current}b`], current, 3);
		});
		const all = await runNode(
			setup({ attachedTo: 'piggyBank', piggyBankId: picked('5', 'list'), returnAll: true }),
		);
		expect(all.error).toBeUndefined();
		expect(sent()).toEqual([
			'/api/v1/piggy-banks/5/attachments?limit=100&page=1',
			'/api/v1/piggy-banks/5/attachments?limit=100&page=2',
			'/api/v1/piggy-banks/5/attachments?limit=100&page=3',
		]);
		expect(all.items?.map((item) => item.json.id)).toEqual(['1a', '1b', '2a', '2b', '3a', '3b']);

		server.reset();
		server.setHandler(() => page(['1', '2', '3'], 1, 3));
		const some = await runNode(
			setup({ attachedTo: 'piggyBank', piggyBankId: picked('5'), limit: 3 }),
		);
		expect(sent()).toEqual(['/api/v1/piggy-banks/5/attachments?limit=3&page=1']);
		expect(some.items?.map((item) => item.json.id)).toEqual(['1', '2', '3']);
	});

	it('addresses a tag by its name, and one with a slash by its ID', async () => {
		server.setHandler((request) => {
			if (request.path.includes('/autocomplete/')) {
				return { body: [{ id: '8', name: 'trips/2026', tag: 'trips/2026' }] };
			}
			// The node asks which tag the ID reaches, before it uses the ID.
			if (request.path.endsWith('/tags/8')) return { body: { data: { id: '8' } } };
			return page(['1']);
		});
		const run = await runNode({
			...setup({ attachedTo: 'tag', tag: picked('={{ $json.tag }}', 'nameOrId') }),
			items: [{ tag: 'Café & bar' }, { tag: 'trips/2026' }],
		});

		expect(run.error).toBeUndefined();
		expect(sent()).toEqual([
			'/api/v1/tags/Caf%C3%A9%20%26%20bar/attachments?limit=50&page=1',
			'/api/v1/autocomplete/tags?query=trips%2F2026&limit=50',
			'/api/v1/tags/8?',
			'/api/v1/tags/8/attachments?limit=50&page=1',
		]);
	});

	it('fails on a record picker that is left empty, before anything is sent', async () => {
		const run = await runNode(setup({ attachedTo: 'budget' }));
		expect(run.items).toBeUndefined();
		expect(run.error).toMatchObject({
			name: 'NodeOperationError',
			message: 'Budget is required',
			itemIndex: 0,
		});
		expect(server.requests).toHaveLength(0);
	});

	it('returns the selected fields, with the ID', async () => {
		server.setHandler(() => page(['4']));
		const run = await runNode(
			setup({
				attachedTo: 'category',
				categoryId: picked('2'),
				output: 'selectedFields',
				fields: 'filename,title',
			}),
		);
		expect(sent()).toEqual(['/api/v1/categories/2/attachments?limit=50&page=1']);
		expect(run.items?.map((item) => item.json)).toEqual([
			{ id: '4', filename: 'file-4.pdf', title: null },
		]);
	});

	it.each(['continueRegularOutput', 'continueErrorOutput'] as const)(
		'returns an error item for a record that does not exist with onError "%s"',
		async (onError) => {
			server.setHandler((request) =>
				request.path.includes('/bills/404/')
					? { status: 404, body: { message: 'Resource not found' } }
					: page(['1']),
			);
			const run = await runNode({
				...setup({ attachedTo: 'bill', billId: picked('={{ $json.bill }}') }),
				items: [{ bill: 404 }, { bill: 3 }],
				onError,
			});
			expect(run.error).toBeUndefined();
			expect(run.items).toHaveLength(2);
			expect(run.items?.[0]).toMatchObject({ pairedItem: { item: 0 }, hasError: false });
			expect(Object.keys(run.items?.[0].json ?? {})).toEqual(['error']);
			expect(String(run.items?.[0].json.error)).not.toContain(server.url);
			expect(run.items?.[1]).toMatchObject({ json: { id: '1' }, pairedItem: { item: 1 } });
		},
	);
});

/** Every value a byte can have, which is no text in any encoding. */
const EVERY_BYTE = Buffer.from(Array.from({ length: 256 }, (_value, index) => index));
/** A megabyte that repeats nowhere near a chunk of the network, to notice a piece that is lost. */
const MEGABYTE = Buffer.from(
	Array.from({ length: 1024 * 1024 }, (_value, index) => (index * 7 + (index >> 8) * 13) % 251),
);

const stored = (id: string, attributes: Record<string, unknown> = {}) => ({
	type: 'attachments',
	id,
	attributes: {
		attachable_type: 'Bill',
		attachable_id: '3',
		filename: 'scan.pdf',
		title: null,
		notes: null,
		hash: '0f343b0931126a20f133d67c2b018a3b',
		mime: 'application/pdf',
		size: 256,
		...attributes,
	},
});
const calls = () => server.requests.map((request) => `${request.method} ${request.path}`);
const uploads = () => server.requests.filter((request) => request.path.endsWith('/upload'));

/** Firefly III for one attachment: the record, 204 to its upload, the record again. */
const attachment =
	(id = '5', upload: MockReply = { status: 204 }) =>
	(request: { method: string; path: string }): MockReply | undefined => {
		if (request.path.endsWith('/upload')) return upload;
		if (request.method === 'DELETE') return { status: 204 };
		if (request.method === 'POST') {
			return { body: { data: stored(id, { hash: '', mime: '', size: 0 }) } };
		}
		if (request.path === `/api/v1/attachments/${id}`) return { body: { data: stored(id) } };
		return undefined;
	};

/** What Firefly III answers when it will not take a file: nothing but an empty list. */
const REFUSED: MockReply = {
	status: 422,
	body: '[]',
	headers: { 'content-type': 'application/json' },
};

describe('Attachment: Create inside n8n', () => {
	it.each([
		['every value a byte can have', EVERY_BYTE],
		['a megabyte', MEGABYTE],
	])('sends %s to Firefly III unchanged', async (_name, bytes) => {
		server.setHandler(attachment());
		const run = await runNode({
			...setup({ operation: 'create', attachTo: 'bill', billId: picked('3') }),
			files: [{ data: { data: bytes, fileName: 'scan.pdf', mimeType: 'application/pdf' } }],
		});

		expect(run.error).toBeUndefined();
		expect(calls()).toEqual([
			'POST /api/v1/attachments',
			'POST /api/v1/attachments/5/upload',
			'GET /api/v1/attachments/5',
		]);
		expect(JSON.parse(server.requests[0].body)).toEqual({
			filename: 'scan.pdf',
			attachable_type: 'Bill',
			attachable_id: '3',
		});

		const [upload] = uploads();
		expect(upload.raw.equals(bytes)).toBe(true);
		expect(upload.headers).toMatchObject({
			authorization: 'Bearer tok',
			accept: 'application/json',
			// 6.4.0 answers 415 to anything else.
			'content-type': 'application/octet-stream',
			'content-length': String(bytes.length),
		});

		expect(run.items).toEqual([
			{
				json: {
					id: '5',
					attachable_type: 'Bill',
					attachable_id: '3',
					filename: 'scan.pdf',
					hash: '0f343b0931126a20f133d67c2b018a3b',
					mime: 'application/pdf',
					size: 256,
				},
				pairedItem: { item: 0 },
				hasError: false,
			},
		]);
	});

	it('attaches to a transaction and reads the field "data" when nothing else is set', async () => {
		server.setHandler((request) => {
			if (request.path === '/api/v1/transactions/9') {
				return {
					body: {
						data: {
							id: '9',
							attributes: {
								transactions: [{ transaction_journal_id: '21' }, { transaction_journal_id: '22' }],
							},
						},
					},
				};
			}
			return attachment()(request);
		});
		// Attach To and Input Binary Field are left at their defaults.
		const run = await runNode({
			...setup({ operation: 'create', transactionId: picked('={{ $json.transaction }}') }),
			items: [{ transaction: 9 }],
			files: [{ data: { data: EVERY_BYTE, fileName: 'receipt.jpg' } }],
		});

		expect(run.error).toBeUndefined();
		expect(calls()).toEqual([
			'GET /api/v1/transactions/9',
			'POST /api/v1/attachments',
			'POST /api/v1/attachments/5/upload',
			'GET /api/v1/attachments/5',
		]);
		expect(JSON.parse(server.requests[1].body)).toEqual({
			filename: 'receipt.jpg',
			attachable_type: 'TransactionJournal',
			attachable_id: '21',
		});
	});

	it('takes the split of a transaction only, and the file of each item', async () => {
		server.setHandler((request) => {
			if (request.path === '/api/v1/transactions/9') {
				return {
					body: {
						data: {
							id: '9',
							attributes: {
								transactions: [{ transaction_journal_id: 21 }, { transaction_journal_id: 22 }],
							},
						},
					},
				};
			}
			return attachment()(request);
		});
		const additionalFields = { splitJournalId: '={{ $json.split }}', title: '={{ $json.title }}' };
		const ofTransaction = await runNode({
			...setup({
				operation: 'create',
				attachTo: 'transaction',
				transactionId: picked('9'),
				binaryPropertyName: '={{ $json.field }}',
				additionalFields,
			}),
			items: [
				{ split: 22, title: 'First', field: 'scan' },
				{ split: '21', title: 'Second', field: 'photo' },
			],
			files: [
				{ scan: { data: Buffer.from('first file'), fileName: 'a.txt' } },
				{ photo: { data: Buffer.from('second file'), fileName: 'b.txt' } },
			],
		});
		expect(ofTransaction.error).toBeUndefined();
		const created = () =>
			server.requests
				.filter((request) => request.method === 'POST' && request.path === '/api/v1/attachments')
				.map((request) => JSON.parse(request.body) as Record<string, unknown>);
		expect(created()).toEqual([
			{
				filename: 'a.txt',
				title: 'First',
				attachable_type: 'TransactionJournal',
				attachable_id: '22',
			},
			{
				filename: 'b.txt',
				title: 'Second',
				attachable_type: 'TransactionJournal',
				attachable_id: '21',
			},
		]);
		expect(uploads().map((request) => request.body)).toEqual(['first file', 'second file']);
		expect(ofTransaction.items?.map((item) => item.pairedItem)).toEqual([{ item: 0 }, { item: 1 }]);

		// For any other kind of record n8n does not hand the split over.
		server.reset();
		server.setHandler(attachment());
		const ofBill = await runNode({
			...setup({
				operation: 'create',
				attachTo: 'bill',
				billId: picked('3'),
				additionalFields: { splitJournalId: 'not a number', title: 'Contract' },
			}),
			files: [{ data: { data: EVERY_BYTE, fileName: 'c.pdf' } }],
		});
		expect(ofBill.error).toBeUndefined();
		expect(created()).toEqual([
			{ filename: 'c.pdf', title: 'Contract', attachable_type: 'Bill', attachable_id: '3' },
		]);
	});

	it('fails before anything is sent when the item has no such file, or an empty one', async () => {
		const parameters = setup({ operation: 'create', attachTo: 'bill', billId: picked('3') });
		const missing = await runNode(parameters);
		expect(missing.error).toMatchObject({ name: 'NodeOperationError', itemIndex: 0 });
		// n8n's own words.
		expect(missing.error?.message).toContain("binary file 'data'");

		const other = await runNode({
			...parameters,
			files: [{ scan: { data: EVERY_BYTE, fileName: 'scan.pdf' } }],
		});
		expect(other.error?.message).toContain("no binary field 'data'");

		const empty = await runNode({
			...parameters,
			files: [{ data: { data: Buffer.alloc(0), fileName: 'empty.txt' } }],
		});
		expect(empty.error).toMatchObject({
			name: 'NodeOperationError',
			message: 'The file in the binary field "data" is empty',
			itemIndex: 0,
		});
		expect(server.requests).toHaveLength(0);
	});

	it('deletes the record again when the file is refused, and says why and what was done', async () => {
		server.setHandler(attachment('7', REFUSED));
		const run = await runNode({
			...setup({ operation: 'create', attachTo: 'bill', billId: picked('3') }),
			files: [{ data: { data: Buffer.from('<?php echo 1;'), fileName: 'a.php' } }],
		});

		expect(run.items).toBeUndefined();
		expect(calls()).toEqual([
			'POST /api/v1/attachments',
			'POST /api/v1/attachments/7/upload',
			'DELETE /api/v1/attachments/7',
		]);
		expect(run.error).toMatchObject({
			name: 'NodeApiError',
			message:
				'Firefly III refused the file (HTTP 422). The attachment that was created for the file was deleted again',
			httpCode: '422',
			itemIndex: 0,
		});
		expect(run.error?.description).toContain('works the type out from the content');
		expect(`${run.error?.message} ${run.error?.description}`).not.toContain(server.url);
	});

	it('says that the empty attachment is left when it cannot be deleted', async () => {
		server.setHandler((request) =>
			request.method === 'DELETE'
				? { status: 500, body: { message: 'Internal Firefly III Exception.' } }
				: attachment('7', REFUSED)(request),
		);
		const run = await runNode({
			...setup({ operation: 'create', attachTo: 'bill', billId: picked('3') }),
			files: [{ data: { data: Buffer.from('<?php echo 1;'), fileName: 'a.php' } }],
		});
		expect(run.error).toMatchObject({
			message:
				'Firefly III refused the file (HTTP 422). The attachment 7 that was created for the file could not be deleted, and is left without a file',
			httpCode: '422',
		});
		expect(run.error?.description).toContain('Delete the attachment 7');
	});

	it.each([
		[
			// nginx in front of Firefly III 6.7.17.
			{
				status: 413,
				body: '<html><head><title>413 Request Entity Too Large</title></head></html>',
				headers: { 'content-type': 'text/html' },
			},
		],
		[
			// Firefly III 6.4.0, where PHP is the one to refuse.
			{
				status: 500,
				body: { message: 'Internal Firefly III Exception: The POST data is too large.' },
			},
		],
	])('says that a file is too large for the server', async (reply: MockReply) => {
		server.setHandler(attachment('5', reply));
		const run = await runNode({
			...setup({ operation: 'create', attachTo: 'bill', billId: picked('3') }),
			files: [{ data: { data: MEGABYTE, fileName: 'big.bin' } }],
		});
		expect(calls()).toContain('DELETE /api/v1/attachments/5');
		expect(run.error).toMatchObject({
			name: 'NodeApiError',
			message: `The file is too large for the server (HTTP ${reply.status}). The attachment that was created for the file was deleted again`,
			httpCode: String(reply.status),
		});
		expect(run.error?.description).not.toContain('login page');
	});

	it.each(['continueRegularOutput', 'continueErrorOutput'] as const)(
		'returns an error item for a refused file with onError "%s", and goes on',
		async (onError) => {
			let next = 0;
			server.setHandler((request) => {
				if (request.method === 'POST' && request.path === '/api/v1/attachments') next++;
				const refused =
					request.path.endsWith('/upload') && request.raw.toString().startsWith('<?php');
				return attachment(String(next), refused ? REFUSED : { status: 204 })(request);
			});
			const run = await runNode({
				...setup({ operation: 'create', attachTo: 'bill', billId: picked('={{ $json.bill }}') }),
				items: [{ bill: 3 }, { bill: 4 }],
				files: [
					{ data: { data: Buffer.from('<?php echo 1;'), fileName: 'a.php' } },
					{ data: { data: EVERY_BYTE, fileName: 'b.bin' } },
				],
				onError,
			});

			expect(run.error).toBeUndefined();
			expect(calls()).toEqual([
				'POST /api/v1/attachments',
				'POST /api/v1/attachments/1/upload',
				'DELETE /api/v1/attachments/1',
				'POST /api/v1/attachments',
				'POST /api/v1/attachments/2/upload',
				'GET /api/v1/attachments/2',
			]);
			expect(run.items).toHaveLength(2);
			expect(run.items?.[0]).toEqual({
				json: {
					error:
						'Firefly III refused the file (HTTP 422). The attachment that was created for the file was deleted again',
				},
				pairedItem: { item: 0 },
				hasError: false,
			});
			expect(run.items?.[1]).toMatchObject({ json: { id: '2' }, pairedItem: { item: 1 } });
			expect(uploads()[1].raw.equals(EVERY_BYTE)).toBe(true);
		},
	);
});

describe('Attachment: the upload inside n8n', () => {
	const credentials = () => ({ baseUrl: server.url, accessToken: 'tok' });
	const toAttachment = { method: 'POST' as const, path: ['attachments', 5, 'upload'] };

	it('sends the custom headers of the credential, and the Trace ID', async () => {
		server.setHandler(() => ({ status: 204 }));
		const traceId = '4c0e2f7a-6d1b-4f5e-9a3c-8b7d6e5f4a3b';
		const { error, result } = await callTransport(
			{
				credentials: {
					...credentials(),
					customHeaders: { headers: [{ name: 'CF-Access-Client-Secret', value: 'cf-secret' }] },
				},
			},
			'apiRequestUpload',
			{ ...toAttachment, traceId },
			EVERY_BYTE,
		);
		expect(error).toBeUndefined();
		expect(result).toBeUndefined();
		expect(server.requests).toHaveLength(1);
		expect(server.requests[0]).toMatchObject({
			method: 'POST',
			path: '/api/v1/attachments/5/upload',
		});
		expect(server.requests[0].raw.equals(EVERY_BYTE)).toBe(true);
		expect(server.requests[0].headers).toMatchObject({
			authorization: 'Bearer tok',
			accept: 'application/json',
			'content-type': 'application/octet-stream',
			'cf-access-client-secret': 'cf-secret',
			'x-trace-id': traceId,
		});
	});

	// n8n repeats a request answered with 401 once, for OAuth2 with a new token.
	it('sends the same bytes again after the OAuth2 token was refreshed', async () => {
		server.setHandler((request): MockReply => {
			if (request.path === '/oauth/token') {
				return {
					body: { token_type: 'Bearer', expires_in: 3600, access_token: 'new-token' },
					headers: { 'content-type': 'application/json' },
				};
			}
			return request.headers.authorization === 'Bearer new-token'
				? { status: 204 }
				: { status: 401, body: { message: 'Unauthenticated.' } };
		});
		const { error, savedTokens } = await callTransport(
			{
				authentication: 'oAuth2',
				credentials: {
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
					oauthTokenData: { token_type: 'Bearer', access_token: 'old-token', refresh_token: 'r1' },
				},
			},
			'apiRequestUpload',
			toAttachment,
			MEGABYTE,
		);
		expect(error).toBeUndefined();
		expect(savedTokens).toHaveLength(1);
		expect(calls()).toEqual([
			'POST /api/v1/attachments/5/upload',
			'POST /oauth/token',
			'POST /api/v1/attachments/5/upload',
		]);
		expect(server.requests[0].raw.equals(MEGABYTE)).toBe(true);
		expect(server.requests[2].raw.equals(MEGABYTE)).toBe(true);
		expect(server.requests[2].headers['content-type']).toBe('application/octet-stream');
	});

	it('does not follow a redirect with the file', async () => {
		const other = await startMockServer();
		try {
			other.setHandler(() => ({ status: 204 }));
			server.setHandler(() => ({
				status: 307,
				headers: { location: `${other.url}/api/v1/attachments/5/upload` },
			}));
			const { error } = await callTransport(
				{ credentials: credentials() },
				'apiRequestUpload',
				toAttachment,
				EVERY_BYTE,
			);
			expect(error).toMatchObject({
				message: 'Firefly III answered with a redirect (HTTP 307)',
				httpCode: '307',
			});
			expect(other.requests).toHaveLength(0);
		} finally {
			await other.close();
		}
	});

	it('reports the failures of an upload: no such attachment, a refusal, a page of a proxy', async () => {
		const upload = async () =>
			(
				await callTransport(
					{ credentials: credentials() },
					'apiRequestUpload',
					{ ...toAttachment, itemIndex: 4 },
					EVERY_BYTE,
				)
			).error;

		expect(await upload()).toMatchObject({
			message: 'Resource not found',
			httpCode: '404',
			itemIndex: 4,
		});

		server.setHandler(() => REFUSED);
		expect(await upload()).toMatchObject({
			name: 'NodeApiError',
			message: 'Firefly III refused the file (HTTP 422)',
			httpCode: '422',
			itemIndex: 4,
		});

		// 6.4.0 answers so to a content type it does not take.
		server.setHandler(() => ({
			status: 415,
			body: {
				message: 'Content-Type must be "application/octet-stream"',
				exception: 'BadHttpHeaderException',
			},
		}));
		expect(await upload()).toMatchObject({
			message: 'Content-Type must be "application/octet-stream"',
			httpCode: '415',
		});

		server.setHandler(() => ({
			status: 200,
			body: '<html>Sign in</html>',
			headers: { 'content-type': 'text/html' },
		}));
		const page = await upload();
		expect(page).toMatchObject({
			message: 'Firefly III did not answer with JSON',
			httpCode: '200',
		});
		expect(`${page?.message} ${page?.description}`).not.toContain(server.url);
	});
});

describe('Attachment: Download inside n8n', () => {
	const downloading =
		(bytes: Buffer, attributes: Record<string, unknown> = {}) =>
		(request: { path: string }): MockReply | undefined => {
			if (request.path === '/api/v1/attachments/5')
				return { body: { data: stored('5', attributes) } };
			if (request.path === '/api/v1/attachments/5/download') {
				return {
					body: bytes,
					headers: {
						// What Firefly III says of every file.
						'content-type': 'application/octet-stream',
						'content-disposition': 'attachment; filename="from-the-header.bin"',
					},
				};
			}
			return undefined;
		};

	it.each([
		['every value a byte can have', EVERY_BYTE],
		['a megabyte', MEGABYTE],
	])('stores %s as binary data, with the name and the type of the record', async (_name, bytes) => {
		server.setHandler(downloading(bytes, { size: bytes.length }));
		const run = await runNode(setup({ operation: 'download', attachmentId: '={{ 5 }}' }));

		expect(run.error).toBeUndefined();
		expect(calls()).toEqual(['GET /api/v1/attachments/5', 'GET /api/v1/attachments/5/download']);
		// 6.4.0 and 6.7.17 answer 406 to a download that accepts only application/octet-stream.
		expect(server.requests[1].headers.accept).toBe('application/json');

		expect(run.items).toHaveLength(1);
		const [item] = run.items ?? [];
		expect(item.json).toEqual({
			id: '5',
			attachable_type: 'Bill',
			attachable_id: '3',
			filename: 'scan.pdf',
			hash: '0f343b0931126a20f133d67c2b018a3b',
			mime: 'application/pdf',
			size: bytes.length,
		});
		expect(item.pairedItem).toEqual({ item: 0 });
		expect(Object.keys(item.files ?? {})).toEqual(['data']);
		expect(item.files?.data).toMatchObject({
			fileName: 'scan.pdf',
			mimeType: 'application/pdf',
			fileExtension: 'pdf',
		});
		expect(item.files?.data.content.equals(bytes)).toBe(true);
	});

	it('puts the file in the field that is named, per item, next to the fields asked for', async () => {
		server.setHandler(
			downloading(EVERY_BYTE, { filename: 'folder/Café ü.png', mime: 'image/png' }),
		);
		const run = await runNode({
			...setup({
				operation: 'download',
				attachmentId: '={{ $json.id }}',
				output: 'selectedFields',
				fields: 'filename,notes',
				options: { binaryPropertyName: '={{ $json.field }}' },
			}),
			items: [
				{ id: 5, field: 'first' },
				{ id: '5', field: 'second' },
			],
		});
		expect(run.error).toBeUndefined();
		expect(
			run.items?.map((item) => [Object.keys(item.files ?? {}), item.json, item.pairedItem]),
		).toEqual([
			[['first'], { id: '5', filename: 'folder/Café ü.png', notes: null }, { item: 0 }],
			[['second'], { id: '5', filename: 'folder/Café ü.png', notes: null }, { item: 1 }],
		]);
		// Without the folder: the name must not lead out of where a workflow writes the file.
		expect(run.items?.[0].files?.first).toMatchObject({
			fileName: 'Café ü.png',
			mimeType: 'image/png',
			fileExtension: 'png',
		});
	});

	it('returns an error item for an attachment without a file, and the file of the next', async () => {
		server.setHandler((request) => {
			if (request.path === '/api/v1/attachments/6')
				return { body: { data: stored('6', { size: 0, mime: '', hash: '' }) } };
			if (request.path === '/api/v1/attachments/6/download') {
				return {
					status: 500,
					body: {
						message: 'Internal Firefly III Exception: 200000: File has not been uploaded (yet).',
						exception: 'UndisclosedException',
					},
					headers: { 'content-type': 'application/json' },
				};
			}
			return downloading(EVERY_BYTE)(request);
		});
		const run = await runNode({
			...setup({ operation: 'download', attachmentId: '={{ $json.id }}' }),
			items: [{ id: 6 }, { id: 5 }],
			onError: 'continueRegularOutput',
		});
		expect(run.error).toBeUndefined();
		expect(run.items?.[0]).toEqual({
			json: { error: 'Internal Firefly III Exception: 200000: File has not been uploaded (yet).' },
			pairedItem: { item: 0 },
			hasError: false,
		});
		expect(run.items?.[1].files?.data.content.equals(EVERY_BYTE)).toBe(true);
		expect(run.items?.[1].pairedItem).toEqual({ item: 1 });
	});

	it('fails on a page of a proxy in place of the file', async () => {
		server.setHandler((request) =>
			request.path.endsWith('/download')
				? { body: '<html>Sign in</html>', headers: { 'content-type': 'text/html' } }
				: { body: { data: stored('5') } },
		);
		const run = await runNode(setup({ operation: 'download', attachmentId: '5' }));
		expect(run.items).toBeUndefined();
		expect(run.error).toMatchObject({
			name: 'NodeApiError',
			message: 'Firefly III did not answer with a file',
			itemIndex: 0,
		});
	});
});

describe('Attachment: Get, Update and Delete inside n8n', () => {
	it('gets and deletes the attachment each item names', async () => {
		server.setHandler((request) =>
			request.method === 'DELETE'
				? { status: 204 }
				: { body: { data: stored(request.path.split('/')[4]) } },
		);
		const got = await runNode({
			...setup({ operation: 'get', attachmentId: '={{ $json.id }}' }),
			items: [{ id: 5 }, { id: '6' }],
		});
		expect(got.error).toBeUndefined();
		expect(calls()).toEqual(['GET /api/v1/attachments/5', 'GET /api/v1/attachments/6']);
		expect(got.items?.map((item) => [item.json.id, item.json.filename, item.pairedItem])).toEqual([
			['5', 'scan.pdf', { item: 0 }],
			['6', 'scan.pdf', { item: 1 }],
		]);

		server.requests.length = 0;
		const deleted = await runNode(setup({ operation: 'delete', attachmentId: 7 }));
		expect(deleted.error).toBeUndefined();
		expect(calls()).toEqual(['DELETE /api/v1/attachments/7']);
		// A delete has no body, and so no content type.
		expect(server.requests[0].headers['content-type']).toBeUndefined();
		expect(deleted.items?.map((item) => item.json)).toEqual([{ deleted: true }]);
	});

	it('changes the texts with one request, and nothing when nothing was added', async () => {
		server.setHandler(() => ({ body: { data: stored('5', { title: 'New', notes: 'Read' }) } }));
		const run = await runNode(
			setup({
				operation: 'update',
				attachmentId: '5',
				updateFields: { title: 'New', notes: 'Read' },
			}),
		);
		expect(run.error).toBeUndefined();
		expect(calls()).toEqual(['PUT /api/v1/attachments/5']);
		expect(JSON.parse(server.requests[0].body)).toEqual({ title: 'New', notes: 'Read' });
		expect(server.requests[0].headers['content-type']).toBe('application/json');
		expect(run.items?.[0].json).toMatchObject({ id: '5', title: 'New', notes: 'Read' });

		server.reset();
		const nothing = await runNode(setup({ operation: 'update', attachmentId: '5' }));
		expect(nothing.error).toMatchObject({
			name: 'NodeOperationError',
			message: 'Add at least one field to Update Fields',
		});
		expect(server.requests).toHaveLength(0);
	});

	it('replaces the file after the texts, with the bytes unchanged', async () => {
		server.setHandler(attachment());
		const run = await runNode({
			...setup({
				operation: 'update',
				attachmentId: '5',
				// Added in the form, the field holds its default.
				updateFields: { fileName: 'new.bin', replaceFileFrom: 'data' },
			}),
			files: [{ data: { data: MEGABYTE, fileName: 'ignored.bin' } }],
		});
		expect(run.error).toBeUndefined();
		expect(calls()).toEqual([
			'PUT /api/v1/attachments/5',
			'POST /api/v1/attachments/5/upload',
			'GET /api/v1/attachments/5',
		]);
		expect(JSON.parse(server.requests[0].body)).toEqual({ filename: 'new.bin' });
		expect(uploads()[0].raw.equals(MEGABYTE)).toBe(true);
		expect(uploads()[0].headers['content-type']).toBe('application/octet-stream');
		expect(run.items?.[0].json).toMatchObject({ id: '5', size: 256 });
	});

	it('says that the texts were changed when the new file is refused', async () => {
		server.setHandler((request) =>
			request.method === 'PUT'
				? { body: { data: stored('5') } }
				: attachment('5', REFUSED)(request),
		);
		const run = await runNode({
			...setup({
				operation: 'update',
				attachmentId: '5',
				updateFields: { title: 'New', replaceFileFrom: 'data' },
			}),
			files: [{ data: { data: Buffer.from('<?php echo 1;'), fileName: 'a.php' } }],
			onError: 'continueRegularOutput',
		});
		// The attachment keeps the file it had: nothing is deleted.
		expect(calls()).toEqual(['PUT /api/v1/attachments/5', 'POST /api/v1/attachments/5/upload']);
		expect(run.items?.map((item) => item.json)).toEqual([
			{
				error:
					'Firefly III refused the file (HTTP 422). The other fields were changed, but the file was not replaced',
			},
		]);
	});
});
