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
	return { json: output.map((item) => item.json), requests, sent: sentOf(requests) };
}

const sentOf = (requests: SentRequest[]) =>
	requests.map(({ options }) => `${String(options.method)} ${String(options.url)}`);

/** The message of an operation that must fail before anything is sent. */
async function refusal(setup: FakeSetup): Promise<string> {
	const { context, requests } = fakeExecute(setup);
	const error = await failure(router.call(context));
	expect(requests).toEqual([]);
	return error.message;
}

const params = (operation: string, rest: IDataObject = {}): IDataObject => ({
	resource: 'transactionLink',
	operation,
	...rest,
});

const picked = (value: string, mode = 'list') => ({ __rl: true, mode, value });

/** A transaction whose splits have these journal IDs. */
const transaction = (id: string, ...journals: string[]) => ({
	data: {
		type: 'transactions',
		id,
		attributes: {
			group_title: null,
			transactions: journals.map((journal) => ({
				transaction_journal_id: journal,
				description: `split ${journal}`,
			})),
		},
	},
});

const link = (id: string, attributes: IDataObject = {}) => ({
	type: 'transaction_links',
	id,
	attributes: {
		created_at: '2026-12-11T10:00:00+00:00',
		inward_id: '11',
		outward_id: '21',
		link_type_id: '2',
		notes: 'kept',
		...attributes,
	},
	links: { self: `${API}/transaction_links/${id}` },
});

const page = (records: IDataObject[], current = 1, total = 1) => ({
	body: { data: records, meta: { pagination: { current_page: current, total_pages: total } } },
});

/**
 * Answers by address: transactions 1 (journals 11, 12) and 2 (journal 21),
 * the link 5, and whatever `extra` answers first.
 */
const server =
	(extra: (url: string, method: string) => FakeReply | undefined = () => undefined) =>
	({ options }: SentRequest): FakeReply => {
		const url = String(options.url);
		const method = String(options.method);
		const special = extra(url, method);
		if (special !== undefined) return special;
		if (url === `${API}/transactions/1`) return { body: transaction('1', '11', '12') };
		if (url === `${API}/transactions/2`) return { body: transaction('2', '21') };
		if (url.startsWith(`${API}/transaction-links/5`)) {
			const body = method === 'PUT' ? (options.body as IDataObject) : {};
			return { body: { data: link('5', body) } };
		}
		if (url.startsWith(`${API}/transaction-links`)) return { body: { data: link('5') } };
		// The link being updated is in the list of its own journals.
		if (url.startsWith(`${API}/transaction-journals/`)) return page([link('5')]);
		throw httpError(404, { message: 'Resource not found' });
	};

// The description, as the editor and the readers see it.

const properties = new Fireflyiii().description.properties;

function parameters(operation: string, collection?: string): INodeProperties[] {
	const own = properties.filter((property) => {
		const show = property.displayOptions?.show ?? {};
		return (
			(show.resource ?? []).includes('transactionLink') &&
			(show.operation ?? []).includes(operation)
		);
	});
	if (collection === undefined) return own;
	const found = own.find((property) => property.name === collection);
	return (found?.options ?? []) as INodeProperties[];
}

const namesOf = (list: INodeProperties[]) => list.map((property) => property.name);
const named = (operation: string, name: string) =>
	parameters(operation).find((property) => property.name === name);

