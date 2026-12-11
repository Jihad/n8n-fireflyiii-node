import type { IDataObject, IHookFunctions, IWebhookFunctions } from 'n8n-workflow';

import { fakeLoadOptions } from './fake-context';
import type { FakeSetup, SentRequest } from './fake-context';

/** The address the fake n8n gives the node for its production webhook. */
export const WEBHOOK_URL = 'https://n8n.test/webhook/abc/webhook';
/** The address of "Listen for test event". */
export const TEST_WEBHOOK_URL = 'https://n8n.test/webhook-test/abc/webhook';

export interface FakeHookSetup extends FakeSetup {
	/** The static data of the node. The methods change this very object. */
	staticData?: IDataObject;
	/** Whether n8n is listening for a test event: another mode and another address. */
	isTest?: boolean;
	/** The mode n8n runs the method in, when it is not the one of an activation. */
	mode?: string;
	workflowName?: string;
	nodeName?: string;
}

/**
 * A stand-in for the context n8n runs the lifecycle methods of a trigger in:
 * no items, the parameters of the node, its webhook address and its static data.
 */
export function fakeHook(setup: FakeHookSetup = {}): {
	context: IHookFunctions;
	requests: SentRequest[];
	staticData: IDataObject;
	/** What the method wrote to the log of n8n. */
	warnings: string[];
} {
	const { context: base, requests } = fakeLoadOptions(setup);
	const staticData = setup.staticData ?? {};
	const warnings: string[] = [];
	const node = { ...base.getNode(), name: setup.nodeName ?? 'Firefly III Trigger' };
	const context = {
		...base,
		getNode: () => node,
		getMode: () => setup.mode ?? (setup.isTest === true ? 'manual' : 'trigger'),
		getWorkflow: () => ({ id: 'wf1', name: setup.workflowName ?? 'My workflow', active: true }),
		getNodeWebhookUrl: () => (setup.isTest === true ? TEST_WEBHOOK_URL : WEBHOOK_URL),
		getWorkflowStaticData: () => staticData,
		logger: { warn: (message: string) => warnings.push(message) },
	};
	return { context: context as unknown as IHookFunctions, requests, staticData, warnings };
}

export interface FakeWebhookSetup extends FakeSetup {
	staticData?: IDataObject;
	/** Whether the request came to the address of "Listen for test event". */
	isTest?: boolean;
	/** The headers of the request, with lower-case names as Node.js gives them. */
	headers?: Record<string, string | string[]>;
	/** The body as it arrived. Leave out for an n8n that has not read it yet. */
	rawBody?: Buffer;
	/** What `readRawBody` finds when n8n has not read the body itself. */
	unreadBody?: Buffer;
}

/** What the node answered itself, instead of leaving the answer to n8n. */
export interface FakeAnswer {
	status?: number;
	body?: unknown;
	ended: boolean;
}

/** A stand-in for the context n8n hands a request to the node in. */
export function fakeWebhook(setup: FakeWebhookSetup = {}): {
	context: IWebhookFunctions;
	answer: FakeAnswer;
} {
	const { context: base } = fakeLoadOptions(setup);
	const staticData = setup.staticData ?? {};
	const headers = setup.headers ?? {};
	const answer: FakeAnswer = { ended: false };
	const request: { rawBody?: Buffer; readRawBody?: () => Promise<void> } = {
		rawBody: setup.rawBody,
	};
	if (setup.unreadBody !== undefined) {
		request.readRawBody = async () => {
			request.rawBody = setup.unreadBody;
		};
	}
	const response = {
		status(code: number) {
			answer.status = code;
			return response;
		},
		send(body: unknown) {
			answer.body = body;
			return response;
		},
		end() {
			answer.ended = true;
			return response;
		},
	};
	const context = {
		...base,
		helpers: {
			...base.helpers,
			returnJsonArray: (records: IDataObject[]) => records.map((json) => ({ json })),
		},
		// n8n hands a request over in the mode `webhook`, and in `manual` at the test address.
		getMode: () => (setup.isTest === true ? 'manual' : 'webhook'),
		getHeaderData: () => headers,
		getRequestObject: () => request,
		getResponseObject: () => response,
		getWorkflowStaticData: () => staticData,
	};
	return { context: context as unknown as IWebhookFunctions, answer };
}
