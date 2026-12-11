import type { IDataObject, INodeProperties, INodePropertyOptions } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';

import { router } from '../../nodes/FireFlyIII/actions/router';
import { Fireflyiii } from '../../nodes/FireFlyIII/Fireflyiii.node';
import { failure } from '../support/expect-error';
import { fakeExecute, httpError } from '../support/fake-context';
import type { FakeReply, FakeSetup, SentRequest } from '../support/fake-context';

const API = 'https://firefly.test/api/v1';

async function run(setup: FakeSetup) {
	const { context, requests } = fakeExecute(setup);
	const [output] = await router.call(context);
	return {
		output,
		json: output.map((item) => item.json),
		requests,
		urls: requests.map((request) => request.options.url),
		options: requests[0]?.options,
	};
}

/** The message of an operation that must fail before anything is sent. */
async function refusal(setup: FakeSetup): Promise<string> {
	const { context, requests } = fakeExecute(setup);
	const error = await failure(router.call(context));
	expect(requests).toHaveLength(0);
	return error.message;
}

const params = (rest: IDataObject = {}): IDataObject => ({
	resource: 'attachment',
	operation: 'getAll',
	...rest,
});

const picked = (value: string, mode = 'list') => ({ __rl: true, mode, value });

const record = (id: string, attributes: IDataObject = {}) => ({
	type: 'attachments',
	id,
	attributes: {
		created_at: '2026-12-11T14:00:00+00:00',
		updated_at: '2026-12-11T14:00:00+00:00',
		attachable_type: 'Bill',
		attachable_id: '3',
		hash: '0f343b0931126a20f133d67c2b018a3b',
		filename: 'contract.pdf',
		download_url: `${API}/attachments/${id}/download`,
		upload_url: `${API}/attachments/${id}/upload`,
		title: 'Contract',
		notes: null,
		mime: 'application/pdf',
		size: 48213,
		...attributes,
	},
	links: { self: `${API}/attachments/${id}` },
});
const contract = record('5');
const simplifiedContract = {
	id: '5',
	created_at: '2026-12-11T14:00:00+00:00',
	updated_at: '2026-12-11T14:00:00+00:00',
	attachable_type: 'Bill',
	attachable_id: '3',
	hash: '0f343b0931126a20f133d67c2b018a3b',
	filename: 'contract.pdf',
	download_url: `${API}/attachments/5/download`,
	upload_url: `${API}/attachments/5/upload`,
	title: 'Contract',
	mime: 'application/pdf',
	size: 48213,
};

const page = (records: IDataObject[], current = 1, total = 1): FakeReply => ({
	body: { data: records, meta: { pagination: { current_page: current, total_pages: total } } },
});

const properties = new Fireflyiii().description.properties;
const shown = properties.filter((property) =>
	(property.displayOptions?.show?.resource ?? []).includes('attachment'),
);
/** The one parameter of that name an operation shows. Get Many unless another is named. */
const named = (name: string, operation = 'getAll'): INodeProperties => {
	const found = shown.filter(
		(property) =>
			property.name === name &&
			(name === 'operation' ||
				(property.displayOptions?.show?.operation ?? []).includes(operation)),
	);
	expect(found, `${operation}.${name}`).toHaveLength(1);
	return found[0];
};
const namesIn = (property: INodeProperties) =>
	(property.options ?? []).map((option) => option.name);
const optionsOf = (property: INodeProperties) => (property.options ?? []) as INodePropertyOptions[];

const PARENTS = [
	['account', 'accountId', 'Account', 'accounts', 'searchAccounts'],
	['bill', 'billId', 'Bill', 'bills', 'searchBills'],
	['budget', 'budgetId', 'Budget', 'budgets', 'searchBudgets'],
	['category', 'categoryId', 'Category', 'categories', 'searchCategories'],
	['piggyBank', 'piggyBankId', 'Piggy Bank', 'piggy-banks', 'searchPiggyBanks'],
	['transaction', 'transactionId', 'Transaction', 'transactions', 'searchTransactions'],
];

describe('Attachment: what the form offers', () => {
	it('registers its six operations', () => {
		expect(
			optionsOf(named('operation')).map((option) => [option.name, option.value, option.action]),
		).toEqual([
			['Create', 'create', 'Create attachment'],
			['Delete', 'delete', 'Delete attachment'],
			['Download', 'download', 'Download attachment'],
			['Get', 'get', 'Get attachment'],
			['Get Many', 'getAll', 'Get many attachments'],
			['Update', 'update', 'Update attachment'],
		]);
		for (const option of optionsOf(named('operation'))) {
			expect(option.description, option.name).toBeTruthy();
		}
		expect(named('operation').default).toBe('getAll');
	});

	it('asks what the attachments are attached to, without an expression', () => {
		const attachedTo = named('attachedTo');
		expect(attachedTo).toMatchObject({ type: 'options', noDataExpression: true });
		expect(attachedTo.default).toBe('anything');
		expect(optionsOf(attachedTo).map((option) => [option.name, option.value])).toEqual([
			['Account', 'account'],
			['Anything', 'anything'],
			['Bill', 'bill'],
			['Budget', 'budget'],
			['Category', 'category'],
			['Piggy Bank', 'piggyBank'],
			['Tag', 'tag'],
			['Transaction', 'transaction'],
		]);
		for (const option of optionsOf(attachedTo)) {
			expect(option.description, option.name).toBeTruthy();
		}
	});

	it.each([...PARENTS, ['tag', 'tag', 'Tag', 'tags', 'searchTags']])(
		'shows a record picker for %s only',
		(value, parameter, displayName, _segment, searchListMethod) => {
			const picker = named(parameter);
			expect(picker).toMatchObject({ type: 'resourceLocator', displayName, required: true });
			expect(picker.displayOptions?.show).toEqual({
				resource: ['attachment'],
				operation: ['getAll'],
				attachedTo: [value],
			});
			expect(picker.modes?.[0].typeOptions).toMatchObject({ searchListMethod });
			expect(picker.modes?.map((mode) => mode.displayName)).toEqual([
				'From List',
				value === 'tag' ? 'By Name or ID' : 'By ID',
			]);
		},
	);

	it('offers Return All, Limit, Output and a Trace ID', () => {
		expect(named('returnAll').default).toBe(false);
		expect(named('limit').default).toBe(50);
		expect(named('output').default).toBe('simplified');
		expect(named('fields').placeholder).toContain('filename');
		expect((named('options').options ?? []).map((option) => option.name)).toEqual(['traceId']);
	});
});

