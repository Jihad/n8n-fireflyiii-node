import { NodeOperationError } from 'n8n-workflow';
import type { IDataObject } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';

import {
	asLocatorText,
	asRecordId,
	asRecordReference,
	readLocator,
	readLocatorText,
	readRecordId,
	recordLocator,
} from '../../nodes/FireFlyIII/helpers/locators';
import { fakeExecute } from '../support/fake-context';

describe('recordLocator', () => {
	it('offers From List and By ID', () => {
		const locator = recordLocator({
			displayName: 'Account',
			name: 'accountId',
			searchListMethod: 'searchAccounts',
		});

		expect(locator).toMatchObject({
			displayName: 'Account',
			name: 'accountId',
			type: 'resourceLocator',
			required: true,
			default: { mode: 'list', value: '' },
		});
		expect(locator.modes?.map((mode) => mode.name)).toEqual(['list', 'id']);
		expect(locator.modes?.[0].typeOptions).toEqual({
			searchListMethod: 'searchAccounts',
			searchable: true,
		});
	});

	it('adds By Name only when asked', () => {
		const locator = recordLocator({
			displayName: 'Category',
			name: 'category',
			searchListMethod: 'searchCategories',
			allowName: true,
			required: false,
			description: 'The category',
			displayOptions: { show: { resource: ['transaction'] } },
		});

		expect(locator.modes?.map((mode) => mode.name)).toEqual(['list', 'id', 'name']);
		expect(locator.required).toBe(false);
		expect(locator.description).toBe('The category');
		expect(locator.displayOptions).toEqual({ show: { resource: ['transaction'] } });
	});

	it('takes a currency by code and a tag by name or ID instead of By ID', () => {
		const currency = recordLocator({
			displayName: 'Currency',
			name: 'currency',
			searchListMethod: 'searchCurrencies',
			enterBy: 'code',
		});
		expect(currency.modes?.map((mode) => mode.displayName)).toEqual(['From List', 'By Code']);
		expect(currency.modes?.[1].validation).toBeUndefined();

		const tag = recordLocator({
			displayName: 'Tag',
			name: 'tag',
			searchListMethod: 'searchTags',
			enterBy: 'nameOrId',
		});
		expect(tag.modes?.map((mode) => mode.displayName)).toEqual(['From List', 'By Name or ID']);
	});

	it('accepts only digits in By ID', () => {
		const locator = recordLocator({ displayName: 'Bill', name: 'bill', searchListMethod: 's' });
		const validation = locator.modes?.[1].validation?.[0];
		if (validation === undefined || typeof validation === 'function') {
			throw new Error('Expected By ID to be validated with a pattern');
		}
		const pattern = new RegExp((validation.properties as { regex: string }).regex);
		expect(pattern.test('42')).toBe(true);
		expect(pattern.test('42a')).toBe(false);
		expect(pattern.test('../1')).toBe(false);
		expect(pattern.test('')).toBe(false);
	});

	it('accepts an empty By ID when the picker is optional', () => {
		// n8n checks the pattern on an empty value too, and would mark the field.
		const locator = recordLocator({
			displayName: 'Bill',
			name: 'bill',
			searchListMethod: 's',
			required: false,
		});
		const validation = locator.modes?.[1].validation?.[0];
		if (validation === undefined || typeof validation === 'function') {
			throw new Error('Expected By ID to be validated with a pattern');
		}
		const pattern = new RegExp((validation.properties as { regex: string }).regex);
		expect(pattern.test('')).toBe(true);
		expect(pattern.test('42')).toBe(true);
		expect(pattern.test('42a')).toBe(false);
	});
});

