import type { IDataObject, INodeProperties, INodePropertyOptions } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';

import { router } from '../../nodes/FireFlyIII/actions/router';
import { Fireflyiii } from '../../nodes/FireFlyIII/Fireflyiii.node';
import { failure } from '../support/expect-error';
import { fakeExecute } from '../support/fake-context';
import type { FakeReply, FakeSetup, SentRequest } from '../support/fake-context';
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
	resource: 'tag',
	operation,
	...rest,
});

const picked = (value: unknown, mode = 'list') => ({ __rl: true, mode, value });

const urlOf = (request: SentRequest) => request.options.url;
const methodAndUrl = (request: SentRequest) =>
	`${request.options.method ?? 'GET'} ${urlOf(request)}`;

const record = (id: string, attributes: IDataObject) => ({
	type: 'tags',
	id,
	attributes,
	links: { self: `${API}/tags/${id}` },
});

const vacation = record('5', {
	tag: 'vacation',
	date: '2026-07-01',
	description: null,
	latitude: 51.98,
	longitude: 5.9,
	zoom_level: 6,
});
const plain = record('6', {
	tag: 'plain',
	date: null,
	description: null,
	latitude: null,
	longitude: null,
	zoom_level: null,
});

const simplifiedVacation = {
	id: '5',
	tag: 'vacation',
	date: '2026-07-01',
	latitude: 51.98,
	longitude: 5.9,
	zoom_level: 6,
};

const onePage = (...records: IDataObject[]) => ({
	body: { data: records, meta: { pagination: { current_page: 1, total_pages: 1 } } },
});

/**
 * Answers the autocomplete with `tags`, and every other request with `data`.
 */
/**
 * A server with these tags. The search lists them, and `tags/{x}` finds a tag
 * named x before the tag with the ID x, as Firefly III does. Any other request
 * is answered with `data`.
 */
const server =
	(tags: IDataObject[], data: IDataObject = vacation) =>
	(request: SentRequest): FakeReply => {
		const url = urlOf(request);
		if (url.includes('/autocomplete/')) return { body: tags };
		const segment = decodeURIComponent(url.split('/tags/')[1] ?? '');
		const reached =
			tags.find((tag) => tag.name === segment) ?? tags.find((tag) => tag.id === segment);
		if ((request.options.method ?? 'GET') !== 'GET' || reached === undefined) {
			return { body: { data } };
		}
		return { body: { data: { ...data, id: reached.id } } };
	};

const OPERATIONS = ['create', 'delete', 'get', 'getAll', 'update'];

// The description, as the editor and the readers see it.

const properties = new Fireflyiii().description.properties;

/** The parameters of a Tag operation: its own, or those of one of its collections. */
function parameters(operation: string, collection?: string): INodeProperties[] {
	const own = properties.filter((property) => {
		const show = property.displayOptions?.show ?? {};
		return (show.resource ?? []).includes('tag') && (show.operation ?? []).includes(operation);
	});
	if (collection === undefined) return own;
	const found = own.find((property) => property.name === collection);
	expect(found?.type, `${operation}: ${collection}`).toBe('collection');
	return (found?.options ?? []) as INodeProperties[];
}

const namesOf = (list: INodeProperties[]) => list.map((property) => property.name);
const sorted = (list: string[]) => [...list].sort((a, b) => a.localeCompare(b));