describe('Attachment: Get Many', () => {
	it('lists all attachments, 50 by default, simplified', async () => {
		const { json, options, requests } = await run({
			parameters: params(),
			reply: () => page([contract]),
		});
		expect(requests).toHaveLength(1);
		expect(options).toMatchObject({ method: 'GET', url: `${API}/attachments?limit=50&page=1` });
		expect(json).toEqual([simplifiedContract]);
	});

	it.each(PARENTS)(
		'lists the attachments of one %s',
		async (attachedTo, parameter, _displayName, segment) => {
			const { urls } = await run({
				parameters: params({ attachedTo, [parameter]: picked('7') }),
				reply: () => page([contract]),
			});
			expect(urls).toEqual([`${API}/${segment}/7/attachments?limit=50&page=1`]);

			const byId = await run({
				parameters: params({ attachedTo, [parameter]: picked('8', 'id') }),
				reply: () => page([]),
			});
			expect(byId.urls).toEqual([`${API}/${segment}/8/attachments?limit=50&page=1`]);
			expect(byId.json).toEqual([]);
		},
	);

	it.each(PARENTS)(
		'wants a record for %s, and its ID',
		async (attachedTo, parameter, displayName) => {
			expect(await refusal({ parameters: params({ attachedTo, [parameter]: picked('') }) })).toBe(
				`'${displayName}' is required`,
			);
			expect(await refusal({ parameters: params({ attachedTo }) })).toBe(
				`'${displayName}' is required`,
			);
			const message = await refusal({
				parameters: params({ attachedTo, [parameter]: picked('../users', 'id') }),
			});
			expect(message).toContain(displayName);
			expect(message).toContain('ID');
		},
	);

	it('lists the attachments of a tag, by its name or its ID', async () => {
		const byName = await run({
			parameters: params({ attachedTo: 'tag', tag: picked('Holiday 2026') }),
			reply: () => page([contract]),
		});
		expect(byName.urls).toEqual([`${API}/tags/Holiday%202026/attachments?limit=50&page=1`]);

		const byId = await run({
			parameters: params({ attachedTo: 'tag', tag: picked('12', 'nameOrId') }),
			reply: () => page([contract]),
		});
		expect(byId.urls).toEqual([`${API}/tags/12/attachments?limit=50&page=1`]);

		expect(await refusal({ parameters: params({ attachedTo: 'tag', tag: picked('') }) })).toBe(
			"'Tag' is required",
		);
	});

	// Firefly III answers 404 to a tag name with a slash, encoded or not (6.4.0 and 6.7.17).
	it('looks up the ID of a tag whose name has a slash', async () => {
		const tags = [
			{ id: '2', name: 'trips/2026/b', tag: 'trips/2026/b' },
			{ id: '3', name: 'trips/2026', tag: 'trips/2026' },
		];
		const reply = (request: SentRequest): FakeReply => {
			if (request.options.url.includes('/autocomplete/')) return { body: tags };
			if (request.options.url.endsWith('/tags/3')) return { body: { data: { id: '3' } } };
			return page([contract]);
		};
		const traceId = '4c0e2f7a-6d1b-4f5e-9a3c-8b7d6e5f4a3b';

		const found = await run({
			parameters: params({
				attachedTo: 'tag',
				tag: picked('trips/2026'),
				options: { traceId },
			}),
			reply,
		});
		expect(found.urls).toEqual([
			`${API}/autocomplete/tags?query=trips%2F2026&limit=50`,
			`${API}/tags/3`,
			`${API}/tags/3/attachments?limit=50&page=1`,
		]);
		// The lookups belong to the same call as the list.
		for (const request of found.requests) {
			expect(request.options.headers).toMatchObject({ 'X-Trace-Id': traceId });
		}

		const { context, requests } = fakeExecute({
			parameters: params({ attachedTo: 'tag', tag: picked('trips/2027', 'nameOrId') }),
			reply,
		});
		const missing = await failure(router.call(context));
		expect(missing.message).toBe('There is no tag named "trips/2027"');
		expect(requests).toHaveLength(1);
	});

	it('ignores the record of a kind that is not chosen', async () => {
		const { urls } = await run({
			parameters: params({
				attachedTo: 'bill',
				accountId: picked('1'),
				billId: picked('3'),
				tag: picked('Holiday'),
			}),
			reply: () => page([contract]),
		});
		expect(urls).toEqual([`${API}/bills/3/attachments?limit=50&page=1`]);

		const anything = await run({
			parameters: params({ accountId: picked('1'), transactionId: picked('9') }),
			reply: () => page([contract]),
		});
		expect(anything.urls).toEqual([`${API}/attachments?limit=50&page=1`]);
	});

	it('refuses an Attached To it does not know', async () => {
		const message = await refusal({ parameters: params({ attachedTo: 'recurrence' }) });
		expect(message).toBe(
			'\'Attached To\' must be one of anything, account, bill, budget, category, piggyBank, tag, transaction, but got "recurrence"',
		);
	});

	it('stops at the Limit', async () => {
		const { json, urls } = await run({
			parameters: params({ attachedTo: 'transaction', transactionId: picked('9'), limit: 2 }),
			reply: () => page([record('1'), record('2')], 1, 4),
		});
		expect(urls).toEqual([`${API}/transactions/9/attachments?limit=2&page=1`]);
		expect(json.map((item) => item.id)).toEqual(['1', '2']);

		expect(await refusal({ parameters: params({ limit: 0 }) })).toContain('Limit');
	});

	it('reads every page when Return All is on', async () => {
		const { json, urls } = await run({
			parameters: params({ attachedTo: 'account', accountId: picked('7'), returnAll: true }),
			reply: (_request, index) => page([record(String(index + 1))], index + 1, 3),
		});
		expect(urls).toEqual([
			`${API}/accounts/7/attachments?limit=100&page=1`,
			`${API}/accounts/7/attachments?limit=100&page=2`,
			`${API}/accounts/7/attachments?limit=100&page=3`,
		]);
		expect(json.map((item) => item.id)).toEqual(['1', '2', '3']);
	});

	it('returns the record as it is, or only the fields asked for', async () => {
		const raw = await run({
			parameters: params({ output: 'raw' }),
			reply: () => page([contract]),
		});
		expect(raw.json).toEqual([contract]);

		const selected = await run({
			parameters: params({ output: 'selectedFields', fields: 'filename, size, notes' }),
			reply: () => page([contract]),
		});
		expect(selected.json).toEqual([
			{ id: '5', filename: 'contract.pdf', size: 48213, notes: null },
		]);
	});

	it('keeps an attachment whose file was never uploaded', async () => {
		const empty = record('6', { hash: '', size: 0, mime: '', title: null });
		const { json } = await run({ parameters: params(), reply: () => page([empty]) });
		expect(json).toHaveLength(1);
		expect(json[0]).toMatchObject({ id: '6', filename: 'contract.pdf', size: 0 });
	});

	it('pairs each attachment with its input item', async () => {
		const { output, urls } = await run({
			items: [{}, {}],
			parameters: [
				params({ attachedTo: 'bill', billId: picked('3') }),
				params({ attachedTo: 'budget', budgetId: picked('4') }),
			],
			reply: (request) =>
				request.options.url.includes('/bills/')
					? page([record('1'), record('2')])
					: page([record('3')]),
		});
		expect(urls).toEqual([
			`${API}/bills/3/attachments?limit=50&page=1`,
			`${API}/budgets/4/attachments?limit=50&page=1`,
		]);
		expect(output.map((item) => [item.json.id, item.pairedItem])).toEqual([
			['1', { item: 0 }],
			['2', { item: 0 }],
			['3', { item: 1 }],
		]);
	});

	it('sends a Trace ID, and refuses one that is not a UUID', async () => {
		const traceId = '4c0e2f7a-6d1b-4f5e-9a3c-8b7d6e5f4a3b';
		const { options } = await run({
			parameters: params({ options: { traceId } }),
			reply: () => page([]),
		});
		expect(options.headers).toEqual({ Accept: 'application/json', 'X-Trace-Id': traceId });

		expect(await refusal({ parameters: params({ options: { traceId: 'abc' } }) })).toContain(
			'Trace ID',
		);
	});

	it('says that the record does not exist, without the address of the server', async () => {
		const { context } = fakeExecute({
			parameters: params({ attachedTo: 'piggyBank', piggyBankId: picked('99') }),
			reply: () => {
				throw httpError(404, { message: 'Resource not found', exception: 'NotFoundHttpException' });
			},
		});
		const error = await failure(router.call(context));
		expect(error).toMatchObject({ name: 'NodeApiError', httpCode: '404' });
		expect(`${error.message} ${error.description}`).not.toContain('firefly.test');
	});

	it('returns an error item per input item when the node continues on fail', async () => {
		const { output } = await run({
			continueOnFail: true,
			items: [{}, {}],
			parameters: [params({ attachedTo: 'bill', billId: picked('') }), params()],
			reply: () => page([contract]),
		});
		expect(output).toEqual([
			{ json: { error: "'Bill' is required" }, pairedItem: { item: 0 } },
			{ json: simplifiedContract, pairedItem: { item: 1 } },
		]);
	});
});

