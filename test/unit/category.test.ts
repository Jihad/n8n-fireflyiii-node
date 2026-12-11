import type { IDataObject, INodeProperties, INodePropertyOptions } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';

import { router } from '../../nodes/FireFlyIII/actions/router';
import { Fireflyiii } from '../../nodes/FireFlyIII/Fireflyiii.node';
import { failure } from '../support/expect-error';
import { fakeExecute } from '../support/fake-context';
import type { FakeSetup } from '../support/fake-context';
import { DateTime } from '../support/luxon.mjs';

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
	resource: 'category',
	operation,
	...rest,
});

const picked = (value: string, mode = 'list') => ({ __rl: true, mode, value });

const record = (id: string, attributes: IDataObject) => ({
	type: 'categories',
	id,
	attributes,
	links: { self: `${API}/categories/${id}` },
});

const groceries = record('3', {
	name: 'Groceries',
	notes: 'Food and drinks',
	spent: null,
	earned: null,
});
const travel = record('4', { name: 'Travel', notes: null });

const onePage = (...records: IDataObject[]) => ({
	body: { data: records, meta: { pagination: { current_page: 1, total_pages: 1 } } },
});

const OPERATIONS = ['create', 'delete', 'get', 'getAll', 'update'];

// The description, as the editor and the readers see it.

const properties = new Fireflyiii().description.properties;

/** The parameters of a Category operation: its own, or those of one of its collections. */
function parameters(operation: string, collection?: string): INodeProperties[] {
	const own = properties.filter((property) => {
		const show = property.displayOptions?.show ?? {};
		return (show.resource ?? []).includes('category') && (show.operation ?? []).includes(operation);
	});
	if (collection === undefined) return own;
	const found = own.find((property) => property.name === collection);
	expect(found?.type, `${operation}: ${collection}`).toBe('collection');
	return (found?.options ?? []) as INodeProperties[];
}

const namesOf = (list: INodeProperties[]) => list.map((property) => property.name);
const sorted = (list: string[]) => [...list].sort((a, b) => a.localeCompare(b));

describe('Category: what the form offers', () => {
	it('registers the five operations', () => {
		const operation = properties.find(
			(property) =>
				property.name === 'operation' &&
				(property.displayOptions?.show?.resource ?? []).includes('category'),
		);
		const options = (operation?.options ?? []) as INodePropertyOptions[];
		expect(options.map((option) => [option.name, option.value, option.action])).toEqual([
			['Create', 'create', 'Create category'],
			['Delete', 'delete', 'Delete category'],
			['Get', 'get', 'Get category'],
			['Get Many', 'getAll', 'Get many categories'],
			['Update', 'update', 'Update category'],
		]);
	});

	it('asks for the name on create, and the rest in Additional Fields', () => {
		const name = parameters('create').find((property) => property.name === 'name');
		expect(name).toMatchObject({ type: 'string', required: true });
		expect(namesOf(parameters('create', 'additionalFields'))).toEqual(['notes']);
		expect(namesOf(parameters('update', 'updateFields'))).toEqual(['name', 'notes']);
	});

	it('offers a date range among the options of Get and Get Many', () => {
		for (const operation of ['get', 'getAll']) {
			expect(namesOf(parameters(operation, 'options')), operation).toEqual([
				'endDate',
				'startDate',
				'traceId',
			]);
		}
	});

	it('offers Output on the operations that read, and not on those that write', () => {
		for (const operation of ['get', 'getAll']) {
			expect(namesOf(parameters(operation)), operation).toContain('output');
		}
		for (const operation of ['create', 'update', 'delete']) {
			expect(namesOf(parameters(operation)), operation).not.toContain('output');
		}
	});

	it('lists the members of every collection in alphabetical order', () => {
		for (const operation of OPERATIONS) {
			for (const property of parameters(operation)) {
				if (property.type !== 'collection') continue;
				const names = ((property.options ?? []) as INodeProperties[]).map(
					(member) => member.displayName,
				);
				expect(names, `${operation}: ${property.name}`).toEqual(sorted(names));
			}
		}
	});

	it('offers a trace ID among the options of every operation', () => {
		for (const operation of OPERATIONS) {
			expect(namesOf(parameters(operation, 'options')), operation).toContain('traceId');
		}
	});
});

describe('Category: Create', () => {
	it('creates a category from a name and returns it simplified', async () => {
		const { json, options } = await run({
			parameters: params('create', { name: 'Groceries' }),
			reply: () => ({ body: { data: groceries } }),
		});
		expect(options).toMatchObject({ method: 'POST', url: `${API}/categories` });
		expect(options.headers).toMatchObject({ 'Content-Type': 'application/json' });
		expect(options.body).toEqual({ name: 'Groceries' });
		expect(json).toEqual([{ id: '3', name: 'Groceries', notes: 'Food and drinks' }]);
	});

	it('sends the notes, and leaves them out when they were added and left empty', async () => {
		const withNotes = await run({
			parameters: params('create', {
				name: 'Groceries',
				additionalFields: { notes: 'Food and drinks' },
			}),
		});
		expect(withNotes.options.body).toEqual({ name: 'Groceries', notes: 'Food and drinks' });

		const empty = await run({
			parameters: params('create', { name: 'Groceries', additionalFields: { notes: '' } }),
		});
		expect(empty.options.body).toEqual({ name: 'Groceries' });
	});

	it.each([[''], ['  '], [null]])('refuses the name %j', async (name) => {
		expect(await refusal({ parameters: params('create', { name }) })).toBe("'Name' is required");
	});
});

