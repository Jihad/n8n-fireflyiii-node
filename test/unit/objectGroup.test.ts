import type { IDataObject, INodeProperties, INodePropertyOptions } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';

import { router } from '../../nodes/FireFlyIII/actions/router';
import { Fireflyiii } from '../../nodes/FireFlyIII/Fireflyiii.node';
import { failure } from '../support/expect-error';
import { fakeExecute, httpError } from '../support/fake-context';
import type { FakeSetup } from '../support/fake-context';

const API = 'https://firefly.test/api/v1';

async function run(setup: FakeSetup) {
	const { context, requests } = fakeExecute(setup);
	const [output] = await router.call(context);
	return { json: output.map((item) => item.json), requests, options: requests[0]?.options };
}

/** The message of an operation that must fail before anything is sent. */
async function refusal(setup: FakeSetup): Promise<string> {
	const { context, requests } = fakeExecute(setup);
	const error = await failure(router.call(context));
	expect(requests).toHaveLength(0);
	return error.message;
}

const params = (operation: string, rest: IDataObject = {}): IDataObject => ({
	resource: 'objectGroup',
	operation,
	...rest,
});

const picked = (value: string, mode = 'list') => ({ __rl: true, mode, value });

const housing = {
	type: 'object_groups',
	id: '4',
	attributes: { title: 'Housing', order: 2, updated_at: null },
};
const simplifiedHousing = { id: '4', title: 'Housing', order: 2 };

const onePage = (...records: IDataObject[]) => ({
	body: { data: records, meta: { pagination: { current_page: 1, total_pages: 1 } } },
});

const properties = new Fireflyiii().description.properties;

/** The parameters of an Object Group operation: its own, or those of one of its collections. */
function parameters(operation: string, collection?: string): INodeProperties[] {
	const own = properties.filter((property) => {
		const show = property.displayOptions?.show ?? {};
		return (
			(show.resource ?? []).includes('objectGroup') && (show.operation ?? []).includes(operation)
		);
	});
	if (collection === undefined) return own;
	const found = own.find((property) => property.name === collection);
	expect(found?.type, `${operation}: ${collection}`).toBe('collection');
	return (found?.options ?? []) as INodeProperties[];
}

const namesOf = (list: INodeProperties[]) => list.map((property) => property.name);

describe('Object Group: what the form offers', () => {
	const operation = properties.find(
		(property) =>
			property.name === 'operation' &&
			(property.displayOptions?.show?.resource ?? []).includes('objectGroup'),
	);
	const options = (operation?.options ?? []) as INodePropertyOptions[];

	// Firefly III has no way to create a group on its own.
	it('registers four operations, and no Create', () => {
		expect(options.map((option) => [option.name, option.value, option.action])).toEqual([
			['Delete', 'delete', 'Delete object group'],
			['Get', 'get', 'Get object group'],
			['Get Many', 'getAll', 'Get many object groups'],
			['Update', 'update', 'Update object group'],
		]);
	});

	it('says how a group comes into being, and when an empty one goes away', () => {
		const resource = properties.find((property) => property.name === 'resource');
		const group = ((resource?.options ?? []) as INodePropertyOptions[]).find(
			(option) => option.value === 'objectGroup',
		);
		expect(group?.description).toContain('creates one when a bill or a piggy bank names');

		const describing = (value: string) =>
			options.find((option) => option.value === value)?.description ?? '';
		expect(describing('getAll')).toContain('An empty group is listed too');
		expect(describing('delete')).toContain('empty or not');
		expect(describing('delete')).toContain('are kept');
	});

	it('lets an update change the title and the order, and nothing else', () => {
		expect(namesOf(parameters('update', 'updateFields'))).toEqual(['order', 'title']);
	});

	// The list endpoint takes a page and a page size only.
	it('offers no filters on Get Many', () => {
		expect(namesOf(parameters('getAll'))).toEqual([
			'returnAll',
			'limit',
			'output',
			'fields',
			'options',
		]);
	});

	it('offers Output on the operations that read, and not on those that write', () => {
		for (const name of ['get', 'getAll']) {
			expect(namesOf(parameters(name)), name).toContain('output');
		}
		for (const name of ['update', 'delete']) {
			expect(namesOf(parameters(name)), name).not.toContain('output');
		}
	});
});