// Create, Download, Get, Update and Delete.

/** Bytes that are no text in any encoding: every value, in an order of no meaning. */
const BYTES = Buffer.from(Array.from({ length: 256 }, (_value, index) => (index * 73 + 11) % 256));
const receipt = { data: BYTES, fileName: 'receipt.pdf', mimeType: 'application/pdf' };

const create = (rest: IDataObject = {}): IDataObject =>
	params({
		operation: 'create',
		attachTo: 'bill',
		billId: picked('3'),
		binaryPropertyName: 'data',
		...rest,
	});
const one = (operation: string, rest: IDataObject = {}): IDataObject =>
	params({ operation, attachmentId: '5', ...rest });

/** What was sent, as `METHOD path`, without the address of the server. */
const calls = (requests: SentRequest[]) =>
	requests.map((request) => `${request.options.method} ${request.options.url.replace(API, '')}`);

const EMPTY_LIST = { status: 422, body: [] };
const refusedFile = () => httpError(EMPTY_LIST.status, EMPTY_LIST.body);

/** Answers a create the way Firefly III does: the record, 204 to the upload, the record again. */
const creating =
	(id = '5', upload: () => FakeReply = () => ({ statusCode: 204, body: '' })) =>
	(request: SentRequest): FakeReply => {
		const { method, url } = request.options;
		if (url.endsWith('/upload')) return upload();
		if (method === 'DELETE') return { statusCode: 204, body: '' };
		if (method === 'POST') return { body: { data: record(id, { size: 0, mime: '', hash: '' }) } };
		if (url.endsWith(`/attachments/${id}`)) return { body: { data: record(id) } };
		if (url.includes('/tags/')) return { body: { data: { id: '12', attributes: {} } } };
		if (url.includes('/transactions/')) {
			return {
				body: {
					data: {
						id: '9',
						attributes: {
							// Firefly III returns the splits in another order than they were created in.
							transactions: [{ transaction_journal_id: '22' }, { transaction_journal_id: '21' }],
						},
					},
				},
			};
		}
		return {};
	};

async function fails(setup: FakeSetup) {
	const { context, requests } = fakeExecute(setup);
	const error = await failure(router.call(context));
	return { error, requests, sent: calls(requests) };
}

describe('Attachment: what the form offers for one attachment', () => {
	it('asks what to attach the file to, without an expression and without Anything', () => {
		const attachTo = named('attachTo', 'create');
		expect(attachTo).toMatchObject({ type: 'options', noDataExpression: true });
		expect(attachTo.default).toBe('transaction');
		expect(optionsOf(attachTo).map((option) => [option.name, option.value])).toEqual([
			['Account', 'account'],
			['Bill', 'bill'],
			['Budget', 'budget'],
			['Category', 'category'],
			['Piggy Bank', 'piggyBank'],
			['Tag', 'tag'],
			['Transaction', 'transaction'],
		]);
		for (const option of optionsOf(attachTo)) {
			expect(option.description, option.name).toBeTruthy();
		}
		// Another name than on Get Many, whose list has one value more.
		expect(shown.filter((property) => property.name === 'attachedTo')).toHaveLength(1);
	});

	it.each([...PARENTS, ['tag', 'tag', 'Tag', 'tags', 'searchTags']])(
		'shows the record picker of a %s on Create, as on Get Many',
		(value, parameter, displayName, _segment, searchListMethod) => {
			const picker = named(parameter, 'create');
			expect(picker).toMatchObject({ type: 'resourceLocator', displayName, required: true });
			expect(picker.displayOptions?.show).toEqual({
				resource: ['attachment'],
				operation: ['create'],
				attachTo: [value],
			});
			expect(picker.modes).toEqual(named(parameter).modes);
			expect(picker.modes?.[0].typeOptions).toMatchObject({ searchListMethod });
		},
	);

	it('takes the file from a binary field of the input, and the rest as additional fields', () => {
		expect(named('binaryPropertyName', 'create')).toMatchObject({
			displayName: 'Input Binary Field',
			type: 'string',
			default: 'data',
			required: true,
		});
		const additional = named('additionalFields', 'create');
		expect(namesIn(additional)).toEqual(['fileName', 'notes', 'splitId', 'title']);
		// The split is asked for a transaction only.
		const split = (additional.options ?? []).find((option) => option.name === 'splitId');
		expect(split).toMatchObject({
			displayName: 'Split ID',
			displayOptions: { show: { '/attachTo': ['transaction'] } },
		});
		expect(namesIn(named('options', 'create'))).toEqual(['traceId']);
	});

	it.each(['delete', 'download', 'get', 'update'])(
		'names the attachment of %s by its ID',
		(operation) => {
			expect(named('attachmentId', operation)).toMatchObject({
				displayName: 'Attachment ID',
				type: 'string',
				required: true,
			});
		},
	);

	it('offers the Output on Get and on Download, and a field for the file on Download', () => {
		expect(named('output', 'get').default).toBe('simplified');
		expect(named('output', 'download').default).toBe('simplified');
		expect(namesIn(named('options', 'get'))).toEqual(['traceId']);
		expect(namesIn(named('options', 'delete'))).toEqual(['traceId']);
		const options = named('options', 'download');
		expect(namesIn(options)).toEqual(['binaryPropertyName', 'traceId']);
		expect(options.options?.[0]).toMatchObject({
			displayName: 'Put Output File in Field',
			default: 'data',
		});
	});

	it('offers the three texts and a new file on Update', () => {
		const fields = named('updateFields', 'update');
		expect(namesIn(fields)).toEqual(['fileName', 'notes', 'replaceFileFrom', 'title']);
		expect(fields.options).toMatchObject([
			{ displayName: 'File Name' },
			{ displayName: 'Notes' },
			{ displayName: 'Replace File From Field', default: 'data' },
			{ displayName: 'Title' },
		]);
	});
});

