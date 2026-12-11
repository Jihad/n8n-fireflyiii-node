import { describe, expect, it } from 'vitest';

import {
	isUuid,
	toAmount,
	toDateString,
	toDateTimeString,
	toList,
} from '../../nodes/FireFlyIII/helpers/values';
import { DateTime } from '../support/luxon.mjs';
import { fromOtherRealm } from '../support/realm.mjs';

const NEW_YORK = 'America/New_York';
const BERLIN = 'Europe/Berlin';

describe('toDateString', () => {
	it('passes a plain date through', () => {
		expect(toDateString('2026-01-31', NEW_YORK)).toBe('2026-01-31');
		expect(toDateString(' 2026-01-31 ', NEW_YORK)).toBe('2026-01-31');
	});

	it('reads a Luxon DateTime in the workflow timezone, as {{ $now }} and {{ $today }} are', () => {
		const now = DateTime.fromISO('2026-12-10T23:30:00', { zone: NEW_YORK });
		expect(toDateString(now, NEW_YORK)).toBe('2026-12-10');
		expect(toDateString(now.startOf('day'), NEW_YORK)).toBe('2026-12-10');
		// The same instant held in another zone is still the same day.
		expect(toDateString(now.toUTC(), NEW_YORK)).toBe('2026-12-10');
		expect(toDateString(now, 'UTC')).toBe('2026-12-11');
	});

	it('gives the same date for a DateTime and for the text n8n makes of it when nested', () => {
		const now = DateTime.fromISO('2026-12-10T23:30:00', { zone: NEW_YORK });
		for (const zone of ['UTC', NEW_YORK, BERLIN, 'Pacific/Auckland']) {
			expect(toDateString(now, zone), zone).toBe(toDateString(now.toISO(), zone));
		}
	});

	it('reads a Date made in another JavaScript realm', () => {
		const foreign = fromOtherRealm('new Date("2026-12-11T02:00:00Z")');
		expect(foreign instanceof Date).toBe(false);
		expect(toDateString(foreign, NEW_YORK)).toBe('2026-12-10');
		expect(toDateTimeString(foreign, NEW_YORK)).toBe('2026-12-10T21:00:00-05:00');
	});

	it('reads a JavaScript Date in the workflow timezone', () => {
		const instant = new Date('2026-12-11T02:00:00Z');
		expect(toDateString(instant, NEW_YORK)).toBe('2026-12-10');
		expect(toDateString(instant, 'UTC')).toBe('2026-12-11');
	});

	it('reads a string with an offset in the workflow timezone', () => {
		expect(toDateString('2026-12-11T02:00:00Z', NEW_YORK)).toBe('2026-12-10');
		expect(toDateString('2026-12-10T23:30:00-05:00', 'UTC')).toBe('2026-12-11');
		expect(toDateString('2026-12-10T10:00:00.000+01:00', BERLIN)).toBe('2026-12-10');
	});

	it('reads an offset written without a colon or after a space', () => {
		expect(toDateString('2026-12-10T23:30:00-0500', 'UTC')).toBe('2026-12-11');
		expect(toDateString('2026-12-10T23:30:00 -05:00', 'UTC')).toBe('2026-12-11');
		expect(toDateString('2026-12-10 23:30:00 -05:00', 'UTC')).toBe('2026-12-11');
		expect(toDateString('2026-12-10 23:30:00 +01:00', NEW_YORK)).toBe('2026-12-10');
	});

	it('does not turn a date that does not exist into another day', () => {
		expect(toDateString('2026-02-30T10:00:00', 'UTC')).toBe('2026-02-30T10:00:00');
		expect(toDateString('2026-02-30T10:00:00Z', 'UTC')).toBe('2026-02-30T10:00:00Z');
		expect(toDateTimeString('2026-13-01T10:00:00', 'UTC')).toBe('2026-13-01T10:00:00');
		expect(toDateTimeString('2026-12-10T25:00:00', 'UTC')).toBe('2026-12-10T25:00:00');
	});

	it('takes the date part of a date-time without an offset as written', () => {
		expect(toDateString('2026-12-10T23:59:59', 'Pacific/Auckland')).toBe('2026-12-10');
		expect(toDateString('2026-12-10 08:00:00', NEW_YORK)).toBe('2026-12-10');
	});

	it('passes other text through for Firefly III to judge', () => {
		expect(toDateString('next monday', 'UTC')).toBe('next monday');
	});

	it('returns nothing for values that cannot be a date', () => {
		expect(toDateString('', 'UTC')).toBeUndefined();
		expect(toDateString('   ', 'UTC')).toBeUndefined();
		expect(toDateString(1765324800000, 'UTC')).toBeUndefined();
		expect(toDateString(null, 'UTC')).toBeUndefined();
		expect(toDateString({}, 'UTC')).toBeUndefined();
		expect(toDateString(new Date('nope'), 'UTC')).toBeUndefined();
		expect(toDateString(DateTime.invalid('test'), 'UTC')).toBeUndefined();
	});

	it('falls back to UTC for an unknown timezone', () => {
		expect(toDateString(new Date('2026-12-11T02:00:00Z'), 'Not/AZone')).toBe('2026-12-11');
	});
});