describe('Tag: what the form offers', () => {
	it('registers the five operations', () => {
		const operation = properties.find(
			(property) =>
				property.name === 'operation' &&
				(property.displayOptions?.show?.resource ?? []).includes('tag'),
		);
		const options = (operation?.options ?? []) as INodePropertyOptions[];
		expect(options.map((option) => [option.name, option.value, option.action])).toEqual([
			['Create', 'create', 'Create tag'],
			['Delete', 'delete', 'Delete tag'],
			['Get', 'get', 'Get tag'],
			['Get Many', 'getAll', 'Get many tags'],
			['Update', 'update', 'Update tag'],
		]);
	});

	it('asks for the tag on create, and the rest in Additional Fields', () => {
		const tag = parameters('create').find((property) => property.name === 'tagName');
		expect(tag).toMatchObject({ type: 'string', required: true });
		expect(namesOf(parameters('create', 'additionalFields'))).toEqual([
			'date',
			'description',
			'latitude',
			'longitude',
			'zoomLevel',
		]);
		expect(namesOf(parameters('update', 'updateFields'))).toEqual([
			'date',
			'description',
			'latitude',
			'longitude',
			'removeLocation',
			'tagName',
			'zoomLevel',
		]);
	});

	it('picks the tag from the list or by name or ID', () => {
		for (const operation of ['delete', 'get', 'update']) {
			const picker = parameters(operation).find((property) => property.name === 'tag');
			expect(picker?.type, operation).toBe('resourceLocator');
			expect(picker?.modes?.map((mode) => mode.name)).toEqual(['list', 'nameOrId']);
			expect(picker?.modes?.[0].typeOptions?.searchListMethod).toBe('searchTags');
		}
	});

	it('has no filters on Get Many, which the server would ignore', () => {
		expect(namesOf(parameters('getAll'))).not.toContain('filters');
		expect(namesOf(parameters('getAll', 'options'))).toEqual(['traceId']);
	});

	it('limits the three parts of a location in the editor', () => {
		const ranges = Object.fromEntries(
			parameters('update', 'updateFields')
				.filter((property) => ['latitude', 'longitude', 'zoomLevel'].includes(property.name))
				.map((property) => [property.name, property.typeOptions]),
		);
		expect(ranges).toEqual({
			latitude: { minValue: -90, maxValue: 90 },
			longitude: { minValue: -180, maxValue: 180 },
			zoomLevel: { minValue: 0, maxValue: 80 },
		});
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

describe('Tag: Create', () => {
	it('creates a tag from its name and returns it simplified', async () => {
		const { json, options } = await run({
			parameters: params('create', { tagName: 'vacation' }),
			reply: () => ({ body: { data: vacation } }),
		});
		expect(options).toMatchObject({ method: 'POST', url: `${API}/tags` });
		expect(options.headers).toMatchObject({ 'Content-Type': 'application/json' });
		expect(options.body).toEqual({ tag: 'vacation' });
		expect(json).toEqual([simplifiedVacation]);
	});

	it('sends every additional field under the key Firefly III takes', async () => {
		// 23:30 UTC on 30 June is already 1 July in Berlin.
		const { options } = await run({
			timezone: 'Europe/Berlin',
			parameters: params('create', {
				tagName: 'vacation',
				additionalFields: {
					date: DateTime.fromISO('2026-06-30T23:30:00.000Z'),
					description: 'Summer in Arnhem',
					latitude: 51.98,
					longitude: '5.9',
					zoomLevel: 6,
				},
			}),
		});
		expect(options.body).toEqual({
			tag: 'vacation',
			date: '2026-07-01',
			description: 'Summer in Arnhem',
			latitude: 51.98,
			longitude: 5.9,
			zoom_level: 6,
		});
	});

	it('leaves out an additional field that was added and left empty', async () => {
		const { options } = await run({
			parameters: params('create', {
				tagName: 'vacation',
				additionalFields: { date: '', description: '', latitude: '', zoomLevel: null },
			}),
		});
		expect(options.body).toEqual({ tag: 'vacation' });
	});

	it.each([
		[{ tagName: '' }, "'Tag' is required"],
		[{ tagName: null }, "'Tag' is required"],
		[
			{ tagName: 'x', additionalFields: { latitude: 4 } },
			"'Latitude', 'Longitude' and 'Zoom Level' must be set together",
		],
		// The server stores nothing for a zoom level alone, and says nothing.
		[
			{ tagName: 'x', additionalFields: { zoomLevel: 4 } },
			"'Latitude', 'Longitude' and 'Zoom Level' must be set together",
		],
		[{ tagName: 'x', additionalFields: { date: 5 } }, '\'Date\' must be a date, but got "5"'],
	])('refuses %j before anything is sent', async (given, message) => {
		expect(await refusal({ parameters: params('create', given) })).toBe(message);
	});
});

describe('Tag: Get', () => {
	it('gets one tag by the name the list gives, simplified by default', async () => {
		const { json, options } = await run({
			parameters: params('get', { tag: picked('vacation') }),
			reply: () => ({ body: { data: vacation } }),
		});
		expect(options).toMatchObject({ method: 'GET', url: `${API}/tags/vacation` });
		expect(json).toEqual([simplifiedVacation]);
	});

	it('can return the raw record or selected fields', async () => {
		const raw = await run({
			parameters: params('get', { tag: picked('vacation'), output: 'raw' }),
			reply: () => ({ body: { data: vacation } }),
		});
		expect(raw.json).toEqual([vacation]);

		const selected = await run({
			parameters: params('get', {
				tag: picked('vacation'),
				output: 'selectedFields',
				fields: 'tag, description',
			}),
			reply: () => ({ body: { data: vacation } }),
		});
		expect(selected.json).toEqual([{ id: '5', tag: 'vacation', description: null }]);
	});

	it.each([
		['#vacation 2026?', '%23vacation%202026%3F'],
		['a&b', 'a%26b'],
		['café ü 日本', 'caf%C3%A9%20%C3%BC%20%E6%97%A5%E6%9C%AC'],
		['12', '12'],
	])('puts the name or ID %j into the path, encoded', async (tag, segment) => {
		const { requests } = await run({ parameters: params('get', { tag: picked(tag, 'nameOrId') }) });
		expect(requests.map(urlOf)).toEqual([`${API}/tags/${segment}`]);
	});

	it('accepts a bare name or ID, as an expression or an AI agent gives it', async () => {
		const named = await run({ parameters: params('get', { tag: 'vacation' }) });
		expect(named.options.url).toBe(`${API}/tags/vacation`);
		const byId = await run({ parameters: params('get', { tag: 5 }) });
		expect(byId.options.url).toBe(`${API}/tags/5`);
	});

	// Firefly III answers 404 to a tag name with a slash, encoded or not (6.4.0 and 6.7.17).
	it('looks up the ID of a tag whose name has a slash', async () => {
		const { requests, json } = await run({
			parameters: params('get', { tag: picked('trips/2026') }),
			reply: server([
				{ id: '2', name: 'trips/2026/b', tag: 'trips/2026/b' },
				{ id: '3', name: 'trips/2026', tag: 'trips/2026' },
			]),
		});
		// The second request asks which tag the ID reaches, the third is the Get itself.
		expect(requests.map(urlOf)).toEqual([
			`${API}/autocomplete/tags?query=trips%2F2026&limit=50`,
			`${API}/tags/3`,
			`${API}/tags/3`,
		]);
		expect(json).toEqual([{ ...simplifiedVacation, id: '3' }]);
	});

	// Firefly III looks a tag up by name before it tries an ID (6.4.0 and 6.7.17).
	it('refuses a tag with a slash whose ID is the name of another tag', async () => {
		const { context, requests } = fakeExecute({
			parameters: params('delete', { tag: picked('trips/2026') }),
			reply: server([
				{ id: '3', name: 'trips/2026', tag: 'trips/2026' },
				{ id: '9', name: '3', tag: '3' },
			]),
		});
		const error = await failure(router.call(context));
		expect(error.message).toBe(
			'The tag "trips/2026" cannot be reached, because another tag is named like its ID 3',
		);
		// Nothing is deleted: the tag that `tags/3` reaches has the ID 9.
		expect(requests.map(methodAndUrl)).toEqual([
			`GET ${API}/autocomplete/tags?query=trips%2F2026&limit=50`,
			`GET ${API}/tags/3`,
		]);
	});

	// A search for the ID would list at most 50 of the tags that have it in their
	// name, and could miss the one named exactly so. The server is asked instead.
	it('does not rely on a search to learn whether the ID is the name of another tag', async () => {
		const { context, requests } = fakeExecute({
			parameters: params('delete', { tag: picked('trips/2026') }),
			reply: (request) =>
				urlOf(request).includes('/autocomplete/')
					? { body: [{ id: '3', name: 'trips/2026', tag: 'trips/2026' }] }
					: { body: { data: { type: 'tags', id: '59', attributes: { tag: '3' } } } },
		});
		const error = await failure(router.call(context));
		expect(error.message).toBe(
			'The tag "trips/2026" cannot be reached, because another tag is named like its ID 3',
		);
		expect(requests.map(methodAndUrl)).toEqual([
			`GET ${API}/autocomplete/tags?query=trips%2F2026&limit=50`,
			`GET ${API}/tags/3`,
		]);
	});

	it('says when there is no tag of a name with a slash', async () => {
		const { context, requests } = fakeExecute({
			parameters: params('get', { tag: picked('trips/2027', 'nameOrId') }),
			reply: server([{ id: '3', name: 'trips/2026', tag: 'trips/2026' }]),
		});
		const error = await failure(router.call(context));
		expect(error.message).toBe('There is no tag named "trips/2027"');
		expect(requests).toHaveLength(1);
	});
});

describe('Tag: Get Many', () => {
	it('asks for one page of 50 by default and returns one item per tag', async () => {
		const { json, requests } = await run({
			parameters: params('getAll'),
			reply: () => onePage(vacation, plain),
		});
		expect(requests.map(urlOf)).toEqual([`${API}/tags?limit=50&page=1`]);
		expect(json).toEqual([simplifiedVacation, { id: '6', tag: 'plain' }]);
	});

	it('stops at the limit, and reads every page when Return All is on', async () => {
		const limited = await run({
			parameters: params('getAll', { limit: 1 }),
			reply: () => onePage(vacation, plain),
		});
		expect(limited.options.url).toBe(`${API}/tags?limit=1&page=1`);
		expect(limited.json).toHaveLength(1);

		const all = await run({
			parameters: params('getAll', { returnAll: true, output: 'selectedFields', fields: 'tag' }),
			reply: (_request, index) => ({
				body: {
					data: [index === 0 ? vacation : plain],
					meta: { pagination: { current_page: index + 1, total_pages: 2 } },
				},
			}),
		});
		expect(all.requests.map(urlOf)).toEqual([
			`${API}/tags?limit=100&page=1`,
			`${API}/tags?limit=100&page=2`,
		]);
		expect(all.json).toEqual([
			{ id: '5', tag: 'vacation' },
			{ id: '6', tag: 'plain' },
		]);
	});
});

describe('Tag: Update', () => {
	// Firefly III removes the place of a tag on every update that does not send
	// one (6.4.0 and 6.7.17).
	it('sends the fields that were added, with the place the tag has', async () => {
		const { json, requests } = await run({
			parameters: params('update', {
				tag: picked('vacation'),
				updateFields: { description: 'Summer' },
			}),
			reply: () => ({ body: { data: vacation } }),
		});
		expect(requests.map(methodAndUrl)).toEqual([
			`GET ${API}/tags/vacation`,
			`PUT ${API}/tags/vacation`,
		]);
		expect(requests[1].options.headers).toMatchObject({ 'Content-Type': 'application/json' });
		expect(requests[1].options.body).toEqual({
			description: 'Summer',
			latitude: 51.98,
			longitude: 5.9,
			zoom_level: 6,
		});
		expect(json).toEqual([simplifiedVacation]);
	});

	it('sends no place for a tag that has none', async () => {
		const { requests } = await run({
			parameters: params('update', { tag: picked('plain'), updateFields: { tagName: 'simple' } }),
			reply: () => ({ body: { data: plain } }),
		});
		expect(requests.map(methodAndUrl)).toEqual([`GET ${API}/tags/plain`, `PUT ${API}/tags/plain`]);
		expect(requests[1].options.body).toEqual({ tag: 'simple' });
	});

	it('sends a new place without reading the old one', async () => {
		const { requests } = await run({
			parameters: params('update', {
				tag: picked('vacation'),
				updateFields: { latitude: 52.37, longitude: 4.89, zoomLevel: 10 },
			}),
		});
		expect(requests.map(methodAndUrl)).toEqual([`PUT ${API}/tags/vacation`]);
		expect(requests[0].options.body).toEqual({ latitude: 52.37, longitude: 4.89, zoom_level: 10 });
	});

	// An update that sends no place removes it, so that is all it takes.
	it('removes the place by sending none, without reading the old one', async () => {
		const alone = await run({
			parameters: params('update', {
				tag: picked('vacation'),
				updateFields: { removeLocation: true },
			}),
		});
		expect(alone.requests.map(methodAndUrl)).toEqual([`PUT ${API}/tags/vacation`]);
		expect(alone.requests[0].options.body).toEqual({});

		const withMore = await run({
			parameters: params('update', {
				tag: picked('vacation'),
				updateFields: { description: 'Summer', removeLocation: true },
			}),
		});
		expect(withMore.requests.map(methodAndUrl)).toEqual([`PUT ${API}/tags/vacation`]);
		expect(withMore.requests[0].options.body).toEqual({ description: 'Summer' });
	});

	it('keeps the place when Remove Location is added and left off', async () => {
		const { requests } = await run({
			parameters: params('update', {
				tag: picked('vacation'),
				updateFields: { description: 'Summer', removeLocation: false },
			}),
			reply: () => ({ body: { data: vacation } }),
		});
		expect(requests[1].options.body).toMatchObject({ latitude: 51.98, zoom_level: 6 });

		const nothing = await refusal({
			parameters: params('update', {
				tag: picked('vacation'),
				updateFields: { removeLocation: false },
			}),
		});
		expect(nothing).toBe("Add at least one field to 'Update Fields'");
	});

	it('refuses to remove the place and set a new one at once', async () => {
		const message = await refusal({
			parameters: params('update', {
				tag: picked('vacation'),
				updateFields: { latitude: 52.37, longitude: 4.89, zoomLevel: 10, removeLocation: true },
			}),
		});
		expect(message).toBe("'Remove Location' cannot be used together with a new location");
	});

	it('reads and writes a tag with a slash by its ID', async () => {
		const { requests } = await run({
			parameters: params('update', {
				tag: picked('trips/2026'),
				updateFields: { date: '2026-08-01' },
			}),
			reply: server([{ id: '3', name: 'trips/2026', tag: 'trips/2026' }], plain),
		});
		expect(requests.map(methodAndUrl)).toEqual([
			`GET ${API}/autocomplete/tags?query=trips%2F2026&limit=50`,
			// Which tag the ID reaches, then the place the tag has.
			`GET ${API}/tags/3`,
			`GET ${API}/tags/3`,
			`PUT ${API}/tags/3`,
		]);
		expect(requests[3].options.body).toEqual({ date: '2026-08-01' });
	});

	// Checked on Firefly III 6.4.0 and 6.7.17.
	it('clears the date and the description when they were added and left empty', async () => {
		const { requests } = await run({
			parameters: params('update', {
				tag: picked('plain'),
				updateFields: { date: '', description: '  ' },
			}),
			reply: () => ({ body: { data: plain } }),
		});
		expect(requests[1].options.body).toEqual({ date: null, description: null });
	});

	it.each([
		[{}, "Add at least one field to 'Update Fields'"],
		[{ updateFields: {} }, "Add at least one field to 'Update Fields'"],
		// A number field left empty by an expression is not sent.
		[{ updateFields: { latitude: '' } }, "Add at least one field to 'Update Fields'"],
		[{ updateFields: { tagName: '' } }, "'Tag' cannot be empty"],
		[
			{ updateFields: { latitude: 52.37, longitude: 4.89 } },
			"'Latitude', 'Longitude' and 'Zoom Level' must be set together",
		],
		[{ updateFields: { date: true } }, '\'Date\' must be a date, but got "true"'],
	])('refuses %j before anything is sent', async (given, message) => {
		const parameters = params('update', { tag: picked('vacation'), ...given });
		expect(await refusal({ parameters })).toBe(message);
	});
});

describe('Tag: Delete', () => {
	it('deletes the tag and says so', async () => {
		const { json, requests } = await run({
			parameters: params('delete', { tag: picked('#vacation', 'nameOrId') }),
			reply: () => ({ statusCode: 204, headers: {}, body: '' }),
		});
		expect(requests.map(methodAndUrl)).toEqual([`DELETE ${API}/tags/%23vacation`]);
		expect(requests[0].options.body).toBeUndefined();
		expect(json).toEqual([{ deleted: true }]);
	});
});

describe('Tag: every operation', () => {
	const tag = { tag: picked('vacation') };
	const minimal: Array<[string, IDataObject]> = [
		['create', { tagName: 'vacation' }],
		['delete', tag],
		['get', tag],
		['getAll', {}],
		['update', { ...tag, updateFields: { latitude: 1, longitude: 2, zoomLevel: 3 } }],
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

	const withTag = minimal.filter(([, given]) => 'tag' in given);

	it('covers the three operations that take a tag', () => {
		expect(withTag.map(([operation]) => operation)).toEqual(['delete', 'get', 'update']);
	});

	it.each(withTag)('%s refuses a name that leaves the path', async (operation, given) => {
		for (const value of [picked('..', 'nameOrId'), picked('.'), '..']) {
			const message = await refusal({ parameters: params(operation, { ...given, tag: value }) });
			expect(message).toBe('An ID or name used in the request address is empty or not allowed');
		}
	});

	it.each(withTag)('%s requires the tag', async (operation, given) => {
		const message = await refusal({
			parameters: params(operation, { ...given, tag: picked(' ', 'nameOrId') }),
		});
		expect(message).toBe("'Tag' is required");
	});
});