describe('Attachment: Create', () => {
	it('creates the record, uploads the bytes and reads the record again', async () => {
		const { json, requests, output } = await run({
			parameters: create(),
			files: [{ data: receipt }],
			reply: creating(),
		});
		expect(calls(requests)).toEqual([
			'POST /attachments',
			'POST /attachments/5/upload',
			'GET /attachments/5',
		]);
		// The name of the file in the input is the name of the attachment.
		expect(requests[0].options.body).toEqual({
			filename: 'receipt.pdf',
			attachable_type: 'Bill',
			attachable_id: '3',
		});
		expect(requests[0].options.headers).toMatchObject({ 'Content-Type': 'application/json' });

		const upload = requests[1].options;
		expect(Buffer.isBuffer(upload.body)).toBe(true);
		expect((upload.body as Buffer).equals(BYTES)).toBe(true);
		expect(upload.headers).toEqual({
			Accept: 'application/json',
			'Content-Type': 'application/octet-stream',
		});
		expect(upload).toMatchObject({ returnFullResponse: true, disableFollowRedirect: true });
		expect(upload.encoding).toBeUndefined();

		// The record as it is after the upload, not as the create returned it.
		expect(json).toEqual([simplifiedContract]);
		expect(output[0]).not.toHaveProperty('binary');
	});

	it.each([
		['account', 'accountId', 'Account'],
		['bill', 'billId', 'Bill'],
		['budget', 'budgetId', 'Budget'],
		['category', 'categoryId', 'Category'],
		['piggyBank', 'piggyBankId', 'PiggyBank'],
	])('attaches to a %s by its ID, without asking for it', async (attachTo, parameter, type) => {
		const { requests } = await run({
			parameters: create({ attachTo, billId: undefined, [parameter]: picked('7', 'id') }),
			files: [{ data: receipt }],
			reply: creating(),
		});
		expect(calls(requests)[0]).toBe('POST /attachments');
		expect(requests[0].options.body).toMatchObject({ attachable_type: type, attachable_id: '7' });
	});

	it.each([...PARENTS, ['tag', 'tag', 'Tag']])(
		'wants the record of a %s before anything is sent',
		async (attachTo, parameter, displayName) => {
			const parameters = create({ attachTo, billId: undefined });
			expect(await refusal({ parameters, files: [{ data: receipt }] })).toBe(
				`'${displayName}' is required`,
			);
			expect(
				await refusal({
					parameters: { ...parameters, [parameter]: picked('') },
					files: [{ data: receipt }],
				}),
			).toBe(`'${displayName}' is required`);
		},
	);

	// A new attachment takes the ID of a tag only: a name gives 422 (6.4.0 and 6.7.17).
	it('asks for the ID of a tag, which the picker names by its name', async () => {
		const { requests } = await run({
			parameters: create({ attachTo: 'tag', tag: picked('Holiday 2026') }),
			files: [{ data: receipt }],
			reply: creating(),
		});
		expect(calls(requests)).toEqual([
			'GET /tags/Holiday%202026',
			'POST /attachments',
			'POST /attachments/5/upload',
			'GET /attachments/5',
		]);
		expect(requests[1].options.body).toMatchObject({ attachable_type: 'Tag', attachable_id: '12' });
	});

	it('takes the ID of a tag whose name has a slash from the lookup', async () => {
		const { requests } = await run({
			parameters: create({ attachTo: 'tag', tag: picked('trips/2026', 'nameOrId') }),
			files: [{ data: receipt }],
			reply: (request) => {
				if (request.options.url.includes('/autocomplete/')) {
					return { body: [{ id: '3', name: 'trips/2026', tag: 'trips/2026' }] };
				}
				return creating()(request);
			},
		});
		// The tag is not read by its ID: the ID goes into the body, where another
		// tag that is named "3" cannot take its place.
		expect(calls(requests).slice(0, 2)).toEqual([
			'GET /autocomplete/tags?query=trips%2F2026&limit=50',
			'POST /attachments',
		]);
		expect(requests[1].options.body).toMatchObject({ attachable_type: 'Tag', attachable_id: '3' });
	});

	it('fails when Firefly III has no such tag, before a record is created', async () => {
		const { error, sent } = await fails({
			parameters: create({ attachTo: 'tag', tag: picked('Nowhere') }),
			files: [{ data: receipt }],
			reply: () => {
				throw httpError(404, { message: 'Resource not found' });
			},
		});
		expect(error).toMatchObject({ httpCode: '404' });
		expect(sent).toEqual(['GET /tags/Nowhere']);
	});

	// A file belongs to a split, which is a journal with an ID of its own.
	it('attaches to the split of a transaction that was created first', async () => {
		const { requests } = await run({
			parameters: create({ attachTo: 'transaction', transactionId: picked('9') }),
			files: [{ data: receipt }],
			reply: creating(),
		});
		expect(calls(requests)).toEqual([
			'GET /transactions/9',
			'POST /attachments',
			'POST /attachments/5/upload',
			'GET /attachments/5',
		]);
		expect(requests[1].options.body).toMatchObject({
			attachable_type: 'TransactionJournal',
			attachable_id: '21',
		});
	});

	it('attaches to the split that is named, when the transaction has it', async () => {
		const parameters = (splitId: unknown) =>
			create({
				attachTo: 'transaction',
				transactionId: picked('9'),
				additionalFields: { splitId },
			});
		for (const split of ['22', 22, ' 22 ']) {
			const { requests } = await run({
				parameters: parameters(split),
				files: [{ data: receipt }],
				reply: creating(),
			});
			expect(requests[1].options.body).toMatchObject({
				attachable_type: 'TransactionJournal',
				attachable_id: '22',
			});
		}

		// The ID of the transaction is not the ID of one of its splits.
		const { error, sent } = await fails({
			parameters: parameters('9'),
			files: [{ data: receipt }],
			reply: creating(),
		});
		expect(error.message).toBe("'Split ID' 9 is not a split of the transaction 9");
		expect(error.description).toContain('22, 21');
		expect(sent).toEqual(['GET /transactions/9']);

		expect(await refusal({ parameters: parameters('21a'), files: [{ data: receipt }] })).toBe(
			'\'Split ID\' must be a whole number, but got "21a"',
		);
	});

	it('does not look at the split of anything but a transaction', async () => {
		const { requests } = await run({
			parameters: create({ additionalFields: { splitId: 'x' } }),
			files: [{ data: receipt }],
			reply: creating(),
		});
		expect(calls(requests)[0]).toBe('POST /attachments');
		expect(requests[0].options.body).toEqual({
			filename: 'receipt.pdf',
			attachable_type: 'Bill',
			attachable_id: '3',
		});
	});

	it('sends the file name, the title and the notes that were added', async () => {
		const { requests } = await run({
			parameters: create({
				additionalFields: { fileName: 'Contract 2026.pdf', title: 'Contract', notes: 'Signed' },
			}),
			files: [{ data: receipt }],
			reply: creating(),
		});
		expect(requests[0].options.body).toEqual({
			filename: 'Contract 2026.pdf',
			title: 'Contract',
			notes: 'Signed',
			attachable_type: 'Bill',
			attachable_id: '3',
		});
	});

	// `null` and an empty text give 422 on create (6.4.0 and 6.7.17).
	it('leaves out a field that was added and left empty', async () => {
		const { requests } = await run({
			parameters: create({ additionalFields: { fileName: ' ', title: '', notes: null } }),
			files: [{ data: receipt }],
			reply: creating(),
		});
		expect(requests[0].options.body).toEqual({
			filename: 'receipt.pdf',
			attachable_type: 'Bill',
			attachable_id: '3',
		});
	});

	it('wants a file name when the file in the input has none', async () => {
		const nameless = { data: { data: BYTES } };
		expect(await refusal({ parameters: create(), files: [nameless] })).toBe(
			"'File Name' is required",
		);
		const { requests } = await run({
			parameters: create({ additionalFields: { fileName: 'scan.bin' } }),
			files: [nameless],
			reply: creating(),
		});
		expect(requests[0].options.body).toMatchObject({ filename: 'scan.bin' });
	});

	it('reads the file from the binary field that is named', async () => {
		const other = { data: Buffer.from('other'), fileName: 'other.txt' };
		const { requests } = await run({
			parameters: create({ binaryPropertyName: ' scan ' }),
			files: [{ data: receipt, scan: other }],
			reply: creating(),
		});
		expect(requests[0].options.body).toMatchObject({ filename: 'other.txt' });
		expect((requests[1].options.body as Buffer).toString()).toBe('other');
	});

	it('fails before anything is sent when the input has no such file', async () => {
		expect(await refusal({ parameters: create(), files: [{ scan: receipt }] })).toContain(
			"no binary field 'data'",
		);
		expect(await refusal({ parameters: create() })).toContain("no binary field 'data'");
		expect(
			await refusal({ parameters: create({ binaryPropertyName: '' }), files: [{ data: receipt }] }),
		).toBe("'Input Binary Field' is required");
		expect(
			await refusal({
				parameters: create({ binaryPropertyName: { data: 'x' } }),
				files: [{ data: receipt }],
			}),
		).toBe("'Input Binary Field' must be the name of a binary field, but got an object");
	});

	// Firefly III answers 422 without a reason to an upload without a body.
	it('refuses an empty file before anything is sent', async () => {
		const empty = { data: { data: Buffer.alloc(0), fileName: 'empty.txt' } };
		expect(await refusal({ parameters: create(), files: [empty] })).toBe(
			'The file in the binary field "data" is empty',
		);
		// Also before the transaction or the tag is asked for.
		expect(
			await refusal({
				parameters: create({ attachTo: 'transaction', transactionId: picked('9') }),
				files: [empty],
			}),
		).toBe('The file in the binary field "data" is empty');
	});

	it('deletes the record again when Firefly III refuses the file, and says so', async () => {
		const { error, sent } = await fails({
			parameters: create(),
			files: [{ data: receipt }],
			reply: creating('5', () => {
				throw refusedFile();
			}),
		});
		expect(sent).toEqual([
			'POST /attachments',
			'POST /attachments/5/upload',
			'DELETE /attachments/5',
		]);
		expect(error).toMatchObject({ name: 'NodeApiError', httpCode: '422' });
		expect(error.message).toBe(
			'Firefly III refused the file (HTTP 422). The attachment that was created for the file was deleted again',
		);
		// The two causes of a refusal that comes without a reason.
		expect(error.description).toContain('empty file');
		expect(error.description).toContain('type');
		expect(error.description).toContain('CSV');
		expect(error.context.itemIndex).toBe(0);
	});

	it('says that an empty attachment is left when it cannot be deleted either', async () => {
		const { error, sent } = await fails({
			parameters: create(),
			files: [{ data: receipt }],
			reply: (request) => {
				if (request.options.method === 'DELETE') {
					throw httpError(500, { message: 'Internal Firefly III Exception: no.' });
				}
				return creating('8', () => {
					throw refusedFile();
				})(request);
			},
		});
		expect(sent).toEqual([
			'POST /attachments',
			'POST /attachments/8/upload',
			'DELETE /attachments/8',
		]);
		// The failure of the upload is the error, not the failure of the cleanup.
		expect(error).toMatchObject({ httpCode: '422' });
		expect(error.message).toBe(
			'Firefly III refused the file (HTTP 422). The attachment 8 that was created for the file could not be deleted, and is left without a file',
		);
		expect(error.description).toContain(
			'Delete the attachment 8, or give it a file with the operation Update.',
		);
	});

	it.each([
		// nginx in front of 6.7.17 answers with a page of its own.
		[413, '<html><head><title>413 Request Entity Too Large</title></head></html>'],
		// 6.4.0, where nginx lets more through than PHP takes.
		[500, { message: 'Internal Firefly III Exception: The POST data is too large.' }],
	])('says that the file is too large for the server (HTTP %s)', async (status, body) => {
		const { error, sent } = await fails({
			parameters: create(),
			files: [{ data: receipt }],
			reply: creating('5', () => {
				throw httpError(status, body);
			}),
		});
		expect(sent).toContain('DELETE /attachments/5');
		expect(error).toMatchObject({ httpCode: String(status) });
		expect(error.message).toBe(
			`The file is too large for the server (HTTP ${status}). The attachment that was created for the file was deleted again`,
		);
		expect(error.description).toContain('100 MB');
		expect(error.description).not.toContain('login page');
	});

	it('says that the attachment exists when it cannot be read after the upload', async () => {
		const { error, sent } = await fails({
			parameters: create(),
			files: [{ data: receipt }],
			reply: (request) => {
				if (request.options.method === 'GET') {
					throw httpError(500, { message: 'Internal Firefly III Exception: gone.' });
				}
				return creating()(request);
			},
		});
		// Nothing is deleted: the attachment has its file.
		expect(sent).toEqual(['POST /attachments', 'POST /attachments/5/upload', 'GET /attachments/5']);
		expect(error).toMatchObject({ httpCode: '500' });
		expect(error.message).toBe(
			'Internal Firefly III Exception: gone. The attachment 5 was created and has its file, but could not be read afterwards',
		);
	});

	it('passes on any other failure of the upload, and still cleans up', async () => {
		const { error, sent } = await fails({
			parameters: create(),
			files: [{ data: receipt }],
			reply: creating('5', () => {
				throw httpError(500, { message: 'Internal Firefly III Exception: disk full.' });
			}),
		});
		expect(sent).toContain('DELETE /attachments/5');
		expect(error.message).toBe(
			'Internal Firefly III Exception: disk full. The attachment that was created for the file was deleted again',
		);
		expect(`${error.message} ${error.description}`).not.toContain('firefly.test');
	});

	it('uploads nothing when the record is refused', async () => {
		const { error, sent } = await fails({
			parameters: create({ billId: picked('99999999') }),
			files: [{ data: receipt }],
			reply: () => {
				throw httpError(422, {
					message: 'The given ID seems invalid for this model.',
					errors: { attachable_id: ['The given ID seems invalid for this model.'] },
				});
			},
		});
		expect(sent).toEqual(['POST /attachments']);
		expect(error.message).toBe(
			"Firefly III rejected the data: 'attachable_id': The given ID seems invalid for this model.",
		);
	});

	it('does not upload to a record that came back without an ID', async () => {
		const { error, sent } = await fails({
			parameters: create(),
			files: [{ data: receipt }],
			reply: () => ({ body: { data: { type: 'attachments', attributes: {} } } }),
		});
		expect(sent).toEqual(['POST /attachments']);
		expect(error.message).toBe('Firefly III returned the new attachment without an ID');
	});

	it('sends the Trace ID with every request of the create', async () => {
		const traceId = '4c0e2f7a-6d1b-4f5e-9a3c-8b7d6e5f4a3b';
		const { requests } = await run({
			parameters: create({
				attachTo: 'transaction',
				transactionId: picked('9'),
				options: { traceId },
			}),
			files: [{ data: receipt }],
			reply: creating(),
		});
		expect(requests).toHaveLength(4);
		for (const request of requests) {
			expect(request.options.headers).toMatchObject({ 'X-Trace-Id': traceId });
		}

		const failed = await fails({
			parameters: create({ options: { traceId } }),
			files: [{ data: receipt }],
			reply: creating('5', () => {
				throw refusedFile();
			}),
		});
		expect(failed.requests[2].options).toMatchObject({
			method: 'DELETE',
			headers: { 'X-Trace-Id': traceId },
		});
	});

	it('refuses an Attach To it does not know', async () => {
		expect(
			await refusal({ parameters: create({ attachTo: 'anything' }), files: [{ data: receipt }] }),
		).toBe(
			'\'Attach To\' must be one of account, bill, budget, category, piggyBank, tag, transaction, but got "anything"',
		);
	});

	it('returns an error item for the input item whose file is refused, and goes on', async () => {
		const { output, requests } = await run({
			continueOnFail: true,
			items: [{}, {}],
			parameters: [create(), create({ billId: picked('4') })],
			files: [
				{ data: { data: Buffer.from('<?php echo 1;'), fileName: 'a.php' } },
				{ data: receipt },
			],
			reply: (request) =>
				creating('5', () => {
					if (
						Buffer.from(request.options.body as Buffer)
							.toString()
							.startsWith('<?php')
					) {
						throw refusedFile();
					}
					return { statusCode: 204, body: '' };
				})(request),
		});
		expect(calls(requests)).toEqual([
			'POST /attachments',
			'POST /attachments/5/upload',
			'DELETE /attachments/5',
			'POST /attachments',
			'POST /attachments/5/upload',
			'GET /attachments/5',
		]);
		expect(output).toEqual([
			{
				json: {
					error:
						'Firefly III refused the file (HTTP 422). The attachment that was created for the file was deleted again',
				},
				pairedItem: { item: 0 },
			},
			{ json: simplifiedContract, pairedItem: { item: 1 } },
		]);
	});
});

