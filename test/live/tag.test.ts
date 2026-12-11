import { beforeAll, describe, expect, it } from 'vitest';

import { connect, picked, servers } from './support.mjs';

// The Tag resource against real servers. Every expectation here was seen on
// Firefly III 6.4.0 and 6.7.17. The records of this file start with "tagx-".

describe.each(servers)('Tag on Firefly III $version', (server) => {
	const firefly = connect(server);
	const tag = (parameters: Record<string, unknown>) =>
		firefly.run({ resource: 'tag', ...parameters });
	const refused = (parameters: Record<string, unknown>) =>
		firefly.fail({ resource: 'tag', ...parameters });
	const stored = (id: unknown) => firefly.attributes(`tags/${String(id)}`);
	const byName = (name: string) => picked(name, 'nameOrId');

	/** Creates a tag with the node and returns its ID. */
	async function created(name: string, additionalFields: Record<string, unknown> = {}) {
		const [record] = await tag({ operation: 'create', tagName: name, additionalFields });
		expect(typeof record.id).toBe('string');
		return String(record.id);
	}

	const place = { latitude: 51.98, longitude: 5.9, zoomLevel: 6 };

	/** The place a tag has, as Firefly III returns it. */
	const placeOf = async (id: string) => {
		const { latitude, longitude, zoom_level } = await stored(id);
		return { latitude, longitude, zoom_level };
	};
	const noPlace = { latitude: null, longitude: null, zoom_level: null };

	let checking: string;

	beforeAll(async () => {
		checking = await firefly.create('accounts', {
			name: 'tagx-checking',
			type: 'asset',
			account_role: 'defaultAsset',
		});
	});

	/** A withdrawal with the given tags. Returns the ID of the transaction. */
	const booked = (tags: string[]) =>
		firefly.create('transactions', {
			transactions: [
				{
					type: 'withdrawal',
					date: '2026-03-11',
					amount: '3',
					description: 'tagx-booking',
					source_id: checking,
					destination_name: 'tagx-market',
					tags,
				},
			],
		});

	describe('Create', () => {
		it('creates a tag with every field', async () => {
			const [record] = await tag({
				operation: 'create',
				tagName: 'tagx-full',
				additionalFields: {
					date: '2026-07-01T00:00:00',
					description: 'Summer in Arnhem',
					...place,
				},
			});
			expect(record).toMatchObject({ tag: 'tagx-full', date: '2026-07-01' });
			expect(await stored(record.id)).toMatchObject({
				tag: 'tagx-full',
				date: '2026-07-01',
				description: 'Summer in Arnhem',
				latitude: 51.98,
				longitude: 5.9,
				zoom_level: 6,
			});
		});

		it('refuses part of a place, which Firefly III refuses or ignores', async () => {
			const partial = await refused({
				operation: 'create',
				tagName: 'tagx-partial',
				additionalFields: { zoomLevel: 4 },
			});
			expect(partial.message).toBe("'Latitude', 'Longitude' and 'Zoom Level' must be set together");

			// What the node prevents: a zoom level alone is dropped without a word,
			// a latitude alone is refused.
			const zoom = await firefly.api('POST', 'tags', { tag: 'tagx-zoom-only', zoom_level: 4 });
			expect(zoom.json).toMatchObject({ data: { attributes: { zoom_level: null } } });
			const latitude = await firefly.api('POST', 'tags', { tag: 'tagx-lat-only', latitude: 4 });
			expect(latitude.status).toBe(422);
		});

		it('passes on why Firefly III refused a tag that exists', async () => {
			await created('tagx-taken');
			const duplicate = await refused({ operation: 'create', tagName: 'tagx-taken' });
			expect(duplicate.httpCode).toBe('422');
			expect(duplicate.message).toContain('This name is already in use');
		});
	});

	describe('Names that need care', () => {
		it.each([
			'tagx-#hash',
			'tagx- space',
			'tagx-é ü 日本',
			'tagx-q?x',
			'tagx-a&b',
			'tagx-trip/2026',
		])('gets, updates and deletes the tag %j by name', async (name) => {
			const id = await created(name);

			const [got] = await tag({ operation: 'get', tag: byName(name) });
			expect(got).toMatchObject({ id, tag: name });

			const [changed] = await tag({
				operation: 'update',
				tag: byName(name),
				updateFields: { description: 'Changed' },
			});
			expect(changed).toMatchObject({ id, description: 'Changed' });

			expect(await tag({ operation: 'delete', tag: byName(name) })).toEqual([{ deleted: true }]);
			expect((await firefly.api('GET', `tags/${id}`)).status).toBe(404);
		});

		it('says when there is no tag of a name with a slash', async () => {
			const error = await refused({ operation: 'get', tag: byName('tagx-none/1999') });
			expect(error.message).toBe('There is no tag named "tagx-none/1999"');
		});

		// A tag named like the ID of another hides that tag: Firefly III looks
		// for a name first. The name cannot start with "tagx-", so the test
		// removes that tag when it is done.
		it('reaches the tag the list offers, even when another is named like its ID', async () => {
			const hidden = await created('tagx-hidden');
			const slashed = await created('tagx-hidden/too');
			const shadows = await created(hidden);
			const shadowsToo = await created(slashed);
			try {
				const [listed] = await firefly.search('searchTags', 'tagx-hidden');
				expect(listed).toEqual({ name: 'tagx-hidden', value: 'tagx-hidden' });
				const [fromList] = await tag({ operation: 'get', tag: picked(listed.value, 'list') });
				expect(fromList.id).toBe(hidden);

				// By ID, the name wins: that is how Firefly III reads the path.
				const [byId] = await tag({ operation: 'get', tag: byName(hidden) });
				expect(byId).toMatchObject({ id: shadows, tag: hidden });

				const unreachable = await refused({ operation: 'delete', tag: byName('tagx-hidden/too') });
				expect(unreachable.message).toBe(
					`The tag "tagx-hidden/too" cannot be reached, because another tag is named like its ID ${slashed}`,
				);
				// Not deleted. Read through the list: `tags/<ID>` would reach the other tag.
				expect(await firefly.search('searchTags', 'tagx-hidden/too')).toEqual([
					{ name: 'tagx-hidden/too', value: 'tagx-hidden/too' },
				]);
			} finally {
				await firefly.api('DELETE', `tags/${shadows}`);
				await firefly.api('DELETE', `tags/${shadowsToo}`);
			}
		});

		// The search lists at most 50 of the tags that have the text in their
		// name, in alphabetical order. With more than that before it, the tag
		// named like the ID is not among them, so the node asks `tags/<ID>` which
		// tag it reaches. The names here cannot start with "tagx-": they must
		// sort before a number. The test removes them when it is done.
		it('is not fooled by a crowd of tags that have the ID in their name', async () => {
			const slashed = await created('tagx-crowd/a');
			const crowd: string[] = [];
			let shadow = '';
			try {
				for (let index = 0; index < 51; index++) {
					const name = `!tagx-crowd-${String(index).padStart(2, '0')}-${slashed}`;
					crowd.push(await firefly.create('tags', { tag: name }));
				}
				shadow = await firefly.create('tags', { tag: slashed });

				const search = await firefly.api('GET', `autocomplete/tags?query=${slashed}&limit=50`);
				const names = (search.json as Array<{ name: string }>).map((row) => row.name);
				expect(names).toHaveLength(50);
				expect(names).not.toContain(slashed);

				const unreachable = await refused({ operation: 'delete', tag: byName('tagx-crowd/a') });
				expect(unreachable.message).toBe(
					`The tag "tagx-crowd/a" cannot be reached, because another tag is named like its ID ${slashed}`,
				);
				// The tag named like the ID is still there: it is the one `tags/<ID>` reaches.
				expect(await stored(slashed)).toMatchObject({ tag: slashed });
			} finally {
				if (shadow !== '') await firefly.api('DELETE', `tags/${shadow}`);
				for (const id of crowd) await firefly.api('DELETE', `tags/${id}`);
			}
		});
	});

	describe('Get and Get Many', () => {
		it('gets one tag, simplified, raw or with selected fields', async () => {
			const id = await created('tagx-read-me', { description: 'Read me' });
			const get = { operation: 'get', tag: picked('tagx-read-me', 'list') };

			const [simplified] = await tag(get);
			expect(simplified).toEqual({
				id,
				tag: 'tagx-read-me',
				description: 'Read me',
				created_at: expect.any(String),
				updated_at: expect.any(String),
			});

			const [raw] = await tag({ ...get, output: 'raw' });
			expect(raw).toMatchObject({ id, type: 'tags', attributes: { tag: 'tagx-read-me' } });

			const [selected] = await tag({ ...get, output: 'selectedFields', fields: 'tag,date' });
			expect(selected).toEqual({ id, tag: 'tagx-read-me', date: null });

			const [numeric] = await tag({ operation: 'get', tag: byName(id) });
			expect(numeric.id).toBe(id);
		});

		it('lists every tag, and stops at the limit', async () => {
			await created('tagx-listed-one');
			await created('tagx-listed-two');
			const all = await tag({ operation: 'getAll', returnAll: true });
			const names = all.map((record) => record.tag);
			expect(names).toEqual(expect.arrayContaining(['tagx-listed-one', 'tagx-listed-two']));

			const two = await tag({ operation: 'getAll', limit: 2 });
			expect(two).toHaveLength(2);

			// The list ignores a date range, which is why the node offers none.
			const ranged = await firefly.api('GET', 'tags?start=1990-01-01&end=1990-01-02&limit=1');
			expect(ranged.json).toMatchObject({ meta: { pagination: { total: all.length } } });
		});
	});

	describe('Update', () => {
		it('sets the date and the description, then clears them when added and left empty', async () => {
			const id = await created('tagx-clear');
			const update = (updateFields: Record<string, unknown>) =>
				tag({ operation: 'update', tag: byName('tagx-clear'), updateFields });

			await update({ date: '2026-05-05T00:00:00', description: 'Set' });
			expect(await stored(id)).toMatchObject({ date: '2026-05-05', description: 'Set' });

			await update({ date: '' });
			expect(await stored(id)).toMatchObject({ date: null, description: 'Set' });

			await update({ description: '' });
			expect(await stored(id)).toMatchObject({ date: null, description: null });
		});

		it('keeps the place of a tag, which Firefly III would remove', async () => {
			const id = await created('tagx-placed', place);
			await tag({
				operation: 'update',
				tag: byName('tagx-placed'),
				updateFields: { description: 'Still there' },
			});
			expect(await placeOf(id)).toEqual({ latitude: 51.98, longitude: 5.9, zoom_level: 6 });

			// What the node prevents: an update without the place removes it.
			await firefly.api('PUT', `tags/${id}`, { description: 'Gone' });
			expect(await placeOf(id)).toEqual(noPlace);
		});

		it('removes the place of a tag on request, and nothing else', async () => {
			const id = await created('tagx-unplaced', { ...place, description: 'Keep me' });
			await tag({
				operation: 'update',
				tag: byName('tagx-unplaced'),
				updateFields: { removeLocation: true },
			});
			expect(await placeOf(id)).toEqual(noPlace);
			expect(await stored(id)).toMatchObject({ tag: 'tagx-unplaced', description: 'Keep me' });
		});

		it('moves a place as a whole, and refuses part of one', async () => {
			const id = await created('tagx-moved', place);
			await tag({
				operation: 'update',
				tag: byName('tagx-moved'),
				updateFields: { latitude: 52.37, longitude: 4.89, zoomLevel: 10 },
			});
			expect(await placeOf(id)).toEqual({ latitude: 52.37, longitude: 4.89, zoom_level: 10 });

			const partial = await refused({
				operation: 'update',
				tag: byName('tagx-moved'),
				updateFields: { zoomLevel: 3 },
			});
			expect(partial.message).toBe("'Latitude', 'Longitude' and 'Zoom Level' must be set together");
		});

		it('renames a tag, which keeps its transactions', async () => {
			const id = await created('tagx-old-name', { description: 'Keep me' });
			const transaction = await booked(['tagx-old-name']);

			const [renamed] = await tag({
				operation: 'update',
				tag: byName('tagx-old-name'),
				updateFields: { tagName: 'tagx-new-name' },
			});
			expect(renamed).toMatchObject({ id, tag: 'tagx-new-name', description: 'Keep me' });

			const [split] = await firefly.splits(transaction);
			expect(split.tags).toEqual(['tagx-new-name']);
			expect((await firefly.api('GET', 'tags/tagx-old-name')).status).toBe(404);
		});

		it('refuses an empty tag, which Firefly III answers with 422', async () => {
			const id = await created('tagx-named');
			const empty = await refused({
				operation: 'update',
				tag: byName('tagx-named'),
				updateFields: { tagName: '' },
			});
			expect(empty.message).toBe("'Tag' cannot be empty");

			const direct = await firefly.api('PUT', `tags/${id}`, { tag: null });
			expect(direct.status).toBe(422);
			expect((await stored(id)).tag).toBe('tagx-named');
		});
	});

	describe('Delete', () => {
		it('deletes a tag and keeps its transactions, without the tag', async () => {
			const id = await created('tagx-short-lived');
			const transaction = await booked(['tagx-short-lived', 'tagx-stays']);
			expect(await tag({ operation: 'delete', tag: byName('tagx-short-lived') })).toEqual([
				{ deleted: true },
			]);

			const [split] = await firefly.splits(transaction);
			expect(split.tags).toEqual(['tagx-stays']);

			const gone = await refused({ operation: 'get', tag: byName(id) });
			expect(gone.httpCode).toBe('404');
			const again = await refused({ operation: 'delete', tag: byName('tagx-short-lived') });
			expect(again.httpCode).toBe('404');
		});
	});
});