describe('Transaction Link: what the form offers', () => {
	it('registers the five operations', () => {
		const operation = properties.find(
			(property) =>
				property.name === 'operation' &&
				(property.displayOptions?.show?.resource ?? []).includes('transactionLink'),
		);
		const options = (operation?.options ?? []) as INodePropertyOptions[];
		expect(options.map((option) => [option.name, option.value, option.action])).toEqual([
			['Create', 'create', 'Create transaction link'],
			['Delete', 'delete', 'Delete transaction link'],
			['Get', 'get', 'Get transaction link'],
			['Get Many', 'getAll', 'Get many transaction links'],
			['Update', 'update', 'Update transaction link'],
		]);
	});

	it('asks for a type and two transactions on create, each a required picker', () => {
		expect(namesOf(parameters('create'))).toEqual([
			'linkType',
			'inwardTransaction',
			'outwardTransaction',
			'additionalFields',
			'options',
		]);
		const searches: Array<[string, string]> = [
			['linkType', 'searchLinkTypes'],
			['inwardTransaction', 'searchTransactions'],
			['outwardTransaction', 'searchTransactions'],
		];
		for (const [name, method] of searches) {
			const picker = named('create', name);
			expect([picker?.type, picker?.required], name).toEqual(['resourceLocator', true]);
			expect(picker?.modes?.map((mode) => mode.name)).toEqual(['list', 'id']);
			expect(picker?.modes?.[0].typeOptions?.searchListMethod).toBe(method);
		}
		expect(namesOf(parameters('create', 'additionalFields'))).toEqual([
			'inwardSplitId',
			'notes',
			'outwardSplitId',
		]);
	});

	// Firefly III shows the outward phrase of a type on the inward transaction.
	it('says which side is which', () => {
		expect(named('create', 'inwardTransaction')?.description).toContain(
			'"refunds" or "pays for" the outward transaction',
		);
		expect(named('create', 'outwardTransaction')?.description).toContain(
			'"is refunded by" or "is paid for by" the inward transaction',
		);
		const splits = parameters('update', 'updateFields').filter((field) =>
			field.name.endsWith('SplitId'),
		);
		for (const split of splits) expect(split.description).toContain('stays on the split it is on');
		for (const split of parameters('create', 'additionalFields')) {
			expect(split.description ?? '').not.toContain('stays on the split');
		}
	});

	it('offers every field of a link in Update Fields, each picker optional', () => {
		expect(namesOf(parameters('update'))).toEqual(['transactionLinkId', 'updateFields', 'options']);
		const fields = parameters('update', 'updateFields');
		expect(fields.map((field) => field.displayName)).toEqual([
			'Inward Split ID',
			'Inward Transaction',
			'Link Type',
			'Notes',
			'Outward Split ID',
			'Outward Transaction',
		]);
		for (const field of fields.filter((entry) => entry.type === 'resourceLocator')) {
			expect(field.required, field.name).toBe(false);
		}
	});

	it('names a link by a plain ID: there is no list to pick it from', () => {
		for (const operation of ['get', 'update', 'delete']) {
			const id = named(operation, 'transactionLinkId');
			expect([id?.type, id?.required], operation).toEqual(['string', true]);
		}
	});

	it('names the selector of Get Many after the resource, and lets no expression choose it', () => {
		const selector = named('getAll', 'transactionLinkFilterBy');
		expect(selector?.noDataExpression).toBe(true);
		expect(selector?.default).toBe('all');
		expect(((selector?.options ?? []) as INodePropertyOptions[]).map((o) => o.value)).toEqual([
			'all',
			'transaction',
		]);
		expect(named('getAll', 'transactionId')?.displayOptions?.show).toMatchObject({
			transactionLinkFilterBy: ['transaction'],
		});
	});

	it('says that inward_id and outward_id are split IDs', () => {
		for (const operation of ['get', 'getAll']) {
			expect(named(operation, 'fields')?.description, operation).toContain(
				"'inward_id' and 'outward_id' are split IDs",
			);
		}
	});

	it('offers Output on the operations that read, and a trace ID everywhere', () => {
		for (const operation of ['get', 'getAll']) {
			expect(namesOf(parameters(operation))).toContain('output');
		}
		for (const operation of ['create', 'update', 'delete']) {
			expect(namesOf(parameters(operation))).not.toContain('output');
		}
		for (const operation of ['create', 'delete', 'get', 'getAll', 'update']) {
			expect(namesOf(parameters(operation, 'options')), operation).toContain('traceId');
		}
	});
});

