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
				order: '',
				tags: '',
				category: { __rl: true, mode: 'name', value: '' },
				currency: '',
			}),
		).toEqual({
			notes: null,
			amount: null,
			book_date: null,
			order: null,
			tags: [],
			category_id: null,
			currency_code: null,
		});
	});

	it('never clears a switch or an option', () => {
		expect(update({ reconciled: '', role: '' })).toEqual({});
	});

	it.each([
		[{ amount: 'twelve' }, 'Amount must be a number such as 12.50, but got "twelve"'],
		[{ order: 1.5 }, 'Order must be a whole number, but got "1.5"'],
		[{ latitude: 'north' }, 'Latitude must be a number, but got "north"'],
		[{ reconciled: 'maybe' }, 'Reconciled must be true or false, but got "maybe"'],
		[{ notes: { a: 1 } }, 'Notes must be text, but got an object'],
		[{ role: 'ccAsset' }, 'Role must be one of defaultAsset, savingAsset, but got "ccAsset"'],
		[{ bookDate: 5 }, 'Book Date must be a date, but got "5"'],
		[{ bill: { __rl: true, mode: 'id', value: 'Rent' } }, 'Bill ID must be a whole number'],
		[{ bill: { __rl: true, mode: 'name', value: 'Rent' } }, 'Bill must be given by ID'],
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
		expect(() => requireFields(empty.context, body, required, 0)).toThrow('Category is required');
		expect(() => requireFields(empty.context, body, required, 0, ' in split 2')).toThrow(
			'Category is required in split 2',
		);
	});

	it('count as given when the record was named instead of picked', () => {
		expect(() =>
			requireFields(context, { amount: '1', category_name: 'Food' }, required, 0),
		).not.toThrow();
	});
});
