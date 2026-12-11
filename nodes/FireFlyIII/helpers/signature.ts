import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * The `Signature` header Firefly III sends with every webhook message:
 * `t=<unix seconds>,v1=<64 lower-case hex digits>`. The digest is an HMAC
 * SHA3-256, keyed with the secret of the webhook, over the timestamp, a dot and
 * the body exactly as it was sent.
 *
 * The body must be the bytes that arrived. Firefly III writes `/` as `\/` and
 * every character outside ASCII as `\uXXXX`, so a body that was parsed and
 * written again never gives the same digest.
 */

const HEADER_PATTERN = /^t=(\d+),v1=([0-9a-f]{64})$/;

export interface SignatureHeader {
	/** The digits of `t` as they were sent. They are part of what is signed. */
	timestampText: string;
	/** When the message was sent, in seconds since 1970. Each attempt has its own. */
	timestamp: number;
	/** The digest of `v1`: 64 lower-case hex digits. */
	digest: string;
}

/** Reads the header. `undefined` for anything that is not exactly the format above. */
export function parseSignatureHeader(header: unknown): SignatureHeader | undefined {
	if (typeof header !== 'string') return undefined;
	const match = HEADER_PATTERN.exec(header);
	if (match === null) return undefined;
	return { timestampText: match[1], timestamp: Number(match[1]), digest: match[2] };
}

/** The digest Firefly III computes for a body sent at the given time. */
export function computeSignature(secret: string, timestampText: string, rawBody: Buffer): Buffer {
	return createHmac('sha3-256', secret).update(`${timestampText}.`).update(rawBody).digest();
}

/**
 * Whether the header was made with one of the secrets, for this very body. An
 * empty secret never matches: anyone could sign with it.
 */
export function matchesSignature(
	signature: SignatureHeader,
	rawBody: Buffer,
	secrets: string[],
): boolean {
	const received = Buffer.from(signature.digest, 'hex');
	let matched = false;
	for (const secret of secrets) {
		if (secret === '') continue;
		const expected = computeSignature(secret, signature.timestampText, rawBody);
		// Every secret is tried, so the time taken does not tell which one matched.
		if (expected.length === received.length && timingSafeEqual(expected, received)) matched = true;
	}
	return matched;
}

/**
 * Whether the timestamp is at most `maxAgeSeconds` away from now, in either
 * direction. A maximum of 0 turns the check off.
 */
export function isFresh(timestamp: number, maxAgeSeconds: number, nowMs: number): boolean {
	if (maxAgeSeconds <= 0) return true;
	return Math.abs(nowMs / 1000 - timestamp) <= maxAgeSeconds;
}
