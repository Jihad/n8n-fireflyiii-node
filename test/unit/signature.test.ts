import { describe, expect, it } from 'vitest';

import {
	computeSignature,
	isFresh,
	matchesSignature,
	parseSignatureHeader,
} from '../../nodes/FireFlyIII/helpers/signature';
import type { SignatureHeader } from '../../nodes/FireFlyIII/helpers/signature';
import { messages } from '../support/webhook-messages';
import type { CapturedMessage } from '../support/webhook-messages';

const captured: Array<[string, CapturedMessage]> = [
	['without payload, 6.4.0', messages.nothingOld],
	['without payload, 6.7.17', messages.nothingNew],
	['a transaction, 6.7.17', messages.transactionStored],
	['two splits, 6.7.17', messages.twoSplitsStored],
	['a deleted transaction, 6.7.17', messages.transactionDeleted],
	['a deleted transaction, 6.4.0', messages.transactionDeletedOld],
	['a budget, 6.7.17', messages.budgetStored],
	['a budget limit, 6.4.0', messages.budgetLimitStored],
	['a deleted budget limit, 6.7.17', messages.budgetLimitDeleted],
	['accounts, 6.4.0', messages.accounts],
	['no accounts, 6.7.17', messages.accountsOfDeleted],
];

function headerOf(message: CapturedMessage): SignatureHeader {
	const header = parseSignatureHeader(message.signature);
	if (header === undefined) throw new Error(`Cannot read ${message.signature}`);
	return header;
}

const bytes = (text: string) => Buffer.from(text, 'utf8');

/** The first capture of the design note: Firefly III 6.4.0, a message without payload. */
const { nothingOld } = messages;

describe('parseSignatureHeader', () => {
	it('reads the timestamp and the digest', () => {
		expect(parseSignatureHeader(nothingOld.signature)).toEqual({
			timestampText: '1796998877',
			timestamp: 1796998877,
			digest: '3e0986c38e164f0c50d5db7b20c80eb461e71908c3044f8bca9673317a82671c',
		});
	});

	it('keeps the digits of the timestamp as they were sent', () => {
		const digest = 'a'.repeat(64);
		expect(parseSignatureHeader(`t=0012,v1=${digest}`)).toEqual({
			timestampText: '0012',
			timestamp: 12,
			digest,
		});
	});

	it.each([
		['no header', undefined],
		['an empty header', ''],
		['two headers', [nothingOld.signature, nothingOld.signature]],
		['no v1', 't=1796998877'],
		['no timestamp', `v1=${'a'.repeat(64)}`],
		['an empty timestamp', `t=,v1=${'a'.repeat(64)}`],
		['a timestamp that is not a number', `t=now,v1=${'a'.repeat(64)}`],
		['upper-case hex', nothingOld.signature.toUpperCase().replace('T=', 't=').replace('V1', 'v1')],
		['a digest that is too short', `t=1796998877,v1=${'a'.repeat(63)}`],
		['a digest that is too long', `t=1796998877,v1=${'a'.repeat(65)}`],
		['a digest that is not hex', `t=1796998877,v1=${'g'.repeat(64)}`],
		['another version of the scheme', `t=1796998877,v0=${'a'.repeat(64)}`],
		['the parts in another order', `v1=${'a'.repeat(64)},t=1796998877`],
		['a space after the comma', `t=1796998877, v1=${'a'.repeat(64)}`],
		['something after the digest', `${nothingOld.signature},v1=${'a'.repeat(64)}`],
		['a line break at the end', `${nothingOld.signature}\n`],
	])('refuses %s', (_name, header) => {
		expect(parseSignatureHeader(header)).toBeUndefined();
	});
});

