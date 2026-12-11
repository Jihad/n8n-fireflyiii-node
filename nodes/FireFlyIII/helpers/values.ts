/**
 * Conversions between what n8n hands a node and what Firefly III accepts.
 * Everything here is a pure function, so it can be tested without n8n.
 */

interface LuxonLike {
	isValid?: boolean;
	toMillis?(): number;
	toISODate(): string | null;
	toISO(options?: { suppressMilliseconds?: boolean }): string | null;
}

interface WallTime {
	year: number;
	month: number;
	day: number;
	hour: number;
	minute: number;
	second: number;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATE_TIME =
	/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MINUTE = 60_000;
const DAY = 86_400_000;

/** Decimal places Firefly III keeps for an amount. */
const AMOUNT_DECIMALS = 12;

function pad(value: number, length = 2): string {
	return String(value).padStart(length, '0');
}

/**
 * A top-level expression such as `{{ $now }}` reaches the node as a Luxon
 * `DateTime`, not as a string. It is recognised by shape so that Luxon does not
 * have to be imported.
 */
function isLuxonLike(value: unknown): value is LuxonLike {
	return (
		typeof value === 'object' &&
		value !== null &&
		typeof (value as LuxonLike).toISODate === 'function' &&
		typeof (value as LuxonLike).toISO === 'function'
	);
}

/** One formatter per zone: building one is slow, and a run converts many dates. */
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timezone: string): Intl.DateTimeFormat {
	const known = formatters.get(timezone);
	if (known !== undefined) return known;
	const build = (zone: string) =>
		new Intl.DateTimeFormat('en-US', {
			timeZone: zone,
			hourCycle: 'h23',
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			second: '2-digit',
		});
	let formatter: Intl.DateTimeFormat;
	try {
		formatter = build(timezone);
	} catch {
		// An unknown zone name must not break a workflow; UTC is the safe reading.
		formatter = build('UTC');
	}
	formatters.set(timezone, formatter);
	return formatter;
}

function wallTimeIn(instant: Date, timezone: string): WallTime {
	const parts = formatterFor(timezone).formatToParts(instant);

	const pick = (type: Intl.DateTimeFormatPartTypes) =>
		Number(parts.find((part) => part.type === type)?.value ?? 0);
	return {
		year: pick('year'),
		month: pick('month'),
		day: pick('day'),
		hour: pick('hour') % 24,
		minute: pick('minute'),
		second: pick('second'),
	};
}

function asUtc(time: WallTime): number {
	return Date.UTC(time.year, time.month - 1, time.day, time.hour, time.minute, time.second);
}

/** Minutes the zone is ahead of UTC at the given instant. */
function offsetMinutesAt(instant: Date, timezone: string): number {
	const wall = asUtc(wallTimeIn(instant, timezone));
	return Math.round((wall - Math.floor(instant.getTime() / 1000) * 1000) / 60_000);
}

function formatOffset(minutes: number): string {
	const sign = minutes < 0 ? '-' : '+';
	const absolute = Math.abs(minutes);
	return `${sign}${pad(Math.floor(absolute / 60))}:${pad(absolute % 60)}`;
}

function formatDate(time: WallTime): string {
	return `${pad(time.year, 4)}-${pad(time.month)}-${pad(time.day)}`;
}

function formatDateTime(time: WallTime, offsetMinutes: number): string {
	return `${formatDate(time)}T${pad(time.hour)}:${pad(time.minute)}:${pad(time.second)}${formatOffset(offsetMinutes)}`;
}

/**
 * The instant a wall-clock time denotes in a zone. Around a daylight-saving
 * change a time can occur twice or not at all: a repeated time takes its first
 * occurrence, and a skipped time moves forward by the length of the gap.
 */
function instantForWallTime(time: WallTime, timezone: string): Date {
	const wall = asUtc(time);
	const before = offsetMinutesAt(new Date(wall - DAY), timezone);
	const after = offsetMinutesAt(new Date(wall + DAY), timezone);
	const matches = [before, after]
		.map((offset) => new Date(wall - offset * MINUTE))
		.filter((instant) => asUtc(wallTimeIn(instant, timezone)) === wall);
	if (matches.length === 0) return new Date(wall - before * MINUTE);
	return matches.reduce((first, next) => (next < first ? next : first));
}

function formatInstant(instant: Date, timezone: string): string {
	return formatDateTime(wallTimeIn(instant, timezone), offsetMinutesAt(instant, timezone));
}

/** Minutes ahead of UTC for `Z`, `+01:00` or `-0500`. */
function parseOffsetMinutes(zone: string): number {
	if (zone.toUpperCase() === 'Z') return 0;
	const digits = zone.slice(1).replace(':', '');
	const minutes = Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4));
	return zone.startsWith('-') ? -minutes : minutes;
}

/** A date such as 30 February would silently roll over into another day. */
function isRealTime(time: WallTime): boolean {
	const check = new Date(asUtc(time));
	return (
		check.getUTCFullYear() === time.year &&
		check.getUTCMonth() + 1 === time.month &&
		check.getUTCDate() === time.day &&
		time.hour <= 23 &&
		time.minute <= 59 &&
		time.second <= 59
	);
}

