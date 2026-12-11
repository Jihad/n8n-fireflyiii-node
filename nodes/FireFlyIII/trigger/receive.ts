import type { IDataObject, IWebhookFunctions, IWebhookResponseData } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { isPlainObject } from '../helpers/params';
import { isFresh, matchesSignature, parseSignatureHeader } from '../helpers/signature';
import { isTestListener, storedWebhooks } from './lifecycle';
import { shapeMessage } from './output';
import { readOptions } from './settings';

/**
 * Receives one message of Firefly III and starts the workflow with it, once
 * its signature is checked. There is no switch for that check: the node made
 * the webhook and keeps its secret, so a signature that does not match means
 * the request was altered on the way, or did not come from Firefly III.
 *
 * A request that is refused gets 401 and starts nothing. Firefly III records
 * the answer with the message and sends it again on a later event, three
 * times in all.
 */

const REFUSED = 'Signature check failed';
const TOO_OLD = 'Signature too old';

function refuse(context: IWebhookFunctions, status: number, reason: string): IWebhookResponseData {
	context.getResponseObject().status(status).send(reason).end();
	return { noWebhookResponse: true };
}

/** The body as it arrived. n8n reads it before the node runs; older versions leave that to the node. */
async function readRawBody(context: IWebhookFunctions): Promise<Buffer | undefined> {
	const request = context.getRequestObject();
	if (!Buffer.isBuffer(request.rawBody) && typeof request.readRawBody === 'function') {
		await request.readRawBody();
	}
	return Buffer.isBuffer(request.rawBody) ? request.rawBody : undefined;
}

function parseMessage(rawBody: Buffer): IDataObject | undefined {
	try {
		const parsed: unknown = JSON.parse(rawBody.toString('utf8'));
		return isPlainObject(parsed) ? parsed : undefined;
	} catch {
		return undefined;
	}
}

export async function receive(this: IWebhookFunctions): Promise<IWebhookResponseData> {
	const signature = parseSignatureHeader(this.getHeaderData().signature);
	if (signature === undefined) return refuse(this, 401, REFUSED);

	const rawBody = await readRawBody(this);
	if (rawBody === undefined) {
		throw new NodeOperationError(
			this.getNode(),
			'n8n did not hand over the body of the request as it arrived',
			{
				description:
					'The signature of a Firefly III message is made over the exact bytes of its body, so the message cannot be checked and was not accepted.',
			},
		);
	}

	// Only the secret of the webhook that sends to the address the request came
	// to: the production webhook and the one of "Listen for test event" each
	// have their own, and a message for one is refused at the other.
	const forTest = isTestListener(this);
	const secrets = Object.values(storedWebhooks(this.getWorkflowStaticData('node')))
		.filter((webhook) => (webhook.test === true) === forTest)
		.map((webhook) => webhook.secret);
	if (!matchesSignature(signature, rawBody, secrets)) return refuse(this, 401, REFUSED);

	// Read only now: nothing a request can reach before it has proven where it comes from.
	const options = readOptions(this);
	if (!isFresh(signature.timestamp, options.maxSignatureAge, Date.now())) {
		return refuse(this, 401, TOO_OLD);
	}

	// The message is read from the bytes that were signed, not from what n8n parsed.
	const message = parseMessage(rawBody);
	if (message === undefined) return refuse(this, 400, 'Body is not a Firefly III message');

	return { workflowData: [this.helpers.returnJsonArray(shapeMessage(message, options))] };
}