describe('matchesSignature', () => {
	it.each(captured)('accepts what Firefly III really sent: %s', (_name, message) => {
		expect(matchesSignature(headerOf(message), bytes(message.body), [message.secret])).toBe(true);
	});

	it('is an HMAC SHA3-256 over the timestamp, a dot and the body', () => {
		const header = headerOf(nothingOld);
		const digest = computeSignature(
			nothingOld.secret,
			header.timestampText,
			bytes(nothingOld.body),
		);
		expect(digest.toString('hex')).toBe(header.digest);
	});

	it('refuses a body with one byte changed', () => {
		const body = nothingOld.body.replace('"user_id":1', '"user_id":2');
		expect(body).not.toBe(nothingOld.body);
		expect(matchesSignature(headerOf(nothingOld), bytes(body), [nothingOld.secret])).toBe(false);
	});

	it('refuses the body of another message', () => {
		const other = bytes(messages.nothingNew.body);
		expect(matchesSignature(headerOf(nothingOld), other, [nothingOld.secret])).toBe(false);
	});

	it('refuses a timestamp that was changed', () => {
		const header = headerOf(nothingOld);
		const later = { ...header, timestampText: '1796998878', timestamp: 1796998878 };
		expect(matchesSignature(later, bytes(nothingOld.body), [nothingOld.secret])).toBe(false);
	});

	it('refuses a timestamp written another way', () => {
		const header = { ...headerOf(nothingOld), timestampText: '01796998877' };
		expect(matchesSignature(header, bytes(nothingOld.body), [nothingOld.secret])).toBe(false);
	});

	it('refuses a digest that was changed', () => {
		const header = headerOf(nothingOld);
		const digest = header.digest.replace(/^3/, '4');
		expect(
			matchesSignature({ ...header, digest }, bytes(nothingOld.body), [nothingOld.secret]),
		).toBe(false);
	});

	it('refuses another secret, and the secret of another webhook', () => {
		const header = headerOf(nothingOld);
		const body = bytes(nothingOld.body);
		expect(matchesSignature(header, body, ['AXcCrr0FaveGD3ClruV9EYLo'])).toBe(false);
		expect(matchesSignature(header, body, [messages.nothingNew.secret])).toBe(false);
	});

	it('refuses everything when there is no secret', () => {
		expect(matchesSignature(headerOf(nothingOld), bytes(nothingOld.body), [])).toBe(false);
	});

	it('accepts any one of several secrets', () => {
		const secrets = [messages.nothingNew.secret, nothingOld.secret];
		expect(matchesSignature(headerOf(nothingOld), bytes(nothingOld.body), secrets)).toBe(true);
		expect(matchesSignature(headerOf(nothingOld), bytes(nothingOld.body), secrets.reverse())).toBe(
			true,
		);
	});

	it('never matches an empty secret, which anyone could sign with', () => {
		const body = bytes(nothingOld.body);
		const digest = computeSignature('', '1796998877', body).toString('hex');
		const header = { timestampText: '1796998877', timestamp: 1796998877, digest };
		expect(matchesSignature(header, body, [''])).toBe(false);
	});

	it('refuses the body once it was parsed and written again', () => {
		// Firefly III writes "/" as "\/" and "é" as "é". JavaScript does not.
		const message = messages.transactionStored;
		const rewritten = JSON.stringify(JSON.parse(message.body));
		expect(rewritten).not.toBe(message.body);
		expect(matchesSignature(headerOf(message), bytes(rewritten), [message.secret])).toBe(false);
	});
});

describe('isFresh', () => {
	const sentAt = 1796998877;
	const at = (secondsLater: number) => (sentAt + secondsLater) * 1000;

	it('accepts a message up to the maximum age', () => {
		expect(isFresh(sentAt, 300, at(0))).toBe(true);
		expect(isFresh(sentAt, 300, at(299))).toBe(true);
		expect(isFresh(sentAt, 300, at(300))).toBe(true);
	});

	it('refuses an older one', () => {
		expect(isFresh(sentAt, 300, at(301))).toBe(false);
		expect(isFresh(sentAt, 300, at(86_400))).toBe(false);
	});

	it('allows the same distance into the future, for a clock that runs ahead', () => {
		expect(isFresh(sentAt, 300, at(-300))).toBe(true);
		expect(isFresh(sentAt, 300, at(-301))).toBe(false);
	});

	it('is turned off by a maximum of 0', () => {
		expect(isFresh(sentAt, 0, at(10 * 365 * 86_400))).toBe(true);
		expect(isFresh(sentAt, 0, at(-86_400))).toBe(true);
	});

	it('refuses a timestamp too large to be a time', () => {
		const header = parseSignatureHeader(`t=${'9'.repeat(400)},v1=${'a'.repeat(64)}`);
		expect(header?.timestamp).toBe(Infinity);
		expect(isFresh(Infinity, 300, at(0))).toBe(false);
	});
});