describe('toDateTimeString', () => {
	it('keeps the zone of a Luxon DateTime', () => {
		const now = DateTime.fromISO('2026-12-10T23:30:00', { zone: NEW_YORK });
		expect(toDateTimeString(now, 'UTC')).toBe('2026-12-10T23:30:00-05:00');
	});

	it('writes a JavaScript Date with the workflow offset', () => {
		const instant = new Date('2026-12-11T02:00:00Z');
		expect(toDateTimeString(instant, NEW_YORK)).toBe('2026-12-10T21:00:00-05:00');
		expect(toDateTimeString(instant, 'UTC')).toBe('2026-12-11T02:00:00+00:00');
		expect(toDateTimeString(instant, 'Asia/Kolkata')).toBe('2026-12-11T07:30:00+05:30');
	});

	it('adds the workflow offset to a date-time without one', () => {
		expect(toDateTimeString('2026-12-10T10:00:00', BERLIN)).toBe('2026-12-10T10:00:00+01:00');
		expect(toDateTimeString('2026-07-01T10:00:00', BERLIN)).toBe('2026-07-01T10:00:00+02:00');
		expect(toDateTimeString('2026-12-10 10:00', 'UTC')).toBe('2026-12-10T10:00:00+00:00');
	});

	it('uses the offset in force on that day around a clock change', () => {
		expect(toDateTimeString('2026-03-07T12:00:00', NEW_YORK)).toBe('2026-03-07T12:00:00-05:00');
		expect(toDateTimeString('2026-03-08T12:00:00', NEW_YORK)).toBe('2026-03-08T12:00:00-04:00');
	});

	it('keeps the offset of a value that has one, written in the standard form', () => {
		expect(toDateTimeString('2026-12-10T10:00:00.000+01:00', 'UTC')).toBe(
			'2026-12-10T10:00:00+01:00',
		);
		expect(toDateTimeString('2026-12-10T10:00:00Z', BERLIN)).toBe('2026-12-10T10:00:00+00:00');
		expect(toDateTimeString('2026-12-10 23:30:00 -0500', BERLIN)).toBe('2026-12-10T23:30:00-05:00');
	});

	it('passes a plain date through', () => {
		expect(toDateTimeString('2026-12-10', BERLIN)).toBe('2026-12-10');
	});

	it.each([
		// The clocks skip this time; it moves forward by the length of the gap.
		['2026-03-08T02:30:00', NEW_YORK, '2026-03-08T03:30:00-04:00'],
		['2026-03-29T02:30:00', BERLIN, '2026-03-29T03:30:00+02:00'],
		// Midnight does not exist on this day in Chile. It must not become the day before.
		['2026-09-06T00:00:00', 'America/Santiago', '2026-09-06T01:00:00-03:00'],
		// A half-hour change.
		['2026-10-04T02:15:00', 'Australia/Lord_Howe', '2026-10-04T02:45:00+11:00'],
		// This time occurs twice; the first occurrence is meant.
		['2026-11-01T01:30:00', NEW_YORK, '2026-11-01T01:30:00-04:00'],
		['2026-10-25T02:30:00', BERLIN, '2026-10-25T02:30:00+02:00'],
	])('reads %s in %s as %s', (text, zone, expected) => {
		expect(toDateTimeString(text, zone)).toBe(expected);
	});

	it.each([NEW_YORK, BERLIN, 'America/Santiago', 'Australia/Lord_Howe', 'Asia/Kathmandu'])(
		'finds the right instant for every half hour of 2026 in %s',
		(zone) => {
			const firstSeen = new Map<string, number>();
			const mismatches: string[] = [];
			const end = Date.UTC(2027, 0, 1);
			for (let instant = Date.UTC(2026, 0, 1); instant < end; instant += 30 * 60_000) {
				const wall = DateTime.fromMillis(instant, { zone }).toFormat("yyyy-MM-dd'T'HH:mm:ss");
				// A time that occurs twice stands for its first occurrence.
				if (!firstSeen.has(wall)) firstSeen.set(wall, instant);
				const result = toDateTimeString(wall, zone) ?? '';
				if (!result.startsWith(wall) || Date.parse(result) !== firstSeen.get(wall)) {
					mismatches.push(`${wall} -> ${result}`);
				}
			}
			expect(mismatches).toEqual([]);
		},
	);

	it('returns nothing for values that cannot be a date', () => {
		expect(toDateTimeString('', 'UTC')).toBeUndefined();
		expect(toDateTimeString(42, 'UTC')).toBeUndefined();
		expect(toDateTimeString(new Date('nope'), 'UTC')).toBeUndefined();
	});
});

