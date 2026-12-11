import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';

/**
 * Every context the nodes talk to Firefly III from: an execution, a picker
 * search, or the trigger when it creates and deletes its webhook.
 */
export type FireflyContext = IExecuteFunctions | ILoadOptionsFunctions | IHookFunctions;

export type QueryValue = string | number | boolean | null | undefined | Array<string | number>;
export type QueryParams = Record<string, QueryValue>;

export interface FireflyRequest {
	method: 'GET' | 'POST' | 'PUT' | 'DELETE';
	/** Path segments after `/api/v1`. Each one is encoded on its own. */
	path: Array<string | number>;
	query?: QueryParams;
	/** Sent as JSON on POST and PUT only. */
	body?: IDataObject;
	/** The input item the request belongs to. Attached to any error. */
	itemIndex?: number;
	/** Optional `X-Trace-Id` header. Firefly III rejects anything but a UUID. */
	traceId?: string;
}

export type AuthenticationMode = 'accessToken' | 'oAuth2';

/** The credential type behind each value of the node's `authentication` parameter. */
export function credentialTypeFor(mode: AuthenticationMode): string {
	return mode === 'oAuth2' ? 'fireflyiiiOAuth2Api' : 'fireflyiiiApi';
}

/** Rows asked for per request when the caller wants every page. */
export const PAGE_SIZE = 100;

/** Stops a list loop if a server keeps reporting more pages than it can have. */
const MAX_PAGES = 10_000;

const TLS_ERROR_PATTERN = /self[- ]signed|certificate|CERT_|UNABLE_TO_VERIFY/i;
const TIMEOUT_PATTERN = /timeout|timed out|ETIMEDOUT/i;

const PROXY_HINT =
	"A login page or reverse proxy probably answered instead of the Firefly III API. Check the 'Base URL', and if a proxy such as Cloudflare Access or Authelia protects the instance, add its headers to the credential or let API requests through.";

const WEBHOOKS_OFF_HINT =
	"Up to Firefly III 6.4.x, set ALLOW_WEBHOOKS=true in the environment of the server and restart it. In newer versions an administrator turns webhooks on in the settings of the administration, and ALLOW_WEBHOOKS is only the default. If webhooks are on, check the 'Base URL' of the credential: a wrong address gives the same answer.";

interface Connection {
	authentication: AuthenticationMode;
	credentialType: string;
	baseUrl: string;
	ignoreSsl: boolean;
}

interface FullResponse {
	statusCode: number;
	contentType: string;
	/** The `Content-Disposition` header, which says whether the reply is a download. */
	disposition: string;
	body: unknown;
}

/** What a request is answered with: a JSON document, or the bytes of a file. */
type ReplyKind = 'json' | 'file';