describe('Attachment: Download', () => {
	const downloading =
		(attributes: IDataObject = {}, headers: IDataObject = {}) =>
		(request: SentRequest): FakeReply =>
			request.options.url.endsWith('/download')
				? {
						headers: {
							'content-type': 'application/octet-stream',
							'content-disposition': 'attachment; filename="from-header.bin"',
							...headers,
						},
						body: BYTES,
					}
				: { body: { data: record('5', attributes) } };

	it('reads the record, then the file, and names the file as the record says', async () => {
		const { output, requests } = await run({
			parameters: one('download'),
			reply: downloading(),
		});
		expect(calls(requests)).toEqual(['GET /attachments/5', 'GET /attachments/5/download']);
		// The bytes, not text: n8n would damage every file that is not text.
		expect(requests[1].options).toMatchObject({ encoding: 'arraybuffer', json: true });
		expect(requests[1].options.headers).toEqual({ Accept: 'application/json' });
		expect(requests[0].options.encoding).toBeUndefined();

		expect(output).toEqual([
			{
				json: simplifiedContract,
				binary: {
					data: {
						data: BYTES.toString('base64'),
						// Firefly III says application/octet-stream for every download.
						mimeType: 'application/pdf',
						fileName: 'contract.pdf',
					},
				},
				pairedItem: { item: 0 },
			},
		]);
	});

	it('puts the file in the field that is named', async () => {
		const { output } = await run({
			parameters: one('download', { options: { binaryPropertyName: ' receipt ' } }),
			reply: downloading(),
		});
		expect(Object.keys(output[0].binary ?? {})).toEqual(['receipt']);

		const unnamed = await run({
			parameters: one('download', { options: { binaryPropertyName: ' ' } }),
			reply: downloading(),
		});
		expect(Object.keys(unnamed.output[0].binary ?? {})).toEqual(['data']);
	});

	// Firefly III keeps a file name as it was given, with any folder (6.4.0 and 6.7.17).
	it.each([
		['../../etc/passwd', 'passwd'],
		['dir/sub/file.txt', 'file.txt'],
		['C:\\Users\\me\\scan.png', 'scan.png'],
		['Café ü 日本.txt', 'Café ü 日本.txt'],
		[' spaced .txt ', 'spaced .txt'],
	])('keeps only the last part of the file name %s', async (filename, expected) => {
		const { output } = await run({
			parameters: one('download'),
			reply: downloading({ filename }),
		});
		expect(output[0].binary?.data.fileName).toBe(expected);
	});

	it('falls back to the name in the reply, and to one of its own', async () => {
		for (const filename of ['..', 'folder/', '', null]) {
			const { output } = await run({
				parameters: one('download'),
				reply: downloading({ filename }),
			});
			expect(output[0].binary?.data.fileName, String(filename)).toBe('from-header.bin');
		}
		const { output } = await run({
			parameters: one('download'),
			reply: downloading({ filename: null }, { 'content-disposition': 'attachment' }),
		});
		expect(output[0].binary?.data.fileName).toBe('attachment-5');
	});

	it('leaves the type to n8n when the record has none', async () => {
		const { output } = await run({
			parameters: one('download'),
			reply: downloading({ mime: '' }),
		});
		// What the stand-in for n8n's helper says when it is given no type.
		expect(output[0].binary?.data.mimeType).toBe('application/octet-stream');
	});

	it('returns the record as it is, or only the fields asked for, next to the file', async () => {
		const raw = await run({
			parameters: one('download', { output: 'raw' }),
			reply: downloading(),
		});
		expect(raw.json).toEqual([contract]);
		expect(raw.output[0].binary?.data.fileName).toBe('contract.pdf');

		const selected = await run({
			parameters: one('download', { output: 'selectedFields', fields: 'size,notes' }),
			reply: downloading(),
		});
		expect(selected.json).toEqual([{ id: '5', size: 48213, notes: null }]);
		expect(selected.output[0].binary?.data.mimeType).toBe('application/pdf');

		expect(
			await refusal({ parameters: one('download', { output: 'selectedFields', fields: '' }) }),
		).toContain("'Fields' is required");
	});

	it('does not ask for the file of an attachment that does not exist', async () => {
		const { error, sent } = await fails({
			parameters: one('download', { attachmentId: '404' }),
			reply: () => {
				throw httpError(404, { message: 'Resource not found' });
			},
		});
		expect(sent).toEqual(['GET /attachments/404']);
		expect(error).toMatchObject({ httpCode: '404' });
	});

	it('passes on that nothing was uploaded for the attachment yet', async () => {
		const { error, sent } = await fails({
			parameters: one('download'),
			reply: (request) => {
				if (!request.options.url.endsWith('/download')) {
					return { body: { data: record('5', { size: 0, mime: '', hash: '' }) } };
				}
				// A request for a file gets every body as bytes.
				throw httpError(
					500,
					Buffer.from(
						JSON.stringify({
							message: 'Internal Firefly III Exception: 200000: File has not been uploaded (yet).',
						}),
					),
				);
			},
		});
		expect(sent).toEqual(['GET /attachments/5', 'GET /attachments/5/download']);
		expect(error.message).toBe(
			'Internal Firefly III Exception: 200000: File has not been uploaded (yet).',
		);
	});

	it('fails when the reply is not a download', async () => {
		const { error } = await fails({
			parameters: one('download'),
			reply: (request) =>
				request.options.url.endsWith('/download')
					? { headers: { 'content-type': 'text/html' }, body: Buffer.from('<html>Sign in</html>') }
					: { body: { data: contract } },
		});
		expect(error.message).toBe('Firefly III did not answer with a file');
	});

	it('sends the Trace ID with both requests', async () => {
		const traceId = '4c0e2f7a-6d1b-4f5e-9a3c-8b7d6e5f4a3b';
		const { requests } = await run({
			parameters: one('download', { options: { traceId } }),
			reply: downloading(),
		});
		expect(requests.map((request) => request.options.headers?.['X-Trace-Id'])).toEqual([
			traceId,
			traceId,
		]);
	});
});