describe('Transaction Link: Create', () => {
	const create = (rest: IDataObject = {}) =>
		params('create', {
			linkType: picked('2'),
			inwardTransaction: picked('1'),
			outwardTransaction: picked('2', 'id'),
			...rest,
		});

	it('reads each transaction, then links the split of each that was created first', async () => {
		const { json, requests, sent } = await run({ parameters: create(), reply: server() });
		expect(sent).toEqual([
			`GET ${API}/transactions/1`,
			`GET ${API}/transactions/2`,
			`POST ${API}/transaction-links`,
		]);
		// Journal IDs, never the IDs of the transactions.
		expect(requests[2].options.body).toEqual({
			link_type_id: '2',
			inward_id: '11',
			outward_id: '21',
		});
		expect(json).toEqual([
			{
				id: '5',
				created_at: '2026-12-11T10:00:00+00:00',
				inward_id: '11',
				outward_id: '21',
				link_type_id: '2',
				notes: 'kept',
			},
		]);
	});

	it('links the split named by its ID, and sends the notes', async () => {
		const { requests } = await run({
			parameters: create({
				inwardTransaction: picked('2'),
				outwardTransaction: picked('1'),
				additionalFields: { outwardSplitId: '12', notes: 'Refund of the second item' },
			}),
			reply: server(),
		});
		expect(requests[2].options.body).toEqual({
			link_type_id: '2',
			inward_id: '21',
			outward_id: '12',
			notes: 'Refund of the second item',
		});
	});

	it('sends no notes when they were added and left empty', async () => {
		const { requests } = await run({
			parameters: create({ additionalFields: { notes: '' } }),
			reply: server(),
		});
		expect(requests[2].options.body).not.toHaveProperty('notes');
	});

	it('refuses a split that is not one of the transaction, before the link is sent', async () => {
		const { context, requests } = fakeExecute({
			parameters: create({ additionalFields: { inwardSplitId: '1' } }),
			reply: server(),
		});
		const error = await failure(router.call(context));
		expect(error.message).toBe("'Inward Split ID' 1 is not a split of the transaction 1");
		expect(sentOf(requests)).toEqual([`GET ${API}/transactions/1`]);
	});

	it.each([
		[{ linkType: picked('') }, "'Link Type' is required"],
		[{ inwardTransaction: picked('') }, "'Inward Transaction' is required"],
		[{ outwardTransaction: picked('') }, "'Outward Transaction' is required"],
		[
			{ linkType: picked('Refund', 'id') },
			'The ID in \'Link Type\' must be a whole number, but got "Refund"',
		],
		[
			{ additionalFields: { outwardSplitId: 'first' } },
			'\'Outward Split ID\' must be a whole number, but got "first"',
		],
	])('refuses %j before anything is sent', async (given, message) => {
		expect(await refusal({ parameters: create(given) })).toBe(message);
	});

	it('passes on what Firefly III answers to a second link between the same splits', async () => {
		const { context } = fakeExecute({
			parameters: create(),
			reply: server((url, method) => {
				if (method !== 'POST') return undefined;
				throw httpError(422, {
					message: 'Already have a link between inward and outward.',
					errors: { outward_id: ['Already have a link between inward and outward.'] },
				});
			}),
		});
		const error = await failure(router.call(context));
		expect(`${error.message} ${String(error.description)}`).toContain(
			'Already have a link between inward and outward.',
		);
	});
});

describe('Transaction Link: Get and Delete', () => {
	it('gets one link by its ID', async () => {
		const { json, sent } = await run({
			parameters: params('get', {
				transactionLinkId: '5',
				output: 'selectedFields',
				fields: 'notes',
			}),
			reply: server(),
		});
		expect(sent).toEqual([`GET ${API}/transaction-links/5`]);
		expect(json).toEqual([{ id: '5', notes: 'kept' }]);
	});

	it('deletes one link by its ID', async () => {
		const { json, sent } = await run({
			parameters: params('delete', { transactionLinkId: 5 }),
			reply: () => ({ statusCode: 204, body: '' }),
		});
		expect(sent).toEqual([`DELETE ${API}/transaction-links/5`]);
		expect(json).toEqual([{ deleted: true }]);
	});

	it.each([
		['', "'Transaction Link ID' is required"],
		['five', '\'Transaction Link ID\' must be a whole number, but got "five"'],
	])('refuses the ID %j before anything is sent', async (id, message) => {
		for (const operation of ['get', 'delete', 'update']) {
			expect(
				await refusal({
					parameters: params(operation, {
						transactionLinkId: id,
						updateFields: { notes: 'x' },
					}),
				}),
			).toBe(message);
		}
	});
});