function parseIso(text: string): { time: WallTime; offsetMinutes?: number } | undefined {
	const match = ISO_DATE_TIME.exec(text);
	if (!match) return undefined;
	const time: WallTime = {
		year: Number(match[1]),
		month: Number(match[2]),
		day: Number(match[3]),
		hour: Number(match[4]),
		minute: Number(match[5]),
		second: Number(match[6] ?? 0),
	};
	if (!isRealTime(time)) return undefined;
	return {
		time,
		offsetMinutes: match[7] === undefined ? undefined : parseOffsetMinutes(match[7]),
	};
}

/** True for a `Date` from any JavaScript realm, where `instanceof` fails. */
export function isDateObject(value: unknown): value is Date {
	return Object.prototype.toString.call(value) === '[object Date]';
}

function isValidDate(value: unknown): value is Date {
	return isDateObject(value) && !Number.isNaN(value.getTime());
}

/** The instant a Luxon `DateTime` stands for, when it can tell. */
function luxonInstant(value: LuxonLike): Date | undefined {
	if (typeof value.toMillis !== 'function') return undefined;
	const instant = new Date(value.toMillis());
	return isValidDate(instant) ? instant : undefined;
}

/**
 * Formats a value for a Firefly III date field (`YYYY-MM-DD`).
 *
 * - A Luxon `DateTime`, a JavaScript `Date` and a string with a UTC offset are
 *   instants: the date is the one they fall on in the workflow timezone. That
 *   way an expression gives the same date wherever its field sits, because n8n
 *   hands a nested `DateTime` over as such a string.
 * - A date-time string without an offset is already wall-clock time, so its
 *   date part is taken as written.
 * - Any other non-empty string is passed through for Firefly III to judge.
 *
 * Returns `undefined` when the value cannot be a date at all.
 */
export function toDateString(value: unknown, timezone: string): string | undefined {
	if (isLuxonLike(value)) {
		if (value.isValid === false) return undefined;
		const instant = luxonInstant(value);
		if (instant !== undefined) return formatDate(wallTimeIn(instant, timezone));
		return value.toISODate() ?? undefined;
	}
	if (isDateObject(value)) {
		return isValidDate(value) ? formatDate(wallTimeIn(value, timezone)) : undefined;
	}
	if (typeof value !== 'string') return undefined;

	const text = value.trim();
	if (text === '') return undefined;
	if (DATE_ONLY.test(text)) return text;

	const parsed = parseIso(text);
	if (!parsed) return text;
	if (parsed.offsetMinutes === undefined) return formatDate(parsed.time);

	const instant = new Date(asUtc(parsed.time) - parsed.offsetMinutes * MINUTE);
	return formatDate(wallTimeIn(instant, timezone));
}

/**
 * Formats a value for a Firefly III date-time field (ISO 8601 with offset).
 *
 * A date-time without an offset is taken as wall-clock time in the workflow
 * timezone and gets that zone's offset, so the result does not depend on the
 * timezone of the Firefly III server. One that has an offset keeps it and is
 * only written in the standard form. A plain `YYYY-MM-DD` is passed through.
 */
export function toDateTimeString(value: unknown, timezone: string): string | undefined {
	if (isLuxonLike(value)) {
		if (value.isValid === false) return undefined;
		return value.toISO({ suppressMilliseconds: true }) ?? undefined;
	}
	if (isDateObject(value)) {
		return isValidDate(value) ? formatInstant(value, timezone) : undefined;
	}
	if (typeof value !== 'string') return undefined;

	const text = value.trim();
	if (text === '') return undefined;
	if (DATE_ONLY.test(text)) return text;

	const parsed = parseIso(text);
	if (!parsed) return text;
	if (parsed.offsetMinutes !== undefined) return formatDateTime(parsed.time, parsed.offsetMinutes);
	return formatInstant(instantForWallTime(parsed.time, timezone), timezone);
}

/**
 * Firefly III takes amounts as strings. Accepts a number or a string and
 * returns `undefined` for anything that is not a plain decimal number.
 */
export function toAmount(value: unknown): string | undefined {
	if (typeof value === 'number') {
		if (!Number.isFinite(value)) return undefined;
		const text = String(value);
		if (!/e/i.test(text)) return text;
		// JavaScript writes numbers below 0.000001 as "5e-7", which Firefly III
		// cannot read. Those are written out; "1e+21" is not an amount.
		if (Math.abs(value) >= 1) return undefined;
		const written = value.toFixed(AMOUNT_DECIMALS).replace(/\.?0+$/, '');
		return Number(written) === 0 ? undefined : written;
	}
	if (typeof value !== 'string') return undefined;
	const text = value.trim();
	return /^-?\d+(\.\d+)?$/.test(text) ? text : undefined;
}

/**
 * Reads a list of IDs, tags or similar from a comma-separated string, a single
 * number, or an array of either. Empty entries are dropped.
 */
export function toList(value: unknown): string[] {
	const entries: unknown[] = Array.isArray(value)
		? value
		: typeof value === 'string'
			? value.split(',')
			: typeof value === 'number'
				? [value]
				: [];
	const list: string[] = [];
	for (const entry of entries) {
		if (typeof entry !== 'string' && !(typeof entry === 'number' && Number.isFinite(entry))) {
			continue;
		}
		const text = String(entry).trim();
		if (text !== '') list.push(text);
	}
	return list;
}

export function isUuid(value: string): boolean {
	return UUID.test(value);
}
