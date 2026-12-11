import type { IHookFunctions, INodePropertyOptions, IWebhookFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { describe, isEmpty, isPlainObject } from '../helpers/params';

/**
 * What the trigger is set to, read from its parameters. The values of Events
 * and Payload are the names Firefly III uses for them: it takes the names only,
 * not the numbers behind them.
 */

/** The contexts the trigger reads its parameters in. Neither has items. */
export type TriggerContext = IHookFunctions | IWebhookFunctions;

export const ANY_EVENT = 'ANY';

export const TRANSACTION_EVENTS = [
	'STORE_TRANSACTION',
	'UPDATE_TRANSACTION',
	'DESTROY_TRANSACTION',
] as const;

export const BUDGET_EVENTS = [
	'STORE_BUDGET',
	'UPDATE_BUDGET',
	'DESTROY_BUDGET',
	'STORE_UPDATE_BUDGET_LIMIT',
] as const;

export const EVENTS = [ANY_EVENT, ...TRANSACTION_EVENTS, ...BUDGET_EVENTS] as const;
export type TriggerEvent = (typeof EVENTS)[number];

/**
 * What a message carries. `RELEVANT` is the transaction for a transaction
 * event and the budget or budget limit for a budget event, so the server's
 * `TRANSACTIONS` and `BUDGET` are not offered.
 */
export const PAYLOADS = ['RELEVANT', 'ACCOUNTS', 'NONE'] as const;
export type TriggerPayload = (typeof PAYLOADS)[number];

export const OUTPUTS = ['simplified', 'raw'] as const;
export type TriggerOutput = (typeof OUTPUTS)[number];

/** How long a signature stays valid unless Max Signature Age says otherwise, in seconds. */
export const DEFAULT_MAX_SIGNATURE_AGE = 300;

export const EVENT_OPTIONS: INodePropertyOptions[] = [
	{
		name: 'Any Event',
		value: 'ANY',
		description: 'Every event of this list. Cannot be combined with another event.',
	},
	{ name: 'Budget Created', value: 'STORE_BUDGET' },
	{ name: 'Budget Deleted', value: 'DESTROY_BUDGET' },
	{
		name: 'Budget Limit Created or Updated',
		value: 'STORE_UPDATE_BUDGET_LIMIT',
		description:
			'An amount was set for a budget in a period, or changed. Newer versions of Firefly III send this event when a limit is deleted as well, and send the budget in place of the limit.',
	},
	{ name: 'Budget Updated', value: 'UPDATE_BUDGET' },
	{ name: 'Transaction Created', value: 'STORE_TRANSACTION' },
	{
		name: 'Transaction Deleted',
		value: 'DESTROY_TRANSACTION',
		description: 'Newer versions of Firefly III send a deleted transaction without its splits',
	},
	{ name: 'Transaction Updated', value: 'UPDATE_TRANSACTION' },
];

const EVENT_NAMES = new Map(EVENT_OPTIONS.map((option) => [String(option.value), option.name]));

/** The name an event has in the form, such as Transaction Created. */
export function eventLabel(event: string): string {
	return EVENT_NAMES.get(event) ?? event;
}

function fail(context: TriggerContext, message: string, description?: string): NodeOperationError {
	return new NodeOperationError(context.getNode(), message, { description });
}

function isOneOf<T extends string>(allowed: readonly T[], value: unknown): value is T {
	return allowed.some((option) => option === value);
}

/**
 * The events to listen for, without duplicates. At least one is needed, and
 * Any Event stands alone: Firefly III answers 422 to it next to another event.
 */
export function readEvents(context: TriggerContext): TriggerEvent[] {
	const raw: unknown = context.getNodeParameter('events', []);
	const list: unknown[] = Array.isArray(raw) ? raw : isEmpty(raw) ? [] : [raw];
	const events: TriggerEvent[] = [];
	for (const entry of list) {
		if (!isOneOf(EVENTS, entry)) {
			throw fail(
				context,
				`'Events' must be chosen from the list, but got ${describe(entry)}`,
				`From an expression, the values are ${EVENTS.join(', ')}.`,
			);
		}
		if (!events.includes(entry)) events.push(entry);
	}
	if (events.length === 0) {
		throw fail(context, "'Events' is required", 'Choose at least one event to listen for.');
	}
	if (events.includes(ANY_EVENT) && events.length > 1) {
		throw fail(
			context,
			'Any Event cannot be combined with another event',
			'Choose Any Event alone, or remove it and keep the other events.',
		);
	}
	return events;
}

/**
 * What a message should carry. The accounts exist for transaction events only:
 * Firefly III answers 422 to them next to a budget event or to Any Event.
 */
export function readPayload(context: TriggerContext, events: TriggerEvent[]): TriggerPayload {
	const raw: unknown = context.getNodeParameter('payload', 'RELEVANT');
	const payload = isEmpty(raw) ? 'RELEVANT' : raw;
	if (!isOneOf(PAYLOADS, payload)) {
		throw fail(
			context,
			`'Payload' must be one of ${PAYLOADS.join(', ')}, but got ${describe(payload)}`,
		);
	}
	if (payload === 'ACCOUNTS') {
		const others = events.filter((event) => !isOneOf(TRANSACTION_EVENTS, event));
		if (others.length > 0) {
			throw fail(
				context,
				`The payload Accounts of the Transaction cannot be combined with ${others.map(eventLabel).join(', ')}`,
				"Only a transaction has accounts. Keep the transaction events only, or set 'Payload' to The Record.",
			);
		}
	}
	return payload;
}

export interface TriggerOptions {
	output: TriggerOutput;
	splitOut: boolean;
	/** In seconds. 0 turns the check of the timestamp off. */
	maxSignatureAge: number;
}

/** A switch that is off unless set. An expression may give it as text, as in the action node. */
function asSwitch(value: unknown): boolean | undefined {
	if (isEmpty(value) || value === 'false') return false;
	if (value === 'true') return true;
	return typeof value === 'boolean' ? value : undefined;
}

/** The Options collection, with the default of every option that was not added. */
export function readOptions(context: TriggerContext): TriggerOptions {
	const raw: unknown = context.getNodeParameter('options', {});
	const options = isPlainObject(raw) ? raw : {};

	const output = isEmpty(options.output) ? 'simplified' : options.output;
	if (!isOneOf(OUTPUTS, output)) {
		throw fail(
			context,
			`'Output' must be one of ${OUTPUTS.join(', ')}, but got ${describe(output)}`,
		);
	}

	const splitOut = asSwitch(options.splitOut);
	if (splitOut === undefined) {
		throw fail(
			context,
			`'Split Out Splits' must be true or false, but got ${describe(options.splitOut)}`,
		);
	}

	const age: unknown = isEmpty(options.maxSignatureAge)
		? DEFAULT_MAX_SIGNATURE_AGE
		: typeof options.maxSignatureAge === 'string'
			? Number(options.maxSignatureAge.trim())
			: options.maxSignatureAge;
	if (typeof age !== 'number' || !Number.isFinite(age) || age < 0) {
		throw fail(
			context,
			`'Max Signature Age' must be a number of seconds, 0 or more, but got ${describe(options.maxSignatureAge)}`,
			'0 turns the check of the age off. The signature itself is always checked.',
		);
	}

	return { output, splitOut, maxSignatureAge: age };
}
