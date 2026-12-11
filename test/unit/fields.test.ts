import type { IDataObject } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';

import {
	fieldProperties,
	fieldsToBody,
	readFieldValues,
	requireFields,
} from '../../nodes/FireFlyIII/helpers/fields';
import type { Field } from '../../nodes/FireFlyIII/helpers/fields';
import { recordLocator } from '../../nodes/FireFlyIII/helpers/locators';
import { thrown } from '../support/expect-error';
import { fakeExecute } from '../support/fake-context';

const fields: Field[] = [
	{
		property: { displayName: 'Notes', name: 'notes', type: 'string', default: '' },
		kind: 'text',
		api: 'notes',
	},
	{
		property: { displayName: 'Amount', name: 'amount', type: 'string', default: '' },
		kind: 'amount',
		api: 'amount',
	},
	{
		property: { displayName: 'Book Date', name: 'bookDate', type: 'dateTime', default: '' },
		kind: 'date',
		api: 'book_date',
	},
	{
		property: { displayName: 'Date', name: 'date', type: 'dateTime', default: '' },
		kind: 'dateTime',
		api: 'date',
	},
	{
		property: { displayName: 'Order', name: 'order', type: 'number', default: 0 },
		kind: 'integer',
		api: 'order',
	},
	{
		property: { displayName: 'Latitude', name: 'latitude', type: 'number', default: 0 },
		kind: 'number',
		api: 'latitude',
	},
	{
		property: { displayName: 'Reconciled', name: 'reconciled', type: 'boolean', default: false },
		kind: 'boolean',
		api: 'reconciled',
	},
	{
		property: { displayName: 'Tags', name: 'tags', type: 'string', default: '' },
		kind: 'list',
		api: 'tags',
	},
	{
		property: {
			displayName: 'Role',
			name: 'role',
			type: 'options',
			default: 'defaultAsset',
			options: [
				{ name: 'Default', value: 'defaultAsset' },
				{ name: 'Savings', value: 'savingAsset' },
			],
		},
		kind: 'option',
		api: 'account_role',
	},
	{
		property: recordLocator({
			displayName: 'Category',
			name: 'category',
			searchListMethod: 'searchCategories',
			allowName: true,
			required: false,
		}),
		kind: 'record',
		api: 'category_id',
		apiName: 'category_name',
	},
	{
		property: recordLocator({
			displayName: 'Bill',
			name: 'bill',
			searchListMethod: 'searchBills',
			required: false,
		}),
		kind: 'record',
		api: 'bill_id',
	},
	{
		property: recordLocator({
			displayName: 'Currency',
			name: 'currency',
			searchListMethod: 'searchCurrencies',
			enterBy: 'code',
			required: false,
		}),
		kind: 'code',
		api: 'currency_code',
	},
];

const { context } = fakeExecute({ timezone: 'Europe/Berlin' });
const create = (values: IDataObject) =>
	fieldsToBody(context, values, fields, 0, { clearEmpty: false });
const update = (values: IDataObject) =>
	fieldsToBody(context, values, fields, 0, { clearEmpty: true });