describe('Attachment: Get and Delete', () => {
	it('gets one attachment, simplified, raw or with the fields asked for', async () => {
		const reply = () => ({ body: { data: contract } });
		const simplified = await run({ parameters: one('get'), reply });
		expect(calls(simplified.requests)).toEqual(['GET /attachments/5']);
		expect(simplified.json).toEqual([simplifiedContract]);

		expect((await run({ parameters: one('get', { output: 'raw' }), reply })).json).toEqual([
			contract,
		]);
		expect(
			(
				await run({
					parameters: one('get', { output: 'selectedFields', fields: 'filename,notes' }),
					reply,
				})
			).json,
		).toEqual([{ id: '5', filename: 'contract.pdf', notes: null }]);
	});

	it('deletes one attachment', async () => {
		const { json, requests } = await run({
			parameters: one('delete', { attachmentId: 12 }),
			reply: () => ({ statusCode: 204, body: '' }),
		});
		expect(calls(requests)).toEqual(['DELETE /attachments/12']);
		expect(json).toEqual([{ deleted: true }]);
	});

	it.each(['delete', 'download', 'get', 'update'])(
		'wants the ID of the attachment for %s, as a whole number',
		async (operation) => {
			const rest = { updateFields: { title: 'x' } };
			expect(await refusal({ parameters: one(operation, { ...rest, attachmentId: ' ' }) })).toBe(
				"'Attachment ID' is required",
			);
			expect(await refusal({ parameters: params({ operation, ...rest }) })).toBe(
				"'Attachment ID' is required",
			);
			expect(
				await refusal({ parameters: one(operation, { ...rest, attachmentId: '5/download' }) }),
			).toBe('\'Attachment ID\' must be a whole number, but got "5/download"');
		},
	);

	it('passes on that the attachment does not exist', async () => {
		for (const operation of ['get', 'delete']) {
			const { error } = await fails({
				parameters: one(operation),
				reply: () => {
					throw httpError(404, { message: 'Resource not found' });
				},
			});
			expect(error).toMatchObject({ name: 'NodeApiError', httpCode: '404' });
			expect(`${error.message} ${error.description}`).not.toContain('firefly.test');
		}
	});
});