describe('Category: Get', () => {
	it('gets one category, simplified by default', async () => {
		const { json, options } = await run({
			parameters: params('get', { categoryId: picked('3') }),
			reply: () => ({ body: { data: groceries } }),
		});
		expect(options).toMatchObject({ method: 'GET', url: `${API}/categories/3` });
		expect(options.body).toBeUndefined();
		expect(json).toEqual([{ id: '3', name: 'Groceries', notes: 'Food and drinks' }]);
	});

	it('can return the raw record or selected fields', async () => {
		const raw = await run({
			parameters: params('get', { categoryId: picked('3'), output: 'raw' }),
			reply: () => ({ body: { data: groceries } }),
		});
		expect(raw.json).toEqual([groceries]);

		const selected = await run({
			parameters: params('get', {
				categoryId: picked('3'),
				output: 'selectedFields',
				fields: 'name, spent',
			}),
			reply: () => ({ body: { data: groceries } }),
		});
		expect(selected.json).toEqual([{ id: '3', name: 'Groceries', spent: null }]);
	});

	it.each([
		['date-time strings', '2026-03-01T02:00:00.000Z', '2026-04-01T02:00:00.000Z'],
		[
			'Luxon DateTimes',
			DateTime.fromISO('2026-03-01T02:00:00.000Z'),
			DateTime.fromISO('2026-04-01T02:00:00.000Z'),
		],
	])('sends the range as start and end from %s', async (_label, startDate, endDate) => {
		// 02:00 UTC on the 1st is still the last day of the month before in New York.
		const { options } = await run({
			timezone: 'America/New_York',
			parameters: params('get', { categoryId: picked('3'), options: { startDate, endDate } }),
		});
		expect(options.url).toBe(`${API}/categories/3?start=2026-02-28&end=2026-03-31`);
	});

	// Firefly III ignores one end alone, and reports no sums (6.4.0 and 6.7.17).
	it('fills in the end of the range that is missing', async () => {
		const from = await run({
			parameters: params('get', { categoryId: picked('3'), options: { startDate: '2026-03-01' } }),
		});
		expect(from.options.url).toBe(`${API}/categories/3?start=2026-03-01&end=2038-01-16`);

		const until = await run({
			parameters: params('get', { categoryId: picked('3'), options: { endDate: '2026-03-31' } }),
		});
		expect(until.options.url).toBe(`${API}/categories/3?start=1970-01-03&end=2026-03-31`);
	});

	it.each([
		[{ startDate: 'last month' }, '\'Start Date\' must be a date, but got "last month"'],
		[{ endDate: 5 }, '\'End Date\' must be a date, but got "5"'],
	])('refuses %j, which Firefly III would ignore', async (given, message) => {
		const parameters = params('get', { categoryId: picked('3'), options: given });
		expect(await refusal({ parameters })).toBe(message);
	});

	// Firefly III swaps the two ends without a word (6.4.0 and 6.7.17).
	it.each([['get'], ['getAll']])(
		'%s refuses a range that ends before it starts',
		async (operation) => {
			const message = await refusal({
				parameters: params(operation, {
					categoryId: picked('3'),
					options: { startDate: '2026-03-01', endDate: '2026-01-01' },
				}),
			});
			expect(message).toBe("'Start Date' must not be after 'End Date'");
		},
	);

	it('accepts a bare ID, as an expression or an AI agent gives it', async () => {
		const { options } = await run({ parameters: params('get', { categoryId: 3 }) });
		expect(options.url).toBe(`${API}/categories/3`);
	});
});

describe('Category: Get Many', () => {
	it('asks for one page of 50 by default and returns one item per category', async () => {
		const { json, requests } = await run({
			parameters: params('getAll'),
			reply: () => onePage(groceries, travel),
		});
		expect(requests).toHaveLength(1);
		expect(requests[0].options).toMatchObject({
			method: 'GET',
			url: `${API}/categories?limit=50&page=1`,
		});
		expect(json).toEqual([
			{ id: '3', name: 'Groceries', notes: 'Food and drinks' },
			{ id: '4', name: 'Travel' },
		]);
	});

	it('sends the range, which the list takes too', async () => {
		const { options } = await run({
			parameters: params('getAll', {
				options: { startDate: '2026-03-01', endDate: '2026-03-31' },
			}),
			reply: () => onePage(),
		});
		expect(options.url).toBe(`${API}/categories?start=2026-03-01&end=2026-03-31&limit=50&page=1`);
	});

	it('stops at the limit, and reads every page when Return All is on', async () => {
		const limited = await run({
			parameters: params('getAll', { limit: 1 }),
			reply: () => onePage(groceries, travel),
		});
		expect(limited.options.url).toBe(`${API}/categories?limit=1&page=1`);
		expect(limited.json).toHaveLength(1);

		const all = await run({
			parameters: params('getAll', { returnAll: true, output: 'selectedFields', fields: 'name' }),
			reply: (_request, index) => ({
				body: {
					data: [index === 0 ? groceries : travel],
					meta: { pagination: { current_page: index + 1, total_pages: 2 } },
				},
			}),
		});
		expect(all.requests.map((request) => request.options.url)).toEqual([
			`${API}/categories?limit=100&page=1`,
			`${API}/categories?limit=100&page=2`,
		]);
		expect(all.json).toEqual([
			{ id: '3', name: 'Groceries' },
			{ id: '4', name: 'Travel' },
		]);
	});
});

