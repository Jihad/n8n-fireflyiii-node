import type { IDataObject } from 'n8n-workflow';

import captured from './webhook-messages.json';

/**
 * Messages Firefly III sent to a listener, byte for byte, each with the
 * `Signature` header it came with and the secret of its webhook. They were
 * captured from servers that ran in Docker for the purpose, with webhooks made
 * through the API; the servers and their secrets are gone. The first two are
 * the captures of the design note of the trigger.
 *
 * The bodies are written as PHP writes JSON: `/` as `\/` and every character
 * outside ASCII as `\uXXXX`. That is part of what is signed, so each body is
 * kept as one text, in a data file, and must not be parsed and written again.
 */
export interface CapturedMessage {
	/** What the message is. */
	about: string;
	/** The version of Firefly III that sent it. */
	version: string;
	/** The secret of the webhook. */
	secret: string;
	/** The `Signature` header of the request. */
	signature: string;
	/** The body of the request. */
	body: string;
}

export const messages: Record<keyof typeof captured, CapturedMessage> = captured;

/** The body of a captured message as an object. */
export function parsed(message: CapturedMessage): IDataObject {
	return JSON.parse(message.body) as IDataObject;
}
