import type { INodeProperties } from 'n8n-workflow';

import type { ShowFor } from '../../helpers/descriptions';
import type { Field } from '../../helpers/fields';
import { recordLocator } from '../../helpers/locators';

/**
 * The fields of a tag, each declared once: the parameter the user sees and the
 * key Firefly III takes. Create and update are built from these lists.
 */

/** Not named `tag`: that is the picker of the tag to read, change or delete. */
export const tagField: Field = {
	property: {
		displayName: 'Tag',
		name: 'tagName',
		type: 'string',
		default: '',
		placeholder: 'e.g. vacation-2026',
		description: 'The name of the tag',
	},
	kind: 'text',
	api: 'tag',
	// Firefly III answers 422 to an empty tag and to null.
	clear: false,
};

/** Create: what goes in Additional Fields. Update takes every one of them too. */
export const ADDITIONAL_FIELDS: Field[] = [
	{
		property: {
			displayName: 'Date',
			name: 'date',
			type: 'dateTime',
			default: '',
			description: 'A day the tag stands for, such as the first day of a trip',
		},
		kind: 'date',
		api: 'date',
	},
	{
		property: {
			displayName: 'Description',
			name: 'description',
			type: 'string',
			typeOptions: { rows: 4 },
			default: '',
		},
		kind: 'text',
		api: 'description',
	},
	{
		property: {
			displayName: 'Latitude',
			name: 'latitude',
			type: 'number',
			typeOptions: { minValue: -90, maxValue: 90 },
			default: 0,
			description:
				"Latitude of the place the tag belongs to, between -90 and 90. Set 'Latitude', 'Longitude' and 'Zoom Level' together.",
		},
		kind: 'number',
		api: 'latitude',
	},
	{
		property: {
			displayName: 'Longitude',
			name: 'longitude',
			type: 'number',
			typeOptions: { minValue: -180, maxValue: 180 },
			default: 0,
			description:
				"Longitude of the place the tag belongs to, between -180 and 180. Set 'Latitude', 'Longitude' and 'Zoom Level' together.",
		},
		kind: 'number',
		api: 'longitude',
	},
	{
		property: {
			displayName: 'Zoom Level',
			name: 'zoomLevel',
			type: 'number',
			typeOptions: { minValue: 0, maxValue: 80 },
			default: 6,
			description:
				"How far the map of the place of the tag is zoomed in, from 0 to 80. Set 'Latitude', 'Longitude' and 'Zoom Level' together.",
		},
		kind: 'integer',
		api: 'zoom_level',
	},
];

/** Update: every field the endpoint takes. */
export const UPDATE_FIELDS: Field[] = [tagField, ...ADDITIONAL_FIELDS];

/** The picker of the tag an operation reads, changes or deletes. */
export function tagLocator(show: ShowFor, description?: string): INodeProperties {
	return recordLocator({
		displayName: 'Tag',
		name: 'tag',
		searchListMethod: 'searchTags',
		enterBy: 'nameOrId',
		description:
			description ??
			'The tag, by name or ID. Firefly III looks for a tag of that name first, then for one of that ID.',
		displayOptions: { show },
	});
}