describe('fieldsToBody', () => {
	it('sends nothing for a field that is not among the values', () => {
		expect(create({})).toEqual({});
		expect(update({})).toEqual({});
		expect(create({ unknown: 'x' })).toEqual({});
	});

	it('converts each kind of value to what Firefly III takes', () => {
		expect(
			create({
				notes: ' as typed ',
				amount: 12.5,
				bookDate: '2026-03-01T09:00:00',
				date: '2026-03-01T09:00:00',
				order: '3',
				latitude: '52.5',
				reconciled: 'true',
				tags: 'a, b',
				role: 'savingAsset',
				category: { __rl: true, mode: 'name', value: 'Groceries' },
				bill: { __rl: true, mode: 'list', value: '7' },
				currency: { __rl: true, mode: 'code', value: 'EUR' },
			}),
		).toEqual({
			notes: ' as typed ',
			amount: '12.5',
			book_date: '2026-03-01',
			date: '2026-03-01T09:00:00+01:00',
			order: 3,
			latitude: 52.5,
			reconciled: true,
			tags: ['a', 'b'],
			account_role: 'savingAsset',
			category_name: 'Groceries',
			bill_id: '7',
			currency_code: 'EUR',
		});
	});

	it('sends the ID of a record under its ID key', () => {
		expect(create({ category: { __rl: true, mode: 'list', value: '4' } })).toEqual({
			category_id: '4',
		});
	});

	it('keeps false and zero, which are values', () => {
		expect(create({ reconciled: false, order: 0, amount: 0 })).toEqual({
			reconciled: false,
			order: 0,
			amount: '0',
		});
	});

	it('leaves an empty field out on create', () => {
		expect(
			create({
				notes: '  ',
				amount: '',
				bookDate: '',
				order: '',
				tags: '',
				category: { __rl: true, mode: 'list', value: '' },
				currency: '',
			}),
		).toEqual({});
	});

	it('clears a field that was added and left empty on update', () => {
		expect(
			update({
				notes: '',
				amount: '',
				bookDate: null,
				tags: '',
				category: { __rl: true, mode: 'name', value: '' },
				currency: '',
			}),
		).toEqual({
			notes: null,
			amount: null,
			book_date: null,
			tags: [],
			category_id: null,
			currency_code: null,
		});
	});

	it('never clears a switch, an option or a number', () => {
		expect(update({ reconciled: '', role: '', order: '', latitude: null })).toEqual({});
	});

	it('follows the rule of a field that Firefly III does not clear with null', () => {
		const [notes, amount] = fields;
		const special = [
			{ ...notes, clear: false as const },
			{ ...amount, clear: '0' },
		];
		const body = (values: IDataObject, clearEmpty: boolean) =>
			fieldsToBody(context, values, special, 0, { clearEmpty });

		// A value that clears it, where null does not.
		expect(body({ amount: '' }, true)).toEqual({ amount: '0' });
		// A field the server cannot clear is refused, by name.
		const error = thrown(() => body({ notes: ' ' }, true));
		expect(error.message).toBe("'Notes' cannot be empty");
		expect(error.description).toContain('remove it from the fields');
		// Neither rule matters when the field has a value, or on create.
		expect(body({ notes: 'x', amount: '5' }, true)).toEqual({ notes: 'x', amount: '5' });
		expect(body({ notes: '', amount: '' }, false)).toEqual({});
	});

	// A piggy bank leaves its object group through the key that takes the title.
	it('sends the clearing value under another key when the field names one', () => {
		const category = fields.find((field) => field.property.name === 'category');
		if (category === undefined) throw new Error('The Category field is missing');
		const special = [{ ...category, clearKey: 'category_name' }];
		const body = (values: IDataObject, clearEmpty: boolean) =>
			fieldsToBody(context, values, special, 0, { clearEmpty });
		const picked = (value: string, mode: string) => ({ __rl: true, mode, value });

		expect(body({ category: picked('', 'list') }, true)).toEqual({ category_name: null });
		// A value still goes under the key of its mode, and create still sends nothing.
		expect(body({ category: picked('7', 'id') }, true)).toEqual({ category_id: '7' });
		expect(body({ category: picked('Food', 'name') }, true)).toEqual({ category_name: 'Food' });
		expect(body({ category: picked('', 'list') }, false)).toEqual({});
	});

	it('reads a list from text or from a list of text and numbers', () => {
		expect(create({ tags: ' a, b ,, ' })).toEqual({ tags: ['a', 'b'] });
		expect(create({ tags: ['a', 7, ' b '] })).toEqual({ tags: ['a', '7', 'b'] });
		expect(create({ tags: 7 })).toEqual({ tags: ['7'] });
		expect(create({ tags: [] })).toEqual({});
		expect(update({ tags: [] })).toEqual({ tags: [] });
	});

	// An unreadable value must not become an empty list: on update that removes every tag.
	it.each([
		[{ a: 1 }, "'Tags' must be comma-separated text or a list of text values, but got an object"],
		[true, '\'Tags\' must be comma-separated text or a list of text values, but got "true"'],
		[
			[{ name: 'a' }],
			"'Tags' must be comma-separated text or a list of text values, but got an object in the list",
		],
		[
			['a', null],
			"'Tags' must be comma-separated text or a list of text values, but got null in the list",
		],
	])('refuses %j as a list', (tags, message) => {
		expect(() => update({ tags } as IDataObject)).toThrow(message);
		expect(() => create({ tags } as IDataObject)).toThrow(message);
	});

	it.each([
		[{ amount: 'twelve' }, '\'Amount\' must be a number such as 12.50, but got "twelve"'],
		[{ order: 1.5 }, '\'Order\' must be a whole number, but got "1.5"'],
		[{ latitude: 'north' }, '\'Latitude\' must be a number, but got "north"'],
		[{ reconciled: 'maybe' }, '\'Reconciled\' must be true or false, but got "maybe"'],
		[{ notes: { a: 1 } }, "'Notes' must be text, but got an object"],
		[{ role: 'ccAsset' }, '\'Role\' must be one of defaultAsset, savingAsset, but got "ccAsset"'],
		[{ bookDate: 5 }, '\'Book Date\' must be a date, but got "5"'],
		[
			{ bill: { __rl: true, mode: 'id', value: 'Rent' } },
			"The ID in 'Bill' must be a whole number",
		],
		[{ bill: { __rl: true, mode: 'name', value: 'Rent' } }, "'Bill' must be given by ID"],
	])('names the field when %j cannot be sent', (values, message) => {
		expect(() => create(values as IDataObject)).toThrow(message);
	});
});

describe('fieldProperties', () => {
	it('lists the parameters in alphabetical order', () => {
		const names = fieldProperties(fields).map((property) => property.displayName);
		expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
		expect(names).toHaveLength(fields.length);
	});

	it('leaves the list of fields itself untouched', () => {
		fieldProperties(fields);
		expect(fields[0].property.name).toBe('notes');
	});
});

describe('fields that are parameters of their own', () => {
	const required = fields.filter((field) => ['amount', 'category'].includes(field.property.name));

	it('are read by name and built like the others', () => {
		const filled = fakeExecute({
			parameters: { amount: '5', category: { __rl: true, mode: 'list', value: '2' } },
		});
		const values = readFieldValues(filled.context, required, 0);
		expect(fieldsToBody(filled.context, values, required, 0, { clearEmpty: false })).toEqual({
			amount: '5',
			category_id: '2',
		});
	});

	it('are reported when they are required and missing', () => {
		const empty = fakeExecute({ parameters: { amount: '5' } });
		const values = readFieldValues(empty.context, required, 0);
		const body = fieldsToBody(empty.context, values, required, 0, { clearEmpty: false });
		expect(() => requireFields(empty.context, body, required, 0)).toThrow("'Category' is required");
		expect(() => requireFields(empty.context, body, required, 0, ' in split 2')).toThrow(
			"'Category' is required in split 2",
		);
	});

	it('count as given when the record was named instead of picked', () => {
		expect(() =>
			requireFields(context, { amount: '1', category_name: 'Food' }, required, 0),
		).not.toThrow();
	});
});
