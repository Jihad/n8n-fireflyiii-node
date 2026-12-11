import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	INode,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

/** What the fake request helper answers with. Mirrors n8n's full response. */
export interface FakeReply {
	statusCode?: number;
	headers?: IDataObject;
	body?: unknown;
}

export interface SentRequest {
	credentialType: string;
	options: IHttpRequestOptions;
}

export interface FakeSetup {
	/** Node parameters. An array gives each input item its own set. */
	parameters?: IDataObject | IDataObject[];
	credentials?: IDataObject;
	items?: IDataObject[];
	continueOnFail?: boolean;
	typeVersion?: number;
	timezone?: string;
	/** For a picker search: the parameter path of the picker, such as `updateFields.source`. */
	pickerPath?: string;
	/** Answers each request. Throw to simulate a failure. */
	reply?: (request: SentRequest, index: number) => FakeReply | Promise<FakeReply>;
}

export const fakeNode = (typeVersion = 2): INode => ({
	id: 'fake-node',
	name: 'Firefly III',
	type: 'n8n-nodes-fireflyiii.fireflyiii',
	typeVersion,
	position: [0, 0],
	parameters: {},
});

function lookup(source: IDataObject, path: string): unknown {
	let current: unknown = source;
	for (const key of path.split('.')) {
		if (typeof current !== 'object' || current === null) return undefined;
		current = (current as IDataObject)[key];
	}
	return current;
}

class AxiosError extends Error {
	response: { status: number; data: unknown; headers: IDataObject };

	constructor(status: number, data: unknown, headers: IDataObject = {}) {
		super(`Request failed with status code ${status}`);
		this.name = 'AxiosError';
		this.response = { status, data, headers };
	}
}

/**
 * The error n8n's request helper throws for an HTTP error status: its own
 * `NodeApiError` around the HTTP client's error.
 */
export function httpError(status: number, data?: unknown, headers: IDataObject = {}): NodeApiError {
	return new NodeApiError(fakeNode(), new AxiosError(status, data, headers) as never);
}

/** The error n8n's request helper throws when no HTTP reply arrives at all. */
export function networkError(code: string, message: string): NodeApiError {
	return new NodeApiError(fakeNode(), Object.assign(new Error(message), { code }) as never);
}

function build(setup: FakeSetup) {
	const requests: SentRequest[] = [];
	const items = setup.items ?? [{}];
	const node = fakeNode(setup.typeVersion);
	const parametersFor = (itemIndex: number): IDataObject =>
		Array.isArray(setup.parameters)
			? (setup.parameters[itemIndex] ?? {})
			: (setup.parameters ?? {});

	const read = (name: string, itemIndex: number, fallback: unknown): unknown => {
		const value = lookup(parametersFor(itemIndex), name);
		if (value !== undefined) return value;
		if (fallback !== undefined) return fallback;
		throw new Error(`Could not get parameter "${name}"`);
	};

	const shared = {
		getNode: () => node,
		getTimezone: () => setup.timezone ?? 'UTC',
		getCredentials: async () =>
			setup.credentials ?? {
				baseUrl: 'https://firefly.test',
				accessToken: 'token',
				oauthTokenData: { access_token: 'oauth-token' },
			},
		helpers: {
			httpRequestWithAuthentication: async function (
				credentialType: string,
				options: IHttpRequestOptions,
			) {
				const request = { credentialType, options };
				requests.push(request);
				const reply = (await setup.reply?.(request, requests.length - 1)) ?? {};
				return {
					statusCode: reply.statusCode ?? 200,
					headers: reply.headers ?? { 'content-type': 'application/vnd.api+json' },
					body: 'body' in reply ? reply.body : {},
				};
			},
			// What n8n's own helper returns when it keeps binary data in memory.
			prepareBinaryData: async (data: Buffer, fileName?: string, mimeType?: string) => ({
				data: data.toString('base64'),
				mimeType: mimeType ?? 'application/octet-stream',
				...(fileName === undefined ? {} : { fileName }),
			}),
		},
	};

	return { requests, items, shared, read };
}

/** A stand-in for n8n's execution context, with the request helper replaced by a recorder. */
export function fakeExecute(setup: FakeSetup = {}): {
	context: IExecuteFunctions;
	requests: SentRequest[];
} {
	const { requests, items, shared, read } = build(setup);
	const context = {
		...shared,
		getInputData: () => items.map((json) => ({ json })),
		continueOnFail: () => setup.continueOnFail ?? false,
		getNodeParameter: (name: string, itemIndex: number, fallback?: unknown) =>
			read(name, itemIndex, fallback),
	};
	return { context: context as unknown as IExecuteFunctions, requests };
}

/** A stand-in for the context a picker search runs in. It has no items. */
export function fakeLoadOptions(setup: FakeSetup = {}): {
	context: ILoadOptionsFunctions;
	requests: SentRequest[];
} {
	const { requests, shared, read } = build(setup);
	const context = {
		...shared,
		getNodeParameter: (name: string, fallback?: unknown) => read(name, 0, fallback),
		// The parameters as the editor holds them. A path that starts with `&` is
		// relative to the picker being searched; `pickerPath` says where that is.
		getCurrentNodeParameter: (path: string) => {
			const parameters = Array.isArray(setup.parameters)
				? (setup.parameters[0] ?? {})
				: (setup.parameters ?? {});
			if (!path.startsWith('&')) return lookup(parameters, path);
			const parent = (setup.pickerPath ?? '').split('.').slice(0, -1);
			return lookup(parameters, [...parent, path.slice(1)].join('.'));
		},
	};
	return { context: context as unknown as ILoadOptionsFunctions, requests };
}
