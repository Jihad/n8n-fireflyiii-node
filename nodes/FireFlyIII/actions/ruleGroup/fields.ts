import type { Field } from '../../helpers/fields';

/**
 * The fields of a rule group, each declared once: the parameter the user sees
 * and the key Firefly III takes. What an update can clear was checked on
 * Firefly III 6.4.0 and 6.7.17.
 */

export const titleField: Field = {
	property: {
		displayName: 'Title',
		name: 'title',
		type: 'string',
		default: '',
		placeholder: 'e.g. Household',
	},
	kind: 'text',
	api: 'title',
	// Firefly III answers 422 to an empty title and to null.
	clear: false,
};

/** Create: what goes in Additional Fields. Update takes every one of them too. */
export const ADDITIONAL_FIELDS: Field[] = [
	{
		property: {
			displayName: 'Active',
			name: 'active',
			type: 'boolean',
			default: true,
			description: 'Whether the rules of the group are in use',
		},
		kind: 'boolean',
		api: 'active',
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
			displayName: 'Order',
			name: 'order',
			type: 'number',
			typeOptions: { minValue: 1, numberPrecision: 0 },
			default: 1,
			description:
				'The position of the group among the rule groups, starting at 1. Firefly III runs the groups in this order.',
		},
		kind: 'integer',
		api: 'order',
	},
];

/** Update: every field the endpoint takes. */
export const UPDATE_FIELDS: Field[] = [titleField, ...ADDITIONAL_FIELDS];
