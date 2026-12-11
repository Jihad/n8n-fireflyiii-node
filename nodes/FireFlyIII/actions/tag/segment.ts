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
	if (id === undefined) {
		throw new NodeOperationError(context.getNode(), `There is no tag named "${tag}"`, {
			itemIndex,
		});
	}
	return id;
}