describe('readLocator', () => {
	it('reads the mode and value the editor stores', () => {
		const { context } = fakeExecute({
			parameters: { account: { __rl: true, mode: 'name', value: ' Groceries ' } },
		});
		expect(readLocator(context, 'account', 0, 'Account')).toEqual({
			mode: 'name',
			value: 'Groceries',
		});
	});

	const read = (account: IDataObject | string | number | boolean | null) =>
		readLocator(fakeExecute({ parameters: { account } }).context, 'account', 0, 'Account');

	it('reads a bare string or number as an ID', () => {
		expect(read('7')).toEqual({ mode: 'id', value: '7' });
		expect(read(7)).toEqual({ mode: 'id', value: '7' });
	});

	it('reads a mode and value given without the marker of the editor', () => {
		expect(read({ mode: 'name', value: 'Rent' })).toEqual({ mode: 'name', value: 'Rent' });
	});

	it('reads a missing or blank value as empty', () => {
		expect(readLocator(fakeExecute().context, 'account', 0, 'Account')).toEqual({
			mode: 'id',
			value: '',
		});
		expect(read(null)).toEqual({ mode: 'id', value: '' });
		expect(read({ __rl: true, mode: 'list', value: '  ' })).toEqual({ mode: 'list', value: '' });
	});

	it('says what it got when an expression yields something that is not an ID or a name', () => {
		// A whole record where its ID was meant is the usual cause.
		expect(() => read({ id: '5', name: 'Checking' })).toThrow(
			"'Account' must be an ID or a name, but got an object",
		);
		expect(() => read({ __rl: true, mode: 'id', value: { id: 5 } })).toThrow(
			"'Account' must be an ID or a name, but got an object",
		);
		expect(() => read({ __rl: true, mode: 'id', value: [5] })).toThrow('but got a list');
		expect(() => read({ __rl: true, mode: 'id', value: NaN })).toThrow('but got "NaN"');
		expect(() => read(true)).toThrow('but got "true"');
	});
});

describe('readRecordId', () => {
	const read = (value: IDataObject | string) =>
		readRecordId(fakeExecute({ parameters: { account: value } }).context, 'account', 0, 'Account');

	it('returns a numeric ID from the list or the ID mode', () => {
		expect(read({ __rl: true, mode: 'list', value: '12' })).toBe('12');
		expect(read({ __rl: true, mode: 'id', value: 12 })).toBe('12');
	});

	it('rejects an empty value', () => {
		expect(() => read({ __rl: true, mode: 'list', value: '' })).toThrow("'Account' is required");
	});

	it.each(['../budgets/1', 'abc', '1 2', '1.5'])('rejects %j', (value) => {
		expect(() => read(value)).toThrow(NodeOperationError);
		expect(() => read(value)).toThrow("The ID in 'Account' must be a whole number");
	});
});

describe('pickers inside a collection', () => {
	const { context } = fakeExecute();

	it('asRecordId reads the value itself and is undefined when nothing was entered', () => {
		expect(asRecordId(context, { __rl: true, mode: 'list', value: '12' }, 0, 'Budget')).toBe('12');
		expect(asRecordId(context, 12, 0, 'Budget')).toBe('12');
		expect(asRecordId(context, { __rl: true, mode: 'id', value: '' }, 0, 'Budget')).toBeUndefined();
		expect(asRecordId(context, undefined, 0, 'Budget')).toBeUndefined();
		expect(() => asRecordId(context, 'Food', 0, 'Budget')).toThrow(
			'The ID in \'Budget\' must be a whole number, but got "Food"',
		);
	});

	it('asRecordReference gives a name in By Name mode and an ID otherwise', () => {
		const read = (raw: IDataObject | string) => asRecordReference(context, raw, 0, 'Category');
		expect(read({ __rl: true, mode: 'name', value: ' Groceries ' })).toEqual({ name: 'Groceries' });
		// A name made of digits is still a name in that mode.
		expect(read({ __rl: true, mode: 'name', value: '2026' })).toEqual({ name: '2026' });
		expect(read({ __rl: true, mode: 'list', value: '4' })).toEqual({ id: '4' });
		expect(read('4')).toEqual({ id: '4' });
		expect(read({ __rl: true, mode: 'name', value: '' })).toBeUndefined();
		expect(() => read({ __rl: true, mode: 'id', value: 'Groceries' })).toThrow(
			'The ID in \'Category\' must be a whole number, but got "Groceries"',
		);
	});

	it('asLocatorText returns a code or a tag name unchecked', () => {
		expect(
			asLocatorText(context, { __rl: true, mode: 'code', value: ' EUR ' }, 0, 'Currency'),
		).toBe('EUR');
		expect(asLocatorText(context, '#vacation', 0, 'Tag')).toBe('#vacation');
		expect(asLocatorText(context, '', 0, 'Tag')).toBeUndefined();
	});

	it('readLocatorText requires a value', () => {
		const filled = fakeExecute({
			parameters: { tag: { __rl: true, mode: 'nameOrId', value: 'a/b' } },
		});
		expect(readLocatorText(filled.context, 'tag', 0, 'Tag')).toBe('a/b');
		expect(() => readLocatorText(fakeExecute().context, 'tag', 0, 'Tag')).toThrow(
			"'Tag' is required",
		);
	});
});