/** A file Firefly III sent, such as an export or the content of an attachment. */
export interface FileReply {
	/** The bytes as they arrived. */
	data: Buffer;
	/** The media type the server named, without parameters. Firefly III says `application/octet-stream` for every file. */
	contentType: string;
	/** The name the server gave the file, without any folder. */
	fileName?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isExecuteContext(context: FireflyContext): context is IExecuteFunctions {
	return 'getInputData' in context;
}

/** A lifecycle method of the trigger, which n8n runs when a workflow is activated or deactivated. */
function isHookContext(context: FireflyContext): context is IHookFunctions {
	return 'getNodeWebhookUrl' in context;
}

export function getAuthenticationMode(context: FireflyContext): AuthenticationMode {
	const value = isExecuteContext(context)
		? context.getNodeParameter('authentication', 0, 'accessToken')
		: context.getNodeParameter('authentication', 'accessToken');
	return value === 'oAuth2' ? 'oAuth2' : 'accessToken';
}

/**
 * Reads the Base URL of a credential: trimmed, without trailing slashes and
 * without a pasted `/api` or `/api/v1` ending. A path before that stays, for an
 * instance installed in a sub-folder.
 *
 * Returns `undefined` when the value is not an http(s) address, or carries a
 * user name, a query or a fragment. Those would send requests somewhere else
 * than intended, or replace the access token, so they fail before any request.
 */
export function normalizeBaseUrl(value: unknown): string | undefined {
	if (typeof value !== 'string') return undefined;
	const trimmed = value.trim();
	if (!/^https?:\/\/[^\s/?#]/i.test(trimmed) || /[\s?#]/.test(trimmed)) return undefined;

	let url: URL;
	try {
		url = new URL(trimmed);
	} catch {
		return undefined;
	}
	if (url.username !== '' || url.password !== '') return undefined;

	const path = url.pathname.replace(/\/+$/, '').replace(/\/api(\/v1)?$/i, '');
	return `${url.protocol}//${url.host}${path}`;
}

function hasAccessToken(tokenData: unknown): boolean {
	return isRecord(tokenData) && typeof tokenData.access_token === 'string';
}

async function getConnection(context: FireflyContext, itemIndex?: number): Promise<Connection> {
	const authentication = getAuthenticationMode(context);
	const credentialType = credentialTypeFor(authentication);
	const credentials = await context.getCredentials(credentialType);
	const baseUrl = normalizeBaseUrl(credentials.baseUrl);
	if (baseUrl === undefined) {
		throw new NodeOperationError(
			context.getNode(),
			"The 'Base URL' in the Firefly III credential is missing or invalid",
			{
				itemIndex,
				description:
					'Enter the address of your Firefly III instance, starting with http:// or https://, for example https://firefly.example.com. It must not contain a user name, a question mark or a # part.',
			},
		);
	}
	if (authentication === 'oAuth2' && !hasAccessToken(credentials.oauthTokenData)) {
		// n8n does not check this for the PKCE grant and would fail with a TypeError.
		throw new NodeOperationError(
			context.getNode(),
			'The Firefly III OAuth2 credential is not connected',
			{
				itemIndex,
				description:
					'Open the credential and connect it to your Firefly III instance, or switch the node to an access token.',
			},
		);
	}
	return {
		authentication,
		credentialType,
		baseUrl,
		ignoreSsl: credentials.ignoreSSLIssues === true,
	};
}

/**
 * Encodes one path segment. Returns `undefined` for a segment that must not be
 * sent: an empty one would turn "get one" into "list all", and `.` or `..`
 * (also behind an encoded slash, which some proxies decode) would address a
 * different endpoint.
 */
export function encodePathSegment(segment: string | number): string | undefined {
	const text = String(segment).trim();
	if (text === '') return undefined;
	if (text.split(/[\\/]/).some((part) => part === '.' || part === '..')) return undefined;
	try {
		return encodeURIComponent(text);
	} catch {
		// Half of a surrogate pair, which cannot be written in a URL.
		return undefined;
	}
}

/** Encodes text for a query string. A character that cannot be encoded becomes U+FFFD. */
function encodeQueryText(text: string): string {
	try {
		return encodeURIComponent(text);
	} catch {
		return encodeURIComponent(text.replace(/[\uD800-\uDFFF]/g, '\uFFFD'));
	}
}

/**
 * Serialises query parameters the way Firefly III reads them: empty values are
 * left out, booleans become `true` or `false`, arrays become `name[]=a&name[]=b`.
 *
 * The few parameters Firefly III wants as one comma-separated value (`types` on
 * the autocomplete endpoints, `accounts` on the export) must be passed as a
 * string, not as an array.
 */
export function buildQuery(query: QueryParams | undefined): string {
	const parts: string[] = [];
	for (const [key, value] of Object.entries(query ?? {})) {
		if (value === undefined || value === null || value === '') continue;
		if (Array.isArray(value)) {
			const arrayKey = encodeQueryText(key.endsWith('[]') ? key : `${key}[]`);
			for (const entry of value) {
				if (entry === '') continue;
				parts.push(`${arrayKey}=${encodeQueryText(String(entry))}`);
			}
			continue;
		}
		parts.push(`${encodeQueryText(key)}=${encodeQueryText(String(value))}`);
	}
	return parts.join('&');
}

function buildUrl(context: FireflyContext, baseUrl: string, request: FireflyRequest): string {
	const segments: string[] = [];
	for (const segment of request.path) {
		const encoded = encodePathSegment(segment);
		if (encoded === undefined) {
			throw new NodeOperationError(
				context.getNode(),
				'An ID or name used in the request address is empty or not allowed',
				{
					itemIndex: request.itemIndex,
					description:
						'The value must not be empty and must not contain "." or ".." as a path part.',
				},
			);
		}
		segments.push(encoded);
	}
	const query = buildQuery(request.query);
	return `${baseUrl}/api/v1/${segments.join('/')}${query === '' ? '' : `?${query}`}`;
}

function buildOptions(
	context: FireflyContext,
	connection: Connection,
	request: FireflyRequest,
	reply: ReplyKind,
	upload?: Buffer,
): IHttpRequestOptions {
	// Also for a file: Firefly III sends one whatever is accepted, and with this
	// header its error replies stay JSON.
	const headers: IDataObject = { Accept: 'application/json' };
	if (request.traceId !== undefined && request.traceId !== '') {
		headers['X-Trace-Id'] = request.traceId;
	}

	const options: IHttpRequestOptions = {
		method: request.method,
		url: buildUrl(context, connection.baseUrl, request),
		headers,
		json: true,
		// The status code and the body are both needed to tell an empty reply,
		// a JSON document and a proxy's HTML page apart.
		returnFullResponse: true,
		// The API never redirects, so a redirect comes from something in front
		// of it. Following one would turn a write into `GET /login` and report
		// success without changing anything, and would send the credential's
		// custom headers to whatever address the redirect names.
		disableFollowRedirect: true,
	};

	if (reply === 'file') {
		// The body as bytes. n8n would otherwise read it as text, which damages
		// every file that is not text.
		options.encoding = 'arraybuffer';
	}

	if (connection.ignoreSsl) {
		// n8n does not apply the credential's switch to this helper by itself.
		options.skipSslCertificateValidation = true;
	}

	if (upload !== undefined) {
		// The content of a file, as it is. 6.4.0 answers 415 to any other type.
		// n8n hands a body that is a Buffer to the HTTP client untouched: `json`
		// does not make text of it. Checked in n8n-core 3.5.5.
		headers['Content-Type'] = 'application/octet-stream';
		options.body = upload;
	} else if (request.method === 'POST' || request.method === 'PUT') {
		// Firefly III answers 415 to a write without a JSON content type, even
		// when the request has no body.
		headers['Content-Type'] = 'application/json';
		if (request.body !== undefined) options.body = request.body;
	}

	return options;
}

function firstString(...values: unknown[]): string | undefined {
	for (const value of values) {
		if (typeof value === 'string' && value.trim() !== '') return value.trim();
	}
	return undefined;
}

function toPositiveInt(value: unknown): number | undefined {
	const status = typeof value === 'string' ? Number.parseInt(value, 10) : value;
	return typeof status === 'number' && Number.isInteger(status) && status > 0 ? status : undefined;
}

/**
 * Turns Firefly III's validation map (`{ "transactions.0.amount": ["..."] }`)
 * into one line the user can act on.
 */
export function describeFieldErrors(errors: unknown): string | undefined {
	if (!isRecord(errors)) return undefined;
	const lines: string[] = [];
	for (const [field, messages] of Object.entries(errors)) {
		const list = Array.isArray(messages) ? messages : [messages];
		const text = list.filter((entry): entry is string => typeof entry === 'string').join(' ');
		if (text !== '') lines.push(`'${field}': ${text}`);
	}
	return lines.length === 0 ? undefined : lines.join('; ');
}

interface ErrorFacts {
	status?: number;
	body?: unknown;
	location?: string;
	message?: string;
	description?: string;
	code?: string;
	/** The text of the underlying failure, such as `connect ECONNREFUSED 10.0.0.5:8080`. */
	raw?: string;
	/** Markers n8n puts on its own errors, for example when a credential must be reconnected. */
	level?: 'warning' | 'error';
	failure?: unknown;
}

/**
 * The body of an error reply. A request for a file gets every body as bytes,
 * Firefly III's JSON error document included.
 */
function readErrorBody(body: unknown): unknown {
	if (!Buffer.isBuffer(body)) return body;
	const text = body.toString('utf8');
	try {
		return JSON.parse(text) as unknown;
	} catch {
		return text;
	}
}

/** Reads what n8n's request helper reports, whichever n8n version threw it. */
function readErrorFacts(error: unknown): ErrorFacts {
	if (!isRecord(error)) return {};
	const cause = isRecord(error.cause) ? error.cause : {};
	const response = isRecord(error.response)
		? error.response
		: isRecord(cause.response)
			? cause.response
			: {};
	const headers = isRecord(response.headers) ? response.headers : {};
	const context = isRecord(error.context) ? error.context : {};
	const messages: unknown[] = Array.isArray(error.messages) ? error.messages : [];
	return {
		status: toPositiveInt(error.httpCode) ?? toPositiveInt(response.status),
		body: readErrorBody(context.data ?? response.data),
		location: firstString(headers.location),
		message: firstString(error.message),
		description: firstString(error.description),
		code: firstString(error.code, cause.code, error.httpCode),
		raw: firstString(...messages, cause.message),
		level: error.level === 'warning' || error.level === 'error' ? error.level : undefined,
		failure: error.failure,
	};
}

interface ApiErrorDetails {
	message: string;
	description?: string;
	status?: number;
	body?: unknown;
	level?: 'warning' | 'error';
	failure?: unknown;
}

function buildApiError(
	context: FireflyContext,
	request: FireflyRequest,
	details: ApiErrorDetails,
): NodeApiError {
	const httpCode = details.status === undefined ? undefined : String(details.status);
	const payload: JsonObject = { message: details.message };
	// Of an activation that failed, n8n shows one half: 1.85.0 the description
	// alone, 3.5.6 the message alone. So there the description says both.
	const description =
		details.description !== undefined && isHookContext(context)
			? `${details.message.replace(/\.$/, '')}. ${details.description}`
			: details.description;
	const options: ConstructorParameters<typeof NodeApiError>[2] = {
		message: details.message,
		description,
		httpCode,
		itemIndex: request.itemIndex,
	};
	if (details.level !== undefined) options.level = details.level;
	if (isRecord(details.failure)) Object.assign(options, { failure: details.failure });
	const error = new NodeApiError(context.getNode(), payload, options);
	if (isRecord(details.body)) error.context.data = details.body as IDataObject;
	return error;
}

/**
 * What the failure of an upload means where the reply does not say it.
 * `undefined` for every other failure, which is reported as for any request.
 *
 * Firefly III refuses a file with HTTP 422 and `[]` as its whole answer. It
 * does so for an empty body, and for content of a type that is not in its list
 * (`allowedMimes` in its configuration). It works the type out from the bytes:
 * a CSV file, a ZIP archive, a script, audio and video are refused, and so is
 * XML on 6.4.0, while bytes it cannot name pass as `application/octet-stream`.
 *
 * A body over the limit of the server never reaches that check. In the Docker
 * image the limit is 100 MB, twice: nginx answers 413 with a page of its own
 * (6.7.17), and where nginx lets more through, PHP refuses it and Firefly III
 * answers HTTP 500 "The POST data is too large." (6.4.0).
 */
function uploadRefusal(facts: ErrorFacts): ApiErrorDetails | undefined {
	const { status, body } = facts;
	if (status === 422 && Array.isArray(body) && body.length === 0) {
		return {
			status,
			message: 'Firefly III refused the file (HTTP 422)',
			description:
				'Firefly III gives no reason. It takes no empty file, and only a file whose content is of a type it allows: it works the type out from the content, whatever the name of the file says. Text, HTML, JSON, images, PDF, office documents and e-mails are taken, and content it cannot name. CSV, archives such as ZIP, scripts, audio and video are refused, and XML by older versions.',
		};
	}
	const serverMessage = isRecord(body) ? firstString(body.message) : undefined;
	if (status === 413 || (status === 500 && /POST data is too large/i.test(serverMessage ?? ''))) {
		return {
			status,
			body: isRecord(body) ? body : undefined,
			message: `The file is too large for the server (HTTP ${status})`,
			description:
				'The limit is set where Firefly III runs: in PHP (post_max_size), and in the web server or the proxy in front of it. The Docker image of Firefly III takes 100 MB.',
		};
	}
	return undefined;
}

/**
 * n8n's helper always throws its own `NodeApiError`, and wrapping that one
 * again hands back the same object, without the item index. So a new error is
 * built from what the old one carries.
 */
function toApiError(
	context: FireflyContext,
	error: unknown,
	request: FireflyRequest,
	connection: Connection,
): NodeApiError {
	const facts = readErrorFacts(error);
	const { status } = facts;

	if (status !== undefined && status >= 300 && status < 400) {
		const target = facts.location === undefined ? '' : ` to ${facts.location.split(/[?#]/)[0]}`;
		return buildApiError(context, request, {
			status,
			message: `Firefly III answered with a redirect (HTTP ${status})`,
			description: `The request was redirected${target} and was not followed: that could silently drop a change, or send the headers of the credential to another address. A login page or reverse proxy is probably in front of the API, or the 'Base URL' uses http:// where the server expects https://.`,
		});
	}

	if (status !== undefined && !isRecord(facts.body)) {
		// Firefly III answers every API error with a JSON document.
		return buildApiError(context, request, {
			status,
			message: `The server answered with HTTP ${status}, but not from the Firefly III API`,
			description: PROXY_HINT,
		});
	}

	if (status === 401) {
		return buildApiError(context, request, {
			status,
			body: facts.body,
			message: 'Firefly III rejected the credentials (HTTP 401)',
			description:
				connection.authentication === 'oAuth2'
					? 'Reconnect the OAuth2 credential, or switch the node to an access token.'
					: 'Check that the Personal Access Token in the credential is complete and has not been revoked.',
		});
	}

	if (status === 404 && request.path.length === 1 && request.path[0] === 'webhooks') {
		// The list of webhooks always exists. With webhooks turned off, Firefly III
		// answers as if it did not, and says nothing else.
		return buildApiError(context, request, {
			status,
			body: facts.body,
			message: 'Firefly III has no webhooks (HTTP 404): they are probably turned off',
			description: WEBHOOKS_OFF_HINT,
		});
	}

	if (status !== undefined && isRecord(facts.body)) {
		const serverMessage = firstString(facts.body.message);
		const fieldErrors = describeFieldErrors(facts.body.errors);
		if (fieldErrors !== undefined) {
			// The fields are in the message, not the description: the message is
			// all that an AI agent and the continue-on-fail item get to see.
			return buildApiError(context, request, {
				status,
				body: facts.body,
				message: `Firefly III rejected the data: ${fieldErrors}`,
				description: serverMessage,
			});
		}
		return buildApiError(context, request, {
			status,
			body: facts.body,
			message: serverMessage ?? facts.message ?? `Firefly III answered with HTTP ${status}`,
			description: serverMessage === undefined ? facts.description : undefined,
		});
	}

	// No reply at all: the request never left, or the connection failed.
	const evidence = `${facts.code ?? ''} ${facts.message ?? ''} ${facts.raw ?? ''}`;
	// A URL in the text could carry a secret from the request path.
	const raw = facts.raw === undefined || facts.raw.includes('://') ? undefined : facts.raw;
	const message = facts.message ?? 'The request to Firefly III failed';
	const marks = { level: facts.level, failure: facts.failure };

	if (TLS_ERROR_PATTERN.test(evidence)) {
		return buildApiError(context, request, {
			...marks,
			message,
			description:
				"The TLS certificate of the instance could not be verified. If it is self-signed, turn on 'Ignore SSL Issues (Insecure)' in the credential.",
		});
	}
	if (TIMEOUT_PATTERN.test(evidence)) {
		return buildApiError(context, request, {
			...marks,
			message: 'The request to Firefly III timed out',
			description: raw,
		});
	}
	return buildApiError(context, request, {
		...marks,
		message,
		description: facts.description ?? (raw === message ? undefined : raw),
	});
}

function readFullResponse(response: unknown): FullResponse {
	const full = isRecord(response) ? response : {};
	const headers = isRecord(full.headers) ? full.headers : {};
	return {
		statusCode: toPositiveInt(full.statusCode) ?? 0,
		contentType: firstString(headers['content-type']) ?? '',
		disposition: firstString(headers['content-disposition']) ?? '',
		body: full.body,
	};
}

function isEmptyBody(body: unknown): boolean {
	return body === undefined || body === null || body === '';
}

function isJsonBody(body: unknown): body is IDataObject | IDataObject[] {
	return typeof body === 'object' && body !== null && !Buffer.isBuffer(body);
}

/** A successful reply that is not what the request must be answered with. */
function unexpectedReplyError(
	context: FireflyContext,
	request: FireflyRequest,
	response: FullResponse,
	expected: 'JSON' | 'a file',
): NodeApiError {
	const type = response.contentType === '' ? 'no content type' : response.contentType;
	return buildApiError(context, request, {
		status: response.statusCode,
		message: `Firefly III did not answer with ${expected}`,
		description: `The reply was HTTP ${response.statusCode} with ${type}. ${PROXY_HINT}`,
	});
}

function notJsonError(
	context: FireflyContext,
	request: FireflyRequest,
	response: FullResponse,
): NodeApiError {
	return unexpectedReplyError(context, request, response, 'JSON');
}

/**
 * The file name in a `Content-Disposition` header, quoted or not. Only what
 * follows the last slash is kept, so that the name never leads out of the
 * folder a workflow writes the file to.
 */
export function fileNameOf(disposition: string): string | undefined {
	const quoted = /;\s*filename\s*=\s*"((?:[^"\\]|\\.)*)"/i.exec(disposition);
	const bare = /;\s*filename\s*=\s*([^";]*)/i.exec(disposition);
	const name = quoted === null ? bare?.[1] : quoted[1].replace(/\\(.)/g, '$1');
	const last = name?.split(/[\\/]/).pop()?.trim();
	return last === undefined || last === '' || last === '.' || last === '..' ? undefined : last;
}

async function send(
	context: FireflyContext,
	request: FireflyRequest,
	reply: ReplyKind = 'json',
	upload?: Buffer,
): Promise<FullResponse> {
	const connection = await getConnection(context, request.itemIndex);
	const options = buildOptions(context, connection, request, reply, upload);
	try {
		const response: unknown = await context.helpers.httpRequestWithAuthentication.call(
			context,
			connection.credentialType,
			options,
		);
		return readFullResponse(response);
	} catch (error) {
		const refusal = upload === undefined ? undefined : uploadRefusal(readErrorFacts(error));
		throw refusal === undefined
			? toApiError(context, error, request, connection)
			: buildApiError(context, request, refusal);
	}
}

/**
 * Sends a request that must be answered with a JSON document, and returns it.
 */
export async function apiRequest<T = IDataObject>(
	context: FireflyContext,
	request: FireflyRequest,
): Promise<T> {
	const response = await send(context, request);
	if (!isJsonBody(response.body)) throw notJsonError(context, request, response);
	return response.body as T;
}

/**
 * Sends a request whose reply carries nothing the node needs, such as a delete
 * or a trigger (HTTP 204). The caller supplies the output. A reply with text
 * that is not JSON is still an error: it is a proxy's page, not Firefly III.
 */
export async function apiRequestNoContent(
	context: FireflyContext,
	request: FireflyRequest,
): Promise<void> {
	const response = await send(context, request);
	if (response.statusCode === 204 || isEmptyBody(response.body) || isJsonBody(response.body)) {
		return;
	}
	throw notJsonError(context, request, response);
}

/**
 * Sends a request that is answered with a file, such as an export, and returns
 * its bytes untouched.
 *
 * Firefly III sends every file as a download (`Content-Disposition:
 * attachment`). A successful reply without that header is not a file from
 * Firefly III: a proxy's login page must fail here, not be saved as the export.
 * The header decides and not the content type or the body, because an
 * attachment may itself be a web page. An error reply is the usual JSON
 * document and gives the same message as for any other request.
 */
export async function apiRequestFile(
	context: FireflyContext,
	request: FireflyRequest,
): Promise<FileReply> {
	const response = await send(context, request, 'file');
	if (!Buffer.isBuffer(response.body) || !/^\s*attachment\b/i.test(response.disposition)) {
		throw unexpectedReplyError(context, request, response, 'a file');
	}
	return {
		data: response.body,
		contentType: response.contentType.split(';')[0].trim().toLowerCase(),
		fileName: fileNameOf(response.disposition),
	};
}

/** A request that sends a file: where to, without a method or a body of its own. */
export type UploadRequest = Omit<FireflyRequest, 'method' | 'body'>;

/**
 * Sends the bytes of a file as the body of a POST, which is how the content of
 * an attachment gets to Firefly III. The server answers 204.
 *
 * The whole file is in memory, as it is for a download. An empty file is the
 * caller's to refuse: n8n leaves an empty body out, and Firefly III answers 422
 * to a request without one. Errors are reported as for every other request,
 * and a refusal that comes without a reason is given one: see `uploadRefusal`.
 */
export async function apiRequestUpload(
	context: FireflyContext,
	request: UploadRequest,
	data: Buffer,
): Promise<void> {
	const upload: FireflyRequest = { ...request, method: 'POST' };
	const response = await send(context, upload, 'json', data);
	if (response.statusCode === 204 || isEmptyBody(response.body) || isJsonBody(response.body)) {
		return;
	}
	throw notJsonError(context, upload, response);
}

interface ListPage {
	data?: unknown;
	meta?: { pagination?: { current_page?: unknown; total_pages?: unknown } };
}

/**
 * Collects the records of a list endpoint across pages.
 *
 * @param limit Stop after this many records. Leave out to fetch every page.
 *
 * An endpoint that reports no pagination is treated as a single page.
 */
export async function apiRequestAllItems(
	context: FireflyContext,
	request: FireflyRequest,
	limit?: number,
): Promise<IDataObject[]> {
	const records: IDataObject[] = [];
	if (limit !== undefined && limit <= 0) return records;

	const pageSize = limit === undefined ? PAGE_SIZE : Math.min(limit, PAGE_SIZE);

	for (let page = 1; page <= MAX_PAGES; page++) {
		const reply = await apiRequest<ListPage>(context, {
			...request,
			query: { ...request.query, limit: pageSize, page },
		});

		const pagination = reply.meta?.pagination;
		const reported = toPositiveInt(pagination?.current_page);
		if (reported !== undefined && reported !== page) {
			// The server ignored `page`. Going on would return the same records again and again.
			throw buildApiError(context, request, {
				message: `Firefly III returned page ${reported} when page ${page} was asked for`,
				description:
					'The list cannot be read page by page, so the node stopped instead of returning duplicate records. Lower the limit to 100 or less, and please report this with the operation you used.',
			});
		}

		const rows = Array.isArray(reply.data) ? (reply.data as IDataObject[]) : [];
		for (const row of rows) {
			records.push(row);
			if (limit !== undefined && records.length >= limit) return records;
		}

		const total = toPositiveInt(pagination?.total_pages);
		if (rows.length === 0 || total === undefined || page >= total) return records;
	}

	throw buildApiError(context, request, {
		message: `The list has more than ${MAX_PAGES} pages, which the node does not read in one go`,
		description: 'Narrow the request with a filter or a date range, or set a limit.',
	});
}
