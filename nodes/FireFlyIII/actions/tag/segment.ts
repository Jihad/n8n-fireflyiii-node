import type { IDataObject, IExecuteFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { asRecordId } from '../../helpers/locators';
import { isPlainObject } from '../../helpers/params';
import { apiRequest } from '../../transport';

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

	const named = async (text: string) => {
		const rows = await apiRequest<IDataObject[]>(context, {
			method: 'GET',
			path: ['autocomplete', 'tags'],
			query: { query: text, limit: 50 },
			itemIndex,
			traceId,
		});
		return (Array.isArray(rows) ? rows : []).find(
			(row) => isPlainObject(row) && (row.name === text || row.tag === text),
		);
	};

	const match = await named(tag);
	const id = match === undefined ? undefined : asRecordId(context, match.id, itemIndex, 'Tag');
	if (id === undefined) throw fail(context, itemIndex, `There is no tag named "${tag}"`);

	// Firefly III looks a tag up by name before it tries an ID. If another tag
	// is named like this ID, the request would reach that tag instead.
	if ((await named(id)) !== undefined) {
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
