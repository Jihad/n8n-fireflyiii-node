import type { Field } from '../../helpers/fields';

/**
 * The two fields of an object group that Firefly III lets an update change.
 * Checked on Firefly III 6.4.0 and 6.7.17.
 */
export const UPDATE_FIELDS: Field[] = [
	{
		property: {
			displayName: 'Order',
			name: 'order',
			type: 'number',
			typeOptions: { minValue: 1 },
			default: 1,
			description:
				'The position of the group among the groups. The groups after it move down by one.',
		},
		kind: 'integer',
		api: 'order',
	},
	{
		property: {
			displayName: 'Title',
			name: 'title',
			type: 'string',
			default: '',
			placeholder: 'e.g. Housing',
			description: 'The name of the group. No other group may have it.',
		},
		kind: 'text',
		api: 'title',
		// The server answers 422 to an empty title.
		clear: false,
	},
];