describe('Object Group: Get and Get Many', () => {
	it('gets one object group, simplified by default', async () => {
		const { json, options } = await run({
			parameters: params('get', { objectGroupId: picked('4') }),
			reply: () => ({ body: { data: housing } }),
		});
		expect(options).toMatchObject({ method: 'GET', url: `${API}/object-groups/4` });
		expect(json).toEqual([simplifiedHousing]);
	});

	it('returns the record as it came, or the fields that were named', async () => {
		const get = { objectGroupId: picked('4', 'id') };
		const raw = await run({
			parameters: params('get', { ...get, output: 'raw' }),
			reply: () => ({ body: { data: housing } }),
		});
		expect(raw.json).toEqual([housing]);

		const selected = await run({
			parameters: params('get', { ...get, output: 'selectedFields', fields: 'title' }),
			reply: () => ({ body: { data: housing } }),
		});
		expect(selected.json).toEqual([{ id: '4', title: 'Housing' }]);
	});

	it('lists object groups, 50 by default, or every page', async () => {
		const { json, options } = await run({
			parameters: params('getAll'),
			reply: () => onePage(housing),
		});
		expect(options.url).toBe(`${API}/object-groups?limit=50&page=1`);
		expect(json).toEqual([simplifiedHousing]);

		const all = await run({
			parameters: params('getAll', { returnAll: true }),
			reply: () => onePage(housing),
		});
		expect(all.options.url).toBe(`${API}/object-groups?limit=100&page=1`);

		const few = await run({
			parameters: params('getAll', { limit: 3 }),
			reply: () => onePage(housing),
		});
		expect(few.options.url).toBe(`${API}/object-groups?limit=3&page=1`);
	});
});

describe('Object Group: Update', () => {
	const update = (updateFields: IDataObject) =>
		params('update', { objectGroupId: picked('4'), updateFields });

	it('sends only the fields that were added', async () => {
		const { json, options } = await run({
			parameters: update({ title: 'Home' }),
			reply: () => ({ body: { data: housing } }),
		});
		expect(options).toMatchObject({ method: 'PUT', url: `${API}/object-groups/4` });
		expect(options.body).toEqual({ title: 'Home' });
		expect(json).toEqual([simplifiedHousing]);

		const order = await run({ parameters: update({ order: '3' }) });
		expect(order.options.body).toEqual({ order: 3 });
	});

	it('sends the title and the order together', async () => {
		const { options } = await run({ parameters: update({ title: 'Home', order: 1 }) });
		expect(options.body).toEqual({ title: 'Home', order: 1 });
	});

	// The server answers 422 to an empty title, and would take {} and change nothing.
	it.each([
		[{ title: ' ' }, "'Title' cannot be empty"],
		[{}, "Add at least one field to 'Update Fields'"],
		[{ order: 1.5 }, '\'Order\' must be a whole number, but got "1.5"'],
		[{ order: 'first' }, '\'Order\' must be a whole number, but got "first"'],
	])('refuses %j before anything is sent', async (updateFields, message) => {
		expect(await refusal({ parameters: update(updateFields) })).toBe(message);
	});
});

