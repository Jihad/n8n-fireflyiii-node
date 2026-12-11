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
const named = (name: string): INodeProperties => {
	const found = shown.filter((property) => property.name === name);
	expect(found, name).toHaveLength(1);
	return found[0];
};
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
	it('registers Get Many', () => {
		expect(
			optionsOf(named('operation')).map((option) => [option.name, option.value, option.action]),
		).toEqual([['Get Many', 'getAll', 'Get many attachments']]);
		expect(optionsOf(named('operation'))[0].description).toBeTruthy();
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
				`${displayName} is required`,
			);
			expect(await refusal({ parameters: params({ attachedTo }) })).toBe(
				`${displayName} is required`,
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
			'Tag is required',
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
			'Attached To must be one of anything, account, bill, budget, category, piggyBank, tag, transaction, but got "recurrence"',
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
			{ json: { error: 'Bill is required' }, pairedItem: { item: 0 } },
			{ json: simplifiedContract, pairedItem: { item: 1 } },
		]);
	});
});
