import type { IDataObject, IExecuteFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { asRecordId } from '../../helpers/locators';
import { isPlainObject } from '../../helpers/params';
import { apiRequest } from '../../transport';

/**
 * The ID of the tag that is named exactly so, from the search. For a name
 * with a slash, which Firefly III cannot find by its address.
 */
export async function tagIdByName(
	context: IExecuteFunctions,
	tag: string,
	itemIndex: number,
	traceId: string | undefined,
): Promise<string> {
	// The search finds the tags that have the text somewhere in their name.
	const rows = await apiRequest<IDataObject[]>(context, {
		method: 'GET',
		path: ['autocomplete', 'tags'],
		query: { query: tag, limit: 50 },
		itemIndex,
		traceId,
	});
	const match = (Array.isArray(rows) ? rows : []).find(
		(row) => isPlainObject(row) && (row.name === tag || row.tag === tag),
	);
	const id = match === undefined ? undefined : asRecordId(context, match.id, itemIndex, 'Tag');
	if (id === undefined) throw fail(context, itemIndex, `There is no tag named "${tag}"`);
	return id;
}

/**
 * The path segment for a tag, given by name or ID. A name goes into the path
 * as it is, except one with a slash: Firefly III answers 404 to it even when
 * the slash is encoded, so that tag is looked up and addressed by its ID.
 */
export async function tagSegment(
	context: IExecuteFunctions,
	tag: string,
	itemIndex: number,
	traceId: string | undefined,
): Promise<string> {
	if (!tag.includes('/')) return tag;
	const id = await tagIdByName(context, tag, itemIndex, traceId);

	// Firefly III looks a tag up by name before it tries an ID. If another tag
	// is named like this ID, the request would reach that tag instead. Only the
	// server can tell: a search for the ID lists at most 50 of the tags that have
	// it somewhere in their name, and the one named exactly so may not be among them.
	const reached = await apiRequest(context, {
		method: 'GET',
		path: ['tags', id],
		itemIndex,
		traceId,
	});
	if (!isPlainObject(reached.data) || String(reached.data.id) !== id) {
		throw fail(
			context,
			itemIndex,
			`The tag "${tag}" cannot be reached, because another tag is named like its ID ${id}`,
			'Firefly III cannot find a tag whose name has a slash, so the node uses its ID. Rename one of the two tags.',
		);
	}
	return id;
}

function fail(
	context: IExecuteFunctions,
	itemIndex: number,
	message: string,
	description?: string,
) {
	return new NodeOperationError(context.getNode(), message, { itemIndex, description });
}
