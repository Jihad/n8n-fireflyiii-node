import type { Field } from '../../helpers/fields';
import { recordLocator } from '../../helpers/locators';

/**
 * The fields of a piggy bank, each declared once: the parameter the user sees
 * and the key Firefly III takes. Create and update are built from these lists.
 * What an update can clear was checked on Firefly III 6.4.0 and 6.7.17.
 *
 * The accounts are a list and have a file of their own, `accounts.ts`.
 *
 * Four things the specification lists are not offered. The server ignores
 * three of them on create and on update: `active`, a `current_amount` of the
 * piggy bank as a whole, and a new currency for a piggy bank that exists. The
 * fourth is the currency of a new piggy bank, which can only be that of its
 * accounts: `create.ts` takes it from the first account.
 */

export const nameField: Field = {
	property: {
		displayName: 'Name',
		name: 'name',
		type: 'string',
		default: '',
		placeholder: 'e.g. New bicycle',
		description: 'No other piggy bank may have it',
	},
	kind: 'text',
	api: 'name',
	clear: false,
};

export const targetAmountField: Field = {
	property: {
		displayName: 'Target Amount',
		name: 'targetAmount',
		type: 'string',
		default: '',
		placeholder: 'e.g. 1500',
		description:
			'The amount you want to save. Leave it empty for a piggy bank without a target. On an update, a target below what is saved takes the difference out of the piggy bank.',
	},
	kind: 'amount',
	api: 'target_amount',
};

/** What create and update have in common, besides the name and the target amount. */
const SHARED_FIELDS: Field[] = [
	{
		property: {
			displayName: 'Notes',
			name: 'notes',
			type: 'string',
			typeOptions: { rows: 4 },
			default: '',
			description: 'On an update, leave it empty to remove the notes',
		},
		kind: 'text',
		api: 'notes',
	},
	{
		property: recordLocator({
			displayName: 'Object Group',
			name: 'objectGroup',
			searchListMethod: 'searchObjectGroups',
			allowName: true,
			required: false,
			description:
				'The group the piggy bank is listed under. A name that no group has yet creates the group. On an update, leave it empty to take the piggy bank out of its group. Older versions of Firefly III, such as 6.4.0, refuse to take it out.',
		}),
		kind: 'record',
		api: 'object_group_id',
		apiName: 'object_group_title',
		// The server answers 422 to `object_group_id: null`. An empty title is
		// what takes a piggy bank out of its group, on the versions that allow it.
		clearKey: 'object_group_title',
	},
	{
		property: {
			displayName: 'Order',
			name: 'order',
			type: 'number',
			typeOptions: { minValue: 1 },
			default: 1,
			description: 'The position of the piggy bank in lists',
		},
		kind: 'integer',
		api: 'order',
	},
	{
		property: {
			displayName: 'Start Date',
			name: 'startDate',
			type: 'dateTime',
			default: '',
			description:
				'The day you started saving. A new piggy bank starts today unless you set another day.',
		},
		kind: 'date',
		api: 'start_date',
	},
	{
		property: {
			displayName: 'Target Date',
			name: 'targetDate',
			type: 'dateTime',
			default: '',
			description:
				"The day by which you want to have saved the target amount. Must be after 'Start Date'.",
		},
		kind: 'date',
		api: 'target_date',
	},
];

/** Create: what goes in Additional Fields. */
export const ADDITIONAL_FIELDS: Field[] = SHARED_FIELDS;

/** Update: every field the endpoint takes, besides the accounts. */
export const UPDATE_FIELDS: Field[] = [nameField, targetAmountField, ...SHARED_FIELDS];