describe('Object Group: Delete', () => {
	const bill = (id: string) => ({ type: 'bills', id, attributes: { name: `Bill ${id}` } });

	// Firefly III 6.4.0 leaves the bills in a group it deletes, and then answers
	// HTTP 500 to them and to the list of bills.
	it('takes the bills out of the group, then deletes it', async () => {
		const { json, requests } = await run({
			parameters: params('delete', { objectGroupId: picked('4') }),
			reply: ({ options }) => {
				if (options.method === 'GET') return onePage(bill('7'), bill('9'));
				if (options.method === 'DELETE') return { statusCode: 204, headers: {}, body: '' };
				return { body: { data: bill('7') } };
			},
		});
		expect(
			requests.map(({ options }) => [options.method, options.url.replace(API, ''), options.body]),
		).toEqual([
			['GET', '/object-groups/4/bills?limit=100&page=1', undefined],
			['PUT', '/bills/7', { object_group_id: null }],
			['PUT', '/bills/9', { object_group_id: null }],
			['DELETE', '/object-groups/4', undefined],
		]);
		expect(json).toEqual([{ deleted: true }]);
	});

	it('deletes a group without bills in two requests', async () => {
		const { json, requests } = await run({
			parameters: params('delete', { objectGroupId: picked('4') }),
			reply: ({ options }) =>
				options.method === 'GET' ? onePage() : { statusCode: 204, headers: {}, body: '' },
		});
		expect(requests.map(({ options }) => options.method)).toEqual(['GET', 'DELETE']);
		expect(json).toEqual([{ deleted: true }]);
	});

	// The group stays, and the server's answer does not say what was done before.
	it('says how many bills were taken out when it fails halfway', async () => {
		const { context, requests } = fakeExecute({
			parameters: params('delete', { objectGroupId: picked('4') }),
			reply: ({ options }) => {
				if (options.method === 'GET') return onePage(bill('7'), bill('9'));
				if (options.url.endsWith('/bills/9')) {
					throw httpError(422, { message: 'This bill is locked.' });
				}
				return { body: { data: bill('7') } };
			},
		});
		const error = await failure(router.call(context));
		expect(requests.map(({ options }) => options.method)).toEqual(['GET', 'PUT', 'PUT']);
		expect(error.description).toContain(
			'The object group was not deleted, but 1 of its 2 bills was already taken out of it.',
		);
	});

	// Deleted anyway, the group would keep that bill, which breaks the bills of 6.4.0.
	it('changes nothing when a bill of the group comes without an ID', async () => {
		const { context, requests } = fakeExecute({
			parameters: params('delete', { objectGroupId: picked('4') }),
			reply: () => onePage(bill('7'), { type: 'bills', attributes: { name: 'No ID' } }),
		});
		const error = await failure(router.call(context));
		expect(error.message).toBe('Firefly III returned a bill of the object group without an ID');
		expect(requests.map(({ options }) => options.method)).toEqual(['GET']);
	});

	it('keeps the group when a bill cannot be taken out of it', async () => {
		const { context, requests } = fakeExecute({
			parameters: params('delete', { objectGroupId: picked('4') }),
			reply: ({ options }) => {
				if (options.method === 'PUT') throw new Error('The connection was lost');
				return onePage(bill('7'));
			},
		});
		await failure(router.call(context));
		expect(requests.map(({ options }) => options.method)).toEqual(['GET', 'PUT']);
	});
});

describe('Object Group: every operation', () => {
	const group = { objectGroupId: picked('4') };
	const minimal: Array<[string, IDataObject]> = [
		['delete', group],
		['get', group],
		['getAll', {}],
		['update', { ...group, updateFields: { title: 'Renamed' } }],
	];

	it.each(minimal)('%s sends the trace ID when one is given', async (operation, given) => {
		const traceId = '123e4567-e89b-12d3-a456-426614174000';
		const reply = () => onePage();
		const traced = await run({
			parameters: params(operation, { ...given, options: { traceId } }),
			reply,
		});
		expect(traced.requests.length).toBeGreaterThan(0);
		for (const { options } of traced.requests) {
			expect(options.headers).toMatchObject({ 'X-Trace-Id': traceId });
		}

		const plain = await run({ parameters: params(operation, given), reply });
		expect(plain.options.headers).not.toHaveProperty('X-Trace-Id');
	});

	const withGroup = minimal.filter(([, given]) => 'objectGroupId' in given);

	it.each(withGroup)(
		'%s refuses an ID that is a path, and an empty one',
		async (operation, given) => {
			const path = await refusal({
				parameters: params(operation, { ...given, objectGroupId: picked('../bills/1', 'id') }),
			});
			expect(path).toBe('The ID in \'Object Group\' must be a whole number, but got "../bills/1"');

			const empty = await refusal({
				parameters: params(operation, { ...given, objectGroupId: picked('') }),
			});
			expect(empty).toBe("'Object Group' is required");
		},
	);
});
