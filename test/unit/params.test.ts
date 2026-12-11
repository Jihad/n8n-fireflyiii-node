import type { IDataObject } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';

import {
	asAmount,
	asBoolean,
	asDate,
	asDateTime,
	asIdList,
	asOption,
	asRows,
	asTraceId,
	readBoolean,
	readCollection,
	readJsonList,
	readLimit,
	readNumber,
	readOption,
	readRequiredString,
	readString,
} from '../../nodes/FireFlyIII/helpers/params';
import { thrown } from '../support/expect-error';
import { fakeExecute } from '../support/fake-context';

const withParameters = (parameters: IDataObject) => fakeExecute({ parameters }).context;

describe('readString', () => {
	it('returns text as entered and converts numbers and booleans', () => {
		expect(readString(withParameters({ a: ' x ' }), 'a', 0, 'A')).toBe(' x ');
		expect(readString(withParameters({ a: 5 }), 'a', 0, 'A')).toBe('5');
		expect(readString(withParameters({ a: false }), 'a', 0, 'A')).toBe('false');
	});

	it('returns the fallback for a missing value', () => {
		expect(readString(withParameters({}), 'a', 0, 'A')).toBe('');
		expect(readString(withParameters({ a: null }), 'a', 0, 'A', 'x')).toBe('x');
	});

	it('rejects a number that is not one', () => {
		expect(thrown(() => readString(withParameters({ name: NaN }), 'name', 0, 'Name')).message).toBe(
			'\'Name\' must be text, but got "NaN"',
		);
	});

	it('names the field and the item when the value is not text', () => {
		const error = thrown(() => readString(withParameters({ a: { b: 1 } }), 'a', 0, 'Name'));
		expect(error.message).toBe("'Name' must be text, but got an object");
		expect(error.context.itemIndex).toBe(0);
	});
});

describe('readRequiredString', () => {
	it('trims the value', () => {
		expect(readRequiredString(withParameters({ a: ' x ' }), 'a', 0, 'A')).toBe('x');
	});

	it('rejects an empty value', () => {
		expect(
			thrown(() => readRequiredString(withParameters({ a: '  ' }), 'a', 0, 'Name')).message,
		).toBe("'Name' is required");
	});
});

describe('readBoolean', () => {
	it('accepts booleans and their text form', () => {
		expect(readBoolean(withParameters({ a: true }), 'a', 0, 'A')).toBe(true);
		expect(readBoolean(withParameters({ a: 'false' }), 'a', 0, 'A', true)).toBe(false);
		expect(readBoolean(withParameters({}), 'a', 0, 'A', true)).toBe(true);
	});

	it('rejects anything else', () => {
		expect(thrown(() => readBoolean(withParameters({ a: 'yes' }), 'a', 0, 'Force')).message).toBe(
			'\'Force\' must be true or false, but got "yes"',
		);
	});
});

describe('readNumber', () => {
	it('accepts numbers and numeric text', () => {
		expect(readNumber(withParameters({ a: 7 }), 'a', 0, 'A', 1)).toBe(7);
		expect(readNumber(withParameters({ a: ' 7.5 ' }), 'a', 0, 'A', 1)).toBe(7.5);
		expect(readNumber(withParameters({}), 'a', 0, 'A', 1)).toBe(1);
	});

	it('rejects text that is not a number', () => {
		expect(thrown(() => readNumber(withParameters({ a: 'x' }), 'a', 0, 'Order', 1)).message).toBe(
			'\'Order\' must be a number, but got "x"',
		);
	});
});

describe('readOption', () => {
	const allowed = ['asset', 'expense'] as const;

	it('returns an allowed value or the fallback', () => {
		expect(readOption(withParameters({ a: 'expense' }), 'a', 0, 'Type', allowed, 'asset')).toBe(
			'expense',
		);
		expect(readOption(withParameters({}), 'a', 0, 'Type', allowed, 'asset')).toBe('asset');
	});

	it('rejects a value that is not offered', () => {
		const error = thrown(() =>
			readOption(withParameters({ a: 'loan' }), 'a', 0, 'Type', allowed, 'asset'),
		);
		expect(error.message).toBe('\'Type\' must be one of asset, expense, but got "loan"');
	});
});