describe('Category: Update', () => {
	it('sends only the fields that were added and returns the category simplified', async () => {
		const { json, options } = await run({
			parameters: params('update', {
				categoryId: picked('3'),
				updateFields: { notes: 'Only food' },
			}),
			reply: () => ({ body: { data: groceries } }),
		});
		expect(options).toMatchObject({ method: 'PUT', url: `${API}/categories/3` });
		expect(options.headers).toMatchObject({ 'Content-Type': 'application/json' });
		// No name, although the specification calls it required: the server does not.
		expect(options.body).toEqual({ notes: 'Only food' });
		expect(json).toEqual([{ id: '3', name: 'Groceries', notes: 'Food and drinks' }]);
	});

	it('renames a category', async () => {
		const { options } = await run({
			parameters: params('update', { categoryId: picked('3'), updateFields: { name: 'Food' } }),
		});
		expect(options.body).toEqual({ name: 'Food' });
	});

	// Checked on Firefly III 6.4.0 and 6.7.17.
	it('clears the notes when they were added and left empty', async () => {
		const { options } = await run({
			parameters: params('update', { categoryId: picked('3'), updateFields: { notes: '' } }),
		});
		expect(options.body).toEqual({ notes: null });
	});

	it.each([
		[{}, "Add at least one field to 'Update Fields'"],
		[{ updateFields: {} }, "Add at least one field to 'Update Fields'"],
		[{ updateFields: { name: '' } }, "'Name' cannot be empty"],
		[{ updateFields: { name: null, notes: 'x' } }, "'Name' cannot be empty"],
	])('refuses %j before anything is sent', async (given, message) => {
		const parameters = params('update', { categoryId: picked('3'), ...given });
		expect(await refusal({ parameters })).toBe(message);
	});
});

describe('Category: Delete', () => {
	it('deletes the category and says so', async () => {
		const { json, options } = await run({
			parameters: params('delete', { categoryId: picked('3') }),
			reply: () => ({ statusCode: 204, headers: {}, body: '' }),
		});
		expect(options).toMatchObject({ method: 'DELETE', url: `${API}/categories/3` });
		expect(options.body).toBeUndefined();
		expect(json).toEqual([{ deleted: true }]);
	});
});

describe('Category: every operation', () => {
	const category = { categoryId: picked('3') };
	const minimal: Array<[string, IDataObject]> = [
		['create', { name: 'Groceries' }],
		['delete', category],
		['get', category],
		['getAll', {}],
		['update', { ...category, updateFields: { name: 'Food' } }],
	];

	it.each(minimal)('%s sends the trace ID', async (operation, given) => {
		const traceId = '123e4567-e89b-12d3-a456-426614174000';
		const { options } = await run({
			parameters: params(operation, { ...given, options: { traceId } }),
		});
		expect(options.headers).toMatchObject({ 'X-Trace-Id': traceId });
	});

	it.each(minimal)('%s sends no trace ID unless one is given', async (operation, given) => {
		const { options } = await run({ parameters: params(operation, given) });
		expect(options.headers).not.toHaveProperty('X-Trace-Id');
	});

	it.each(minimal)('%s refuses a trace ID that is not a UUID', async (operation, given) => {
		const message = await refusal({
			parameters: params(operation, { ...given, options: { traceId: 'abc' } }),
		});
		expect(message).toBe('\'Trace ID\' must be a UUID, but got "abc"');
	});

	const withCategory = minimal.filter(([, given]) => 'categoryId' in given);

	it('covers the three operations that take a category', () => {
		expect(withCategory.map(([operation]) => operation)).toEqual(['delete', 'get', 'update']);
	});

	it.each(withCategory)('%s refuses an ID that is a path', async (operation, given) => {
		for (const categoryId of [picked('../budgets/1', 'id'), picked('../budgets/1'), '../tags/1']) {
			const message = await refusal({ parameters: params(operation, { ...given, categoryId }) });
			expect(message).toMatch(
				/^The ID in 'Category' must be a whole number, but got "\.\.\/(budgets|tags)\/1"$/,
			);
		}
	});

	it.each(withCategory)('%s requires the category', async (operation, given) => {
		const message = await refusal({
			parameters: params(operation, { ...given, categoryId: picked('') }),
		});
		expect(message).toBe("'Category' is required");
	});
});
