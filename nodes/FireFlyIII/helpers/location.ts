import type { IDataObject, IExecuteFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

/** The keys of a place in the request body of an account or a tag. */
export const LOCATION_KEYS = ['latitude', 'longitude', 'zoom_level'];

/**
 * Firefly III stores a location only when it gets all three parts. Given one
 * or two, it either answers 422 or stores nothing without saying so. Seen on
 * accounts and tags.
 */
export function checkLocation(
	context: IExecuteFunctions,
	body: IDataObject,
	itemIndex: number,
): void {
	const given = LOCATION_KEYS.filter((key) => body[key] !== undefined);
	if (given.length === 0 || given.length === LOCATION_KEYS.length) return;
	throw new NodeOperationError(
		context.getNode(),
		"'Latitude', 'Longitude' and 'Zoom Level' must be set together",
		{
			itemIndex,
			description: 'Firefly III stores a place only when it gets all three.',
		},
	);
}