describe('asOption', () => {
	const allowed = ['asset', 'expense'] as const;
	const context = withParameters({});

	it('returns an allowed value, and nothing when the value is empty', () => {
		expect(asOption(context, 'expense', 0, 'Type', allowed)).toBe('expense');
		for (const empty of [undefined, null, '', ' ']) {
			expect(asOption(context, empty, 0, 'Type', allowed)).toBeUndefined();
		}
	});

	it('rejects a value that is not offered', () => {
		expect(thrown(() => asOption(context, 'loan', 0, 'Type', allowed)).message).toBe(
			'\'Type\' must be one of asset, expense, but got "loan"',
		);
		expect(thrown(() => asOption(context, ['asset'], 0, 'Type', allowed)).message).toBe(
			"'Type' must be one of asset, expense, but got a list",
		);
	});
});

describe('readCollection', () => {
	it('returns the keys the user added', () => {
		expect(readCollection(withParameters({ options: { a: 1 } }), 'options', 0)).toEqual({ a: 1 });
	});

	it('returns an empty object when nothing was added or the value is not an object', () => {
		expect(readCollection(withParameters({}), 'options', 0)).toEqual({});
		expect(readCollection(withParameters({ options: 'x' }), 'options', 0)).toEqual({});
		expect(readCollection(withParameters({ options: [1] }), 'options', 0)).toEqual({});
	});
});

describe('readLimit', () => {
	it('returns nothing when Return All is on', () => {
		expect(readLimit(withParameters({ returnAll: true, limit: 5 }), 0)).toBeUndefined();
	});

	it('returns the limit, 50 by default', () => {
		expect(readLimit(withParameters({ returnAll: false, limit: 5 }), 0)).toBe(5);
		expect(readLimit(withParameters({}), 0)).toBe(50);
	});

	it('treats text that is only spaces as nothing entered', () => {
		const blank = withParameters({ limit: '   ', order: ' ', force: ' ', mode: '  ' });
		expect(readLimit(blank, 0)).toBe(50);
		expect(readNumber(blank, 'order', 0, 'Order', 7)).toBe(7);
		expect(readBoolean(blank, 'force', 0, 'Force', true)).toBe(true);
		expect(readOption(blank, 'mode', 0, 'Mode', ['a', 'b'] as const, 'b')).toBe('b');
	});

	it.each([0, -1, 2.5])('rejects a limit of %j', (limit) => {
		expect(thrown(() => readLimit(withParameters({ limit }), 0)).message).toContain(
			"'Limit' must be a whole number of 1 or more",
		);
	});
});