describe('toAmount', () => {
	it('turns numbers and numeric text into strings', () => {
		expect(toAmount(12.5)).toBe('12.5');
		expect(toAmount(0)).toBe('0');
		expect(toAmount('12.50')).toBe('12.50');
		expect(toAmount(' 7 ')).toBe('7');
		expect(toAmount('-3.2')).toBe('-3.2');
	});

	it('writes out a small number that JavaScript would print with an exponent', () => {
		expect(String(0.0000005)).toBe('5e-7');
		expect(toAmount(0.0000005)).toBe('0.0000005');
		expect(toAmount(-1.5e-7)).toBe('-0.00000015');
		expect(toAmount(1e-12)).toBe('0.000000000001');
	});

	it('rejects a number too small for Firefly III to keep, instead of sending zero', () => {
		expect(toAmount(1e-13)).toBeUndefined();
	});

	it.each(['12,50', '1e5', 'abc', '', '1.', NaN, Infinity, 1e21, null, undefined, {}, true])(
		'rejects %j',
		(value) => {
			expect(toAmount(value)).toBeUndefined();
		},
	);
});

describe('toList', () => {
	it('splits comma-separated text', () => {
		expect(toList('1, 2,,3 ')).toEqual(['1', '2', '3']);
	});

	it('accepts a single number and arrays', () => {
		expect(toList(5)).toEqual(['5']);
		expect(toList([1, '2', ' ', null, { a: 1 }])).toEqual(['1', '2']);
		expect(toList([1, NaN, Infinity])).toEqual(['1']);
	});

	it('returns an empty list for anything else', () => {
		expect(toList(undefined)).toEqual([]);
		expect(toList({})).toEqual([]);
		expect(toList('')).toEqual([]);
	});
});

describe('isUuid', () => {
	it('recognises a UUID', () => {
		expect(isUuid('123e4567-e89b-12d3-a456-426614174000')).toBe(true);
		expect(isUuid('123E4567-E89B-12D3-A456-426614174000')).toBe(true);
	});

	it('rejects anything else', () => {
		expect(isUuid('abc')).toBe(false);
		expect(isUuid('123e4567e89b12d3a456426614174000')).toBe(false);
		expect(isUuid('')).toBe(false);
	});
});