describe('Transaction Link: Get Many', () => {
	it('lists every link, page by page, up to the limit', async () => {
		const { json, sent } = await run({
			parameters: params('getAll', { limit: 2 }),
			reply: () => page([link('1'), link('2')], 1, 3),
		});
		expect(sent).toEqual([`GET ${API}/transaction-links?limit=2&page=1`]);
		expect(json.map((record) => record.id)).toEqual(['1', '2']);
	});

	it('lists every link when no filter was chosen', async () => {
		const { sent } = await run({
			parameters: params('getAll', { returnAll: true }),
			reply: (_request, index) => page([link(String(index + 1))], index + 1, 2),
		});
		expect(sent).toEqual([
			`GET ${API}/transaction-links?limit=100&page=1`,
			`GET ${API}/transaction-links?limit=100&page=2`,
		]);
	});

	const ofTransaction = (rest: IDataObject = {}) =>
		params('getAll', {
			transactionLinkFilterBy: 'transaction',
			transactionId: picked('1'),
			returnAll: true,
			...rest,
		});

	it('asks for the links of each journal of the transaction, and returns each link once', async () => {
		const { json, sent } = await run({
			parameters: ofTransaction(),
			reply: server((url) => {
				// Link 7 joins the two splits, so both journals list it.
				if (url.includes('/transaction-journals/11/')) return page([link('7'), link('8')]);
				if (url.includes('/transaction-journals/12/')) return page([link('7'), link('9')]);
				return undefined;
			}),
		});
		expect(sent).toEqual([
			`GET ${API}/transactions/1`,
			`GET ${API}/transaction-journals/11/links?limit=100&page=1`,
			`GET ${API}/transaction-journals/12/links?limit=100&page=1`,
		]);
		expect(json.map((record) => record.id)).toEqual(['7', '8', '9']);
	});

	it('stops at the limit, and fills it with the links of the next journal', async () => {
		const { json, sent } = await run({
			parameters: ofTransaction({ returnAll: false, limit: 2 }),
			reply: server((url) => {
				if (url.includes('/transaction-journals/11/')) return page([link('7')]);
				if (url.includes('/transaction-journals/12/')) return page([link('7'), link('9')], 1, 2);
				return undefined;
			}),
		});
		expect(sent).toEqual([
			`GET ${API}/transactions/1`,
			`GET ${API}/transaction-journals/11/links?limit=2&page=1`,
			`GET ${API}/transaction-journals/12/links?limit=2&page=1`,
		]);
		expect(json.map((record) => record.id)).toEqual(['7', '9']);
	});

	it('refuses a transaction that is not given', async () => {
		expect(await refusal({ parameters: ofTransaction({ transactionId: picked('') }) })).toBe(
			"'Transaction' is required",
		);
	});
});