describe('value coercers', () => {
	const context = fakeExecute({ timezone: 'Europe/Berlin' }).context;

	it('return nothing for an empty value', () => {
		for (const empty of [undefined, null, '', '   ']) {
			expect(asDate(context, empty, 0, 'Date')).toBeUndefined();
			expect(asDateTime(context, empty, 0, 'Date')).toBeUndefined();
			expect(asAmount(context, empty, 0, 'Amount')).toBeUndefined();
			expect(asBoolean(context, empty, 0, 'Force')).toBeUndefined();
			expect(asTraceId(context, empty, 0)).toBeUndefined();
		}
	});

	it('format dates in the workflow timezone', () => {
		expect(asDate(context, '2026-12-10T23:30:00Z', 0, 'Date')).toBe('2026-12-11');
		expect(asDateTime(context, '2026-12-10T10:00:00', 0, 'Date')).toBe('2026-12-10T10:00:00+01:00');
	});

	it('reject a value that is not a date', () => {
		const error = thrown(() => asDate(context, 42, 2, 'Start Date'));
		expect(error.message).toBe('\'Start Date\' must be a date, but got "42"');
		expect(error.context.itemIndex).toBe(2);
		expect(thrown(() => asDateTime(context, {}, 0, 'Date')).message).toBe(
			"'Date' must be a date and time, but got an object",
		);
	});

	it('convert amounts and reject what is not a number', () => {
		expect(asAmount(context, 12.5, 0, 'Amount')).toBe('12.5');
		expect(thrown(() => asAmount(context, '12,50', 1, 'Amount')).message).toBe(
			'\'Amount\' must be a number such as 12.50, but got "12,50"',
		);
	});

	it('reads the rows of a list the form builds, and refuses what an expression put in its place', () => {
		const { context } = fakeExecute({});
		const rows = (raw: unknown) => asRows(context, raw, 'row', 0, 'Rows');
		expect(rows(undefined)).toEqual([]);
		expect(rows({})).toEqual([]);
		expect(rows({ row: [{ a: 1 }, { a: 2 }] })).toEqual([{ a: 1 }, { a: 2 }]);
		expect(rows({ row: { a: 1 } })).toEqual([{ a: 1 }]);
		// Taken for an empty list, an update would leave the rows out without a word.
		expect(thrown(() => rows([{ a: 1 }])).message).toBe(
			"'Rows' must be the list the form builds, but got a list",
		);
		expect(thrown(() => rows({ rows: [{ a: 1 }] })).message).toBe(
			"'Rows' must be the list the form builds, but got an object",
		);
		expect(thrown(() => rows('[]')).message).toBe(
			'\'Rows\' must be the list the form builds, but got "[]"',
		);
		expect(thrown(() => rows({ row: ['a'] })).message).toBe(
			"'Rows' must be a list of rows, but got a list",
		);
	});

	it('read a list of IDs from text, a number or a list', () => {
		expect(asIdList(context, undefined, 0, 'Account IDs')).toEqual([]);
		expect(asIdList(context, ' ', 0, 'Account IDs')).toEqual([]);
		expect(asIdList(context, '1, 4,,12 ', 0, 'Account IDs')).toEqual(['1', '4', '12']);
		expect(asIdList(context, 4, 0, 'Account IDs')).toEqual(['4']);
		expect(asIdList(context, [1, ' 4 '], 0, 'Account IDs')).toEqual(['1', '4']);
	});

	// Left out without a word, a wrong entry would widen what the request covers.
	it('reject a list of IDs with an entry that is not one', () => {
		const error = thrown(() => asIdList(context, '1,savings', 3, 'Account IDs'));
		expect(error.message).toBe(
			'\'Account IDs\' must be IDs separated by commas, such as 1,4, but got "savings"',
		);
		expect(error.context.itemIndex).toBe(3);
		for (const wrong of ['1.5', '-2', [1, null], [true], { id: 1 }, 1.5]) {
			expect(() => asIdList(context, wrong, 0, 'Account IDs')).toThrow("'Account IDs' must be IDs");
		}
	});

	// A filter that was filled in and holds no ID must not become no filter.
	it.each([[','], [' , '], [[]], [['', ' ']]])('reject %j, which holds no ID', (nothing) => {
		expect(thrown(() => asIdList(context, nothing, 2, 'Account IDs')).message).toBe(
			"'Account IDs' must hold at least one ID, such as 1,4",
		);
	});

	it('read a switch', () => {
		expect(asBoolean(context, true, 0, 'Force')).toBe(true);
		expect(asBoolean(context, 'false', 0, 'Force')).toBe(false);
		expect(thrown(() => asBoolean(context, 1, 0, 'Force')).message).toBe(
			'\'Force\' must be true or false, but got "1"',
		);
	});

	it('accept only a UUID as trace ID', () => {
		const traceId = '123e4567-e89b-12d3-a456-426614174000';
		expect(asTraceId(context, ` ${traceId} `, 0)).toBe(traceId);
		const error = thrown(() => asTraceId(context, 'abc', 3));
		expect(error.message).toBe('\'Trace ID\' must be a UUID, but got "abc"');
		expect(error.context.itemIndex).toBe(3);
	});
});

describe('readJsonList', () => {
	const list = (value: unknown) =>
		readJsonList(withParameters({ a: value as IDataObject[string] }), 'a', 0, 'A', '[{}]');

	it('reads a list from text, from a list and from one object', () => {
		expect(list('[{ "a": 1 }, { "a": 2 }]')).toEqual([{ a: 1 }, { a: 2 }]);
		expect(list([{ a: 1 }])).toEqual([{ a: 1 }]);
		expect(list({ a: 1 })).toEqual([{ a: 1 }]);
		expect(list('{ "a": 1 }')).toEqual([{ a: 1 }]);
	});

	// An expression that finds nothing gives undefined or null, not an empty text.
	it('is empty when nothing was entered and when an expression found nothing', () => {
		expect(list('')).toEqual([]);
		expect(list('  ')).toEqual([]);
		expect(list(undefined)).toEqual([]);
		expect(list(null)).toEqual([]);
	});

	it('refuses what is not a list of objects, and names the entry', () => {
		expect(thrown(() => list('[')).message).toBe("'A' is not valid JSON");
		expect(thrown(() => list('null')).message).toBe("'A' must be a list of objects, but got null");
		expect(thrown(() => list(5)).message).toBe('\'A\' must be a list of objects, but got "5"');
		expect(thrown(() => list('[{}, "x"]')).message).toBe(
			'\'A\' must be a list of objects, but entry 2 is "x"',
		);
	});
});
