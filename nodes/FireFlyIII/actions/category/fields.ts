import type { Field } from '../../helpers/fields';

/**
 * The fields of a category, each declared once: the parameter the user sees
 * and the key Firefly III takes. Create and update are built from them.
 */

export const nameField: Field = {
	property: {
		displayName: 'Name',
		name: 'name',
		type: 'string',
		default: '',
		placeholder: 'e.g. Groceries',
	},
	kind: 'text',
	api: 'name',
	// Firefly III answers 422 to an empty name and to null.
	clear: false,
};

export const notesField: Field = {
	property: {
		displayName: 'Notes',
		name: 'notes',
		type: 'string',
		typeOptions: { rows: 4 },
		default: '',
	},
	kind: 'text',
	api: 'notes',
};

/** Update: every field the endpoint takes. */
export const UPDATE_FIELDS: Field[] = [nameField, notesField];
