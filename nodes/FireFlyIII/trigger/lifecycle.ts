import type { IDataObject, IHookFunctions, IWebhookFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { isPlainObject } from '../helpers/params';
import { apiRequest, apiRequestAllItems, apiRequestNoContent } from '../transport';
import { readEvents, readPayload } from './settings';
import type { TriggerEvent, TriggerPayload } from './settings';

/**
 * The webhook the trigger keeps in Firefly III: created when the workflow is
 * activated, deleted when it is deactivated.
 *
 * What the node knows about it is in the static data of the workflow, by the
 * address the webhook sends to. A workflow has two addresses, one for
 * production and one for "Listen for test event", and n8n runs the same three
 * methods for each. With one entry for both, listening for a test event on an
 * active workflow would drop the production webhook's secret.
 *
 * There is one entry of each kind at most. The entry of an address the
 * workflow had before goes when a new one is written: its secret must not
 * stay valid for the messages this node accepts.
 */

/** The only way Firefly III delivers a message. */
const DELIVERY = 'JSON';

/** Firefly III takes a title of up to 255 characters. */
const MAX_TITLE_LENGTH = 255;

export interface StoredWebhook {
	/** The ID of the webhook in Firefly III. */
	id: string;
	/** What Firefly III signs the messages of this webhook with. Never leaves the static data. */
	secret: string;
	/** Set on the webhook of "Listen for test event". */
	test?: true;
}

/**
 * Whether n8n is listening for a test event. It creates the webhook of the
 * test address in this mode and hands its messages over in this mode, and it
 * uses other modes for the production address (`trigger` and `webhook`). Seen
 * in n8n 1.85.0 and in the newest version. `delete` cannot ask this: it runs
 * in the mode `internal` for both addresses.
 */
export function isTestListener(context: IHookFunctions | IWebhookFunctions): boolean {
	return context.getMode() === 'manual';
}

function isStoredWebhook(value: unknown): value is IDataObject & StoredWebhook {
	return (
		isPlainObject(value) &&
		typeof value.id === 'string' &&
		value.id !== '' &&
		typeof value.secret === 'string' &&
		value.secret !== ''
	);
}

/** The entries of the static data that are complete, by the address of their webhook. */
export function storedWebhooks(staticData: IDataObject): Record<string, StoredWebhook> {
	const stored: Record<string, StoredWebhook> = {};
	if (!isPlainObject(staticData.webhooks)) return stored;
	for (const [url, entry] of Object.entries(staticData.webhooks)) {
		if (!isStoredWebhook(entry)) continue;
		stored[url] = { id: entry.id, secret: entry.secret };
		if (entry.test === true) stored[url].test = true;
	}
	return stored;
}

/**
 * Writes the entry of one address, or removes it. A new entry takes the place
 * of every other entry of its kind. The list is replaced as a whole, which is
 * the change n8n is sure to notice and save.
 */
function store(staticData: IDataObject, url: string, entry: StoredWebhook | undefined): void {
	const next: IDataObject = {};
	for (const [key, value] of Object.entries(storedWebhooks(staticData))) {
		if (key === url) continue;
		if (entry !== undefined && value.test === entry.test) continue;
		next[key] = { ...value };
	}
	if (entry !== undefined) next[url] = { ...entry };
	staticData.webhooks = next;
}

function webhookUrl(context: IHookFunctions): string {
	const url = context.getNodeWebhookUrl('default');
	if (typeof url !== 'string' || url === '') {
		throw new NodeOperationError(context.getNode(), 'n8n gave the trigger no webhook address');
	}
	return url;
}

/** The start of a text. By character, not by UTF-16 unit: half an emoji is not valid text. */
function cut(text: string, length: number): string {
	return Array.from(text).slice(0, Math.max(length, 0)).join('').trim();
}

/**
 * The title of the webhook in Firefly III, which must be unique there. The
 * test webhook says so, and so never takes the title of the production one.
 *
 * When the title would be too long, the name of the workflow is cut first:
 * the ID of the workflow and the name of the node are what tells two webhooks
 * apart, the name of the node for two triggers in one workflow.
 */
export function webhookTitle(context: IHookFunctions): string {
	const workflow = context.getWorkflow();
	const start = 'n8n: ';
	const separator = ' / ';
	const end = ` (${workflow.id ?? 'unsaved'}${isTestListener(context) ? ', test' : ''})`;
	const room = MAX_TITLE_LENGTH - Array.from(start + end).length;
	const node = cut(context.getNode().name, room);
	const workflowName = cut(
		workflow.name ?? 'Workflow',
		room - Array.from(node).length - separator.length,
	);
	return `${start}${workflowName === '' ? node : `${workflowName}${separator}${node}`}${end}`;
}

interface WebhookRecord {
	id: string;
	url: unknown;
	title: unknown;
	active: unknown;
	secret: unknown;
	triggers: unknown;
	responses: unknown;
	deliveries: unknown;
}

function toWebhookRecord(record: unknown): WebhookRecord | undefined {
	if (!isPlainObject(record)) return undefined;
	const attributes = isPlainObject(record.attributes) ? record.attributes : {};
	if (typeof record.id !== 'string' && typeof record.id !== 'number') return undefined;
	return {
		id: String(record.id),
		url: attributes.url,
		title: attributes.title,
		active: attributes.active,
		secret: attributes.secret,
		triggers: attributes.triggers,
		responses: attributes.responses,
		deliveries: attributes.deliveries,
	};
}

/**
 * Every webhook of the user. The list is read instead of one webhook because
 * newer versions answer 401 to the ID of a webhook that is gone, which looks
 * like a token that was revoked.
 */
async function listWebhooks(context: IHookFunctions): Promise<WebhookRecord[]> {
	const records = await apiRequestAllItems(context, { method: 'GET', path: ['webhooks'] });
	const webhooks: WebhookRecord[] = [];
	for (const record of records) {
		const webhook = toWebhookRecord(record);
		if (webhook !== undefined) webhooks.push(webhook);
	}
	return webhooks;
}

function sameNames(stored: unknown, wanted: string[]): boolean {
	if (!Array.isArray(stored)) return false;
	const names = stored.map((entry: unknown) => String(entry));
	return names.length === wanted.length && wanted.every((name) => names.includes(name));
}

interface WebhookBody extends IDataObject {
	title: string;
	url: string;
	active: true;
	triggers: TriggerEvent[];
	responses: TriggerPayload[];
	deliveries: string[];
}

/**
 * The webhook as the parameters of the node describe it. Create and update
 * send the same: an update needs the three lists every time, and a webhook
 * created without `active` never sends anything.
 */
function webhookBody(context: IHookFunctions, url: string): WebhookBody {
	const triggers = readEvents(context);
	const responses = [readPayload(context, triggers)];
	return {
		title: webhookTitle(context),
		url,
		active: true,
		triggers,
		responses,
		deliveries: [DELIVERY],
	};
}

function isUpToDate(webhook: WebhookRecord, body: WebhookBody): boolean {
	return (
		webhook.active === true &&
		webhook.title === body.title &&
		sameNames(webhook.triggers, body.triggers) &&
		sameNames(webhook.responses, body.responses) &&
		sameNames(webhook.deliveries, body.deliveries)
	);
}

/**
 * Forgets every stored webhook that Firefly III no longer has at its address:
 * deleted there, or changed to send somewhere else. Its secret must not stay
 * valid for the messages this node accepts.
 */
function forgetMissing(staticData: IDataObject, webhooks: WebhookRecord[]): void {
	for (const [url, entry] of Object.entries(storedWebhooks(staticData))) {
		const found = webhooks.some((webhook) => webhook.id === entry.id && webhook.url === url);
		if (!found) store(staticData, url, undefined);
	}
}

/**
 * Whether the webhook of this address exists in Firefly III as the node is set
 * now. `false` makes n8n call `create`, which creates it or brings it up to
 * date.
 */
export async function checkExists(this: IHookFunctions): Promise<boolean> {
	const url = webhookUrl(this);
	const staticData = this.getWorkflowStaticData('node');
	if (storedWebhooks(staticData)[url] === undefined) return false;

	const webhooks = await listWebhooks(this);
	forgetMissing(staticData, webhooks);
	const entry = storedWebhooks(staticData)[url];
	const webhook = webhooks.find((candidate) => candidate.id === entry?.id);
	// Deleted in Firefly III, or the credential now leads to another server or user.
	if (entry === undefined || webhook === undefined) return false;

	if (
		typeof webhook.secret === 'string' &&
		webhook.secret !== '' &&
		webhook.secret !== entry.secret
	) {
		store(staticData, url, { ...entry, secret: webhook.secret });
	}
	return isUpToDate(webhook, webhookBody(this, url));
}

/**
 * Creates the webhook of this address, or updates the one that is there: the
 * one the node stored, or one whose entry in the static data was lost.
 */
export async function create(this: IHookFunctions): Promise<boolean> {
	const url = webhookUrl(this);
	const staticData = this.getWorkflowStaticData('node');
	const body = webhookBody(this, url);

	const webhooks = await listWebhooks(this);
	forgetMissing(staticData, webhooks);
	const sameAddress = webhooks.filter((candidate) => candidate.url === url);
	const known = storedWebhooks(staticData)[url];
	const existing = sameAddress.find((candidate) => candidate.id === known?.id) ?? sameAddress[0];

	if (existing === undefined && webhooks.some((candidate) => candidate.title === body.title)) {
		// Firefly III would refuse the title. The webhook that has it is not
		// touched: it may belong to a copy of this n8n instance that is in use.
		// The message says what to do as well: of an activation that failed,
		// n8n shows the message of this error and not its description.
		throw new NodeOperationError(
			this.getNode(),
			`Firefly III already has a webhook with the title "${body.title}", which sends to another address. Delete that webhook in Firefly III if it is no longer used, or rename this node or the workflow`,
			{
				description:
					'This workflow probably created it when n8n had another address, or a copy of this n8n instance did. If it is no longer used, delete it in Firefly III under Webhooks and activate the workflow again. If it is used, rename this node or the workflow, which gives the new webhook another title.',
			},
		);
	}

	const reply =
		existing === undefined
			? await apiRequest(this, { method: 'POST', path: ['webhooks'], body })
			: await apiRequest(this, { method: 'PUT', path: ['webhooks', existing.id], body });

	const saved = toWebhookRecord(reply.data);
	if (saved === undefined || typeof saved.secret !== 'string' || saved.secret === '') {
		throw new NodeOperationError(
			this.getNode(),
			'Firefly III did not return the webhook it saved',
			{
				description:
					'The reply has no ID or no secret, so the messages of the webhook could not be checked. Look at the webhooks in Firefly III and delete the one of this workflow if it is there.',
			},
		);
	}
	const entry: StoredWebhook = { id: saved.id, secret: saved.secret };
	if (isTestListener(this)) entry.test = true;
	store(staticData, url, entry);
	return true;
}

/**
 * Deletes the webhook of this address. Firefly III removes its waiting
 * messages with it, so nothing arrives afterwards.
 *
 * The list is read first, and the webhook is deleted only when the list has it
 * with this address. A webhook that someone pointed at another address is not
 * this node's any more, and with a credential that now leads to another server
 * or user, the stored ID could be the ID of a webhook of theirs. The list also
 * tells a webhook that is gone from webhooks that are turned off, which answer
 * 404 alike.
 *
 * A failure is not thrown. n8n would deactivate the workflow all the same, but
 * n8n 1.85.0 would keep the address of the webhook as its own, and a workflow
 * that is shown as inactive would go on starting (seen there with a signed
 * message). n8n 3.5.6 copes with a failure: it calls `delete` three times and
 * then gives the webhook up. So the method says `false` on both and keeps what
 * it knows: the next activation finds the webhook with it and uses it again.
 */
export async function remove(this: IHookFunctions): Promise<boolean> {
	const url = webhookUrl(this);
	const staticData = this.getWorkflowStaticData('node');
	const entry = storedWebhooks(staticData)[url];
	if (entry === undefined) return true;

	try {
		const webhooks = await listWebhooks(this);
		if (webhooks.some((candidate) => candidate.id === entry.id && candidate.url === url)) {
			await apiRequestNoContent(this, { method: 'DELETE', path: ['webhooks', entry.id] });
		}
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		this.logger.warn(
			`Firefly III Trigger: the webhook ${entry.id} could not be deleted in Firefly III and is still there. ${reason}`,
		);
		return false;
	}
	store(staticData, url, undefined);
	return true;
}
