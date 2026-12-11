import { describe, expect, it } from 'vitest';

import {
	EARLIEST_DATE,
	LATEST_DATE,
	asQueryDate,
	closeRange,
	isAfter,
	readDateRange,
} from '../../nodes/FireFlyIII/helpers/ranges';
import { thrown } from '../support/expect-error';
import { fakeExecute } from '../support/fake-context';
import { DateTime } from '../support/luxon.mjs';

const { context } = fakeExecute({ timezone: 'America/New_York' });

describe('readDateRange', () => {
	it('reads Start Date and End Date as plain dates in the workflow timezone', () => {
		// 02:00 UTC is still the day before in New York.
		const range = readDateRange(
			context,
			{ startDate: DateTime.fromISO('2026-03-01T02:00:00.000Z'), endDate: '2026-03-31T10:00:00' },
			0,
		);
		expect(range).toEqual({ start: '2026-02-28', end: '2026-03-31' });
	});

	it('leaves out a date that was not given or was left empty', () => {
		expect(readDateRange(context, {}, 0)).toEqual({ start: undefined, end: undefined });
		expect(readDateRange(context, { startDate: '', endDate: '2026-03-31' }, 0)).toEqual({
			start: undefined,
			end: '2026-03-31',
		});
	});

	it('accepts a range of one day', () => {
		const day = { startDate: '2026-03-01', endDate: '2026-03-01' };
		expect(readDateRange(context, day, 0)).toEqual({ start: '2026-03-01', end: '2026-03-01' });
	});

	it('refuses a start after the end, and names the item', () => {
		const error = thrown(() =>
			readDateRange(context, { startDate: '2026-03-02', endDate: '2026-03-01' }, 4),
		);
		expect(error.message).toBe("'Start Date' must not be after 'End Date'");
		expect(error.context.itemIndex).toBe(4);
	});

	it('refuses a value that cannot be a date', () => {
		expect(thrown(() => readDateRange(context, { endDate: 5 }, 0)).message).toBe(
			'\'End Date\' must be a date, but got "5"',
		);
	});

	// In a query, Firefly III does not refuse such text: budgets report nothing
	// spent and the limits of a budget come back empty (6.4.0 and 6.7.17).
	it.each(['last month', '03/01/2026', '2026-3-1'])('refuses %j, which is not a date', (text) => {
		const error = thrown(() => readDateRange(context, { startDate: text }, 2));
		expect(error.message).toBe(`'Start Date' must be a date, but got "${text}"`);
		expect(error.context.itemIndex).toBe(2);
	});
});

describe('asQueryDate', () => {
	it('gives the date of anything that is one', () => {
		expect(asQueryDate(context, '2026-03-01', 0, 'Date')).toBe('2026-03-01');
		expect(asQueryDate(context, '2026-03-01T23:30:00', 0, 'Date')).toBe('2026-03-01');
		expect(asQueryDate(context, DateTime.fromISO('2026-03-01T02:00:00.000Z'), 0, 'Date')).toBe(
			'2026-02-28',
		);
		expect(asQueryDate(context, '', 0, 'Date')).toBeUndefined();
		expect(asQueryDate(context, undefined, 0, 'Date')).toBeUndefined();
	});

	it('refuses text that is not a date, which a body would leave to Firefly III', () => {
		expect(thrown(() => asQueryDate(context, 'tomorrow', 0, 'Balance Date')).message).toBe(
			'\'Balance Date\' must be a date, but got "tomorrow"',
		);
	});
});

describe('isAfter', () => {
	it('compares two dates', () => {
		expect(isAfter('2026-03-02', '2026-03-01')).toBe(true);
		expect(isAfter('2026-03-01', '2026-03-01')).toBe(false);
		expect(isAfter('2025-12-31', '2026-01-01')).toBe(false);
	});

	it('does not judge a missing date, or text that is not a date', () => {
		expect(isAfter(undefined, '2026-03-01')).toBe(false);
		expect(isAfter('2026-03-01', undefined)).toBe(false);
		expect(isAfter('tomorrow', '2026-03-01')).toBe(false);
	});
});

describe('closeRange', () => {
	it('fills in the end that is missing with the furthest date Firefly III accepts', () => {
		expect(closeRange({})).toEqual({ start: EARLIEST_DATE, end: LATEST_DATE });
		expect(closeRange({ start: '2026-03-01' })).toEqual({ start: '2026-03-01', end: LATEST_DATE });
		expect(closeRange({ end: '2026-03-31' })).toEqual({ start: EARLIEST_DATE, end: '2026-03-31' });
	});

	// With the furthest date on the other side the range would be turned around.
	it('makes an end beyond those dates both ends of the range', () => {
		expect(closeRange({ start: '2040-01-01' })).toEqual({
			start: '2040-01-01',
			end: '2040-01-01 23:59:59',
		});
		expect(closeRange({ end: '1965-05-05' })).toEqual({
			start: '1965-05-05',
			end: '1965-05-05 23:59:59',
		});
	});

	it('keeps a range that has both ends', () => {
		const range = { start: '2026-03-01', end: '2026-03-31' };
		expect(closeRange(range)).toEqual(range);
	});

	it('gives a range of one day an end that lies after its start', () => {
		expect(closeRange({ start: '2026-03-01', end: '2026-03-01' })).toEqual({
			start: '2026-03-01',
			end: '2026-03-01 23:59:59',
		});
	});
});