describe('Transaction Link: Update', () => {
	const update = (updateFields: IDataObject) =>
		params('update', { transactionLinkId: '5', updateFields });

	it('reads the link and sends it back whole with the new notes', async () => {
		const { requests, sent, json } = await run({
			parameters: update({ notes: 'new' }),
			reply: server(),
		});
		expect(sent).toEqual([`GET ${API}/transaction-links/5`, `PUT ${API}/transaction-links/5`]);
		expect(requests[1].options.body).toEqual({
			link_type_id: '2',
			inward_id: '11',
			outward_id: '21',
			notes: 'new',
		});
		expect(json[0]).toMatchObject({ id: '5', notes: 'new' });
	});

	it('clears notes that were added and left empty', async () => {
		const { requests } = await run({ parameters: update({ notes: '' }), reply: server() });
		expect(requests[1].options.body).toEqual({
			link_type_id: '2',
			inward_id: '11',
			outward_id: '21',
			notes: null,
		});
	});

	it('keeps the stored notes, and sends null when the link has none', async () => {
		const { requests } = await run({
			parameters: update({ linkType: picked('4') }),
			reply: server((url, method) =>
				method === 'GET' && url.endsWith('/transaction-links/5')
					? { body: { data: link('5', { notes: null }) } }
					: undefined,
			),
		});
		expect(requests[1].options.body).toEqual({
			link_type_id: '4',
			inward_id: '11',
			outward_id: '21',
			notes: null,
		});
	});

	it('reads a transaction that changes, after the link, and takes the split asked for', async () => {
		const { requests, sent } = await run({
			parameters: update({ inwardTransaction: picked('1'), inwardSplitId: '12' }),
			reply: server(),
		});
		expect(sent).toEqual([
			`GET ${API}/transaction-links/5`,
			`GET ${API}/transactions/1`,
			`GET ${API}/transaction-journals/12/links?limit=100&page=1`,
			`PUT ${API}/transaction-links/5`,
		]);
		expect(requests[3].options.body).toEqual({
			link_type_id: '2',
			inward_id: '12',
			outward_id: '21',
			notes: 'kept',
		});
	});

	// The link 5 is on the split 11 of the transaction 1, and on the split 21.
	it('leaves a side on its split when its transaction is given again without a split', async () => {
		const stored = link('5', { inward_id: '12' });
		const { requests } = await run({
			parameters: update({ inwardTransaction: picked('1'), outwardTransaction: picked('2') }),
			reply: server((url, method) => {
				if (method === 'GET' && url.endsWith('/transaction-links/5'))
					return { body: { data: stored } };
				if (url.includes('/transaction-journals/')) return page([stored]);
				return undefined;
			}),
		});
		// Not the split 11, which was created first.
		expect(requests[4].options.body).toEqual({
			link_type_id: '2',
			inward_id: '12',
			outward_id: '21',
			notes: 'kept',
		});
	});

	it('takes the split that was created first when a side moves to another transaction', async () => {
		const { requests } = await run({
			parameters: update({ outwardTransaction: picked('1') }),
			reply: server((url, method) =>
				method === 'GET' && url.endsWith('/transaction-links/5')
					? { body: { data: link('5', { inward_id: '21', outward_id: '30' }) } }
					: undefined,
			),
		});
		expect(requests[3].options.body).toMatchObject({ inward_id: '21', outward_id: '11' });
	});

	it('changes both sides', async () => {
		const { requests, sent } = await run({
			parameters: update({ inwardTransaction: picked('2'), outwardTransaction: picked('1') }),
			reply: server(),
		});
		expect(sent).toEqual([
			`GET ${API}/transaction-links/5`,
			`GET ${API}/transactions/2`,
			`GET ${API}/transactions/1`,
			`GET ${API}/transaction-journals/21/links?limit=100&page=1`,
			`PUT ${API}/transaction-links/5`,
		]);
		// The link 5 is listed the other way round, but it is the one being turned.
		expect(requests[4].options.body).toMatchObject({ inward_id: '21', outward_id: '11' });
	});

	it.each([
		['the other way round', { inward_id: '12', outward_id: '11' }],
		['the same way', { inward_id: '11', outward_id: '12' }],
	])('refuses a side that would join the two splits of another link %s', async (_way, joins) => {
		// Firefly III stores that on update when one side changes, though it refuses it on create.
		const { context, requests } = fakeExecute({
			parameters: update({ outwardTransaction: picked('1'), outwardSplitId: '12' }),
			reply: server((url) =>
				url.includes('/transaction-journals/11/') ? page([link('5'), link('8', joins)]) : undefined,
			),
		});
		const error = await failure(router.call(context));
		expect(error.message).toBe('The transaction link 8 joins these two splits already');
		expect(sentOf(requests)).toEqual([
			`GET ${API}/transaction-links/5`,
			`GET ${API}/transactions/1`,
			`GET ${API}/transaction-journals/11/links?limit=100&page=1`,
		]);
	});

	// Firefly III takes `05` for the link 5, and lists that link as `5`.
	it('knows the link by the ID Firefly III gives it, not by the ID as it was typed', async () => {
		const { sent, requests } = await run({
			parameters: params('update', {
				transactionLinkId: '05',
				updateFields: { inwardTransaction: picked('2'), outwardTransaction: picked('1') },
			}),
			reply: server((url, method) =>
				method === 'GET' && url.endsWith('/transaction-links/05')
					? { body: { data: link('5') } }
					: undefined,
			),
		});
		// The link 5 joins the two splits already, and is the one being turned round.
		expect(sent[sent.length - 1]).toBe(`PUT ${API}/transaction-links/05`);
		expect(requests[requests.length - 1].options.body).toMatchObject({
			inward_id: '21',
			outward_id: '11',
		});
	});

	it('does not look for other links when only the type or the notes change', async () => {
		const { sent } = await run({
			parameters: update({ linkType: picked('3'), notes: 'x' }),
			reply: server(),
		});
		expect(sent).toEqual([`GET ${API}/transaction-links/5`, `PUT ${API}/transaction-links/5`]);
	});

	it.each([
		[{}, "Add at least one field to 'Update Fields'"],
		[{ linkType: picked('') }, "'Link Type' cannot be empty"],
		[{ inwardTransaction: picked('') }, "'Inward Transaction' cannot be empty"],
		[{ outwardSplitId: '12' }, "'Outward Split ID' needs 'Outward Transaction' as well"],
		[
			{ outwardTransaction: picked(''), outwardSplitId: '12' },
			"'Outward Split ID' needs 'Outward Transaction' as well",
		],
	])('refuses %j before anything is sent', async (given, message) => {
		expect(await refusal({ parameters: update(given) })).toBe(message);
	});

	it('sends nothing when the stored link lacks a field', async () => {
		const { context, requests } = fakeExecute({
			parameters: update({ notes: 'x' }),
			reply: () => ({ body: { data: link('5', { link_type_id: '0' }) } }),
		});
		const error = await failure(router.call(context));
		expect(error.message).toBe(
			"Firefly III returned the transaction link 5 without 'link_type_id'",
		);
		expect(requests).toHaveLength(1);
	});
});