describe('Attachment: Update', () => {
	const updating =
		(upload: () => FakeReply = () => ({ statusCode: 204, body: '' })) =>
		(request: SentRequest): FakeReply => {
			if (request.options.url.endsWith('/upload')) return upload();
			if (request.options.method === 'PUT') return { body: { data: record('5', { size: 1 }) } };
			return { body: { data: contract } };
		};

	it('changes the texts with one request', async () => {
		const { json, requests } = await run({
			parameters: one('update', {
				updateFields: { fileName: 'new.pdf', title: 'New', notes: 'Changed' },
			}),
			reply: updating(),
		});
		expect(calls(requests)).toEqual(['PUT /attachments/5']);
		expect(requests[0].options.body).toEqual({
			filename: 'new.pdf',
			title: 'New',
			notes: 'Changed',
		});
		expect(json).toEqual([{ ...simplifiedContract, size: 1 }]);
	});

	it('sends only the field that was added', async () => {
		const { requests } = await run({
			parameters: one('update', { updateFields: { notes: 'Only this' } }),
			reply: updating(),
		});
		expect(requests[0].options.body).toEqual({ notes: 'Only this' });
	});

	it('replaces the file and reads the record again', async () => {
		const { json, requests } = await run({
			parameters: one('update', { updateFields: { replaceFileFrom: 'data' } }),
			files: [{ data: receipt }],
			reply: updating(),
		});
		expect(calls(requests)).toEqual(['POST /attachments/5/upload', 'GET /attachments/5']);
		expect((requests[0].options.body as Buffer).equals(BYTES)).toBe(true);
		expect(requests[0].options.headers).toMatchObject({
			'Content-Type': 'application/octet-stream',
		});
		expect(json).toEqual([simplifiedContract]);
	});

	it('changes the texts first, then the file', async () => {
		const { json, requests } = await run({
			parameters: one('update', { updateFields: { replaceFileFrom: 'scan', title: 'New' } }),
			files: [{ scan: receipt }],
			reply: updating(),
		});
		expect(calls(requests)).toEqual([
			'PUT /attachments/5',
			'POST /attachments/5/upload',
			'GET /attachments/5',
		]);
		// The name of the new file is not sent: the attachment keeps its name.
		expect(requests[0].options.body).toEqual({ title: 'New' });
		expect(json).toEqual([simplifiedContract]);
	});

	it('refuses when nothing was added', async () => {
		expect(await refusal({ parameters: one('update', { updateFields: {} }) })).toBe(
			"Add at least one field to 'Update Fields'",
		);
		expect(await refusal({ parameters: one('update') })).toBe(
			"Add at least one field to 'Update Fields'",
		);
	});

	// `null` and an empty text give 422 (6.4.0 and 6.7.17).
	it.each([
		['fileName', 'File Name'],
		['title', 'Title'],
		['notes', 'Notes'],
	])('refuses to clear %s', async (name, label) => {
		for (const empty of ['', ' ', null]) {
			expect(
				await refusal({ parameters: one('update', { updateFields: { [name]: empty } }) }),
			).toBe(`'${label}' cannot be empty`);
		}
	});

	it('checks the new file before anything is changed', async () => {
		const updateFields = { title: 'New', replaceFileFrom: 'data' };
		expect(
			await refusal({
				parameters: one('update', { updateFields }),
				files: [{ data: { data: Buffer.alloc(0), fileName: 'empty.txt' } }],
			}),
		).toBe('The file in the binary field "data" is empty');
		expect(await refusal({ parameters: one('update', { updateFields }) })).toContain(
			"no binary field 'data'",
		);
		expect(
			await refusal({
				parameters: one('update', { updateFields: { title: 'New', replaceFileFrom: '' } }),
				files: [{ data: receipt }],
			}),
		).toBe("'Replace File From Field' is required");
	});

	it('says that the texts were changed when the new file is refused', async () => {
		const { error, sent } = await fails({
			parameters: one('update', { updateFields: { title: 'New', replaceFileFrom: 'data' } }),
			files: [{ data: receipt }],
			reply: updating(() => {
				throw refusedFile();
			}),
		});
		// The attachment had a file before, so nothing is deleted.
		expect(sent).toEqual(['PUT /attachments/5', 'POST /attachments/5/upload']);
		expect(error).toMatchObject({ httpCode: '422' });
		expect(error.message).toBe(
			'Firefly III refused the file (HTTP 422). The other fields were changed, but the file was not replaced',
		);
	});

	it('says that the file was replaced when the attachment cannot be read afterwards', async () => {
		const { error, sent } = await fails({
			parameters: one('update', { updateFields: { replaceFileFrom: 'data' } }),
			files: [{ data: receipt }],
			reply: (request) => {
				if (request.options.method === 'GET') {
					throw httpError(500, { message: 'Internal Firefly III Exception: gone.' });
				}
				return updating()(request);
			},
		});
		expect(sent).toEqual(['POST /attachments/5/upload', 'GET /attachments/5']);
		expect(error.message).toBe(
			'Internal Firefly III Exception: gone. The file was replaced, but the attachment could not be read afterwards',
		);
	});

	it('says only that the file was refused when nothing else was to change', async () => {
		const { error, sent } = await fails({
			parameters: one('update', { updateFields: { replaceFileFrom: 'data' } }),
			files: [{ data: receipt }],
			reply: updating(() => {
				throw refusedFile();
			}),
		});
		expect(sent).toEqual(['POST /attachments/5/upload']);
		expect(error.message).toBe('Firefly III refused the file (HTTP 422)');
	});

	it('sends the Trace ID with every request of the update', async () => {
		const traceId = '4c0e2f7a-6d1b-4f5e-9a3c-8b7d6e5f4a3b';
		const { requests } = await run({
			parameters: one('update', {
				updateFields: { title: 'New', replaceFileFrom: 'data' },
				options: { traceId },
			}),
			files: [{ data: receipt }],
			reply: updating(),
		});
		expect(requests).toHaveLength(3);
		for (const request of requests) {
			expect(request.options.headers).toMatchObject({ 'X-Trace-Id': traceId });
		}
	});
});
