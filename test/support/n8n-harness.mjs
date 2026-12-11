import { mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// n8n-core writes an instance settings file the first time it is used. Point it
// at a throwaway folder so a test run never touches a real ~/.n8n.
process.env.N8N_USER_FOLDER = mkdtempSync(join(tmpdir(), 'n8n-fireflyiii-test-'));

// Everything below is loaded the way n8n loads it: as CommonJS, from the build
// output. That also keeps a single copy of n8n-workflow in play, so error
// classes compare equal between n8n-core and the node.
const require = createRequire(import.meta.url);
const { Workflow, NodeConnectionTypes, NodeHelpers } = require('n8n-workflow');
const {
	BinaryDataService,
	ExecuteContext,
	ExecutionLifecycleHooks,
	LoadOptionsContext,
	WorkflowExecute,
} = require('n8n-core');
// n8n-core's own copy of the container that holds its services.
const { Container } = createRequire(require.resolve('n8n-core'))('@n8n/di');
const { Fireflyiii } = require('../../dist/nodes/FireFlyIII/Fireflyiii.node.js');
const { FireflyiiiApi } = require('../../dist/credentials/FireflyiiiApi.credentials.js');
const transport = require('../../dist/nodes/FireFlyIII/transport/index.js');

// n8n keeps the files of an execution in a store of its own, which an instance
// starts when it boots. Here it writes to the throwaway folder.
const binaryData = Container.get(BinaryDataService);
await binaryData.init();

const NODE_TYPE = 'n8n-nodes-fireflyiii.fireflyiii';
const START_TYPE = 'test.start';
const START_NAME = 'Start';
const CREDENTIAL_TYPES = { accessToken: 'fireflyiiiApi', oAuth2: 'fireflyiiiOAuth2Api' };

/**
 * @typedef {object} NodeSetup
 * @property {'accessToken' | 'oAuth2'} [authentication] Defaults to the node's own default.
 * @property {Record<string, unknown>} credentials The decrypted credential, as n8n would hand it over.
 * @property {Record<string, unknown>} [parameters] Node parameters besides `authentication`.
 * @property {Array<Record<string, unknown>>} [items] Input items. Defaults to one empty item.
 * @property {Array<Record<string, InputFile> | undefined>} [files] The files of each input item,
 *   by the name of the binary field. n8n's own helper stores them, as a node before this one would.
 * @property {'stopWorkflow' | 'continueRegularOutput' | 'continueErrorOutput'} [onError]
 * @property {number} [typeVersion] Defaults to 2.
 * @property {string} [timezone] The timezone of the workflow. Defaults to that of the n8n instance.
 * @property {string} [pickerPath] For a picker search: where the picker is, such as `parameters.updateFields.source`.
 */

/**
 * @typedef {object} InputFile A file an input item carries.
 * @property {Buffer} data
 * @property {string} [fileName]
 * @property {string} [mimeType]
 */

/**
 * @typedef {object} OutputItem
 * @property {Record<string, unknown>} json
 * @property {unknown} [pairedItem]
 * @property {boolean} hasError Whether the item carries an error object.
 * @property {Record<string, OutputFile>} [files] The files of the item, by the name of
 *   the binary field. Absent when the item has none.
 */

/**
 * @typedef {object} OutputFile What n8n says about a file, and its bytes read back from n8n's store.
 * @property {string} mimeType
 * @property {string} [fileName]
 * @property {string} [fileExtension]
 * @property {Buffer} content
 */

/**
 * @typedef {object} NodeFailure
 * @property {string} name Class name of the error.
 * @property {string} message
 * @property {string} [description]
 * @property {string} [httpCode]
 * @property {number} [itemIndex]
 */

/**
 * @typedef {object} NodeRun
 * @property {OutputItem[]} [items] Present when the node finished.
 * @property {NodeFailure} [error] Present when the node threw.
 * @property {Array<Record<string, unknown>>} savedTokens Token data n8n was asked to store after an OAuth2 refresh.
 */

/** A stand-in for whatever node feeds the Firefly III node its items. */
function startNodeType(items) {
	return {
		description: {
			displayName: START_NAME,
			name: 'start',
			group: ['trigger'],
			version: 1,
			defaults: { name: START_NAME },
			inputs: [],
			outputs: [NodeConnectionTypes.Main],
			properties: [],
		},
		async execute() {
			return [items.map((json) => ({ json: structuredClone(json) }))];
		},
	};
}

/**
 * @param {NodeSetup} setup
 * @param {{ withStart?: boolean }} [options] `withStart` puts a node in front that emits the items.
 */
function build(setup, options = {}) {
	const authentication = setup.authentication;
	const credentialType = CREDENTIAL_TYPES[authentication ?? 'accessToken'];
	const nodeType = new Fireflyiii();
	const savedTokens = [];

	const node = {
		id: 'firefly-node',
		name: 'Firefly III',
		type: NODE_TYPE,
		typeVersion: setup.typeVersion ?? 2,
		position: [0, 0],
		parameters: {
			...(authentication === undefined ? {} : { authentication }),
			...setup.parameters,
		},
		credentials: { [credentialType]: { id: '1', name: 'Test credential' } },
		...(setup.onError === undefined ? {} : { onError: setup.onError }),
	};

	const startType = startNodeType(setup.items ?? [{}]);
	const typeOf = (type) => (type === START_TYPE ? startType : nodeType);
	const nodeTypes = {
		getByName: typeOf,
		getByNameAndVersion: typeOf,
		getKnownTypes: () => ({}),
	};
	const startNode = {
		id: 'start-node',
		name: START_NAME,
		type: START_TYPE,
		typeVersion: 1,
		position: [-200, 0],
		parameters: {},
	};
	const workflow = new Workflow({
		id: 'workflow',
		name: 'Test workflow',
		nodes: options.withStart ? [startNode, node] : [node],
		connections: options.withStart
			? { [START_NAME]: { main: [[{ node: node.name, type: 'main', index: 0 }]] } }
			: {},
		active: false,
		nodeTypes,
		settings: setup.timezone === undefined ? {} : { timezone: setup.timezone },
	});

	// The part of n8n's credentials helper the request helpers call. The token
	// credential's own `authenticate` function is the real one.
	const credentialsHelper = {
		isCredentialUsableByNode: () => true,
		getParentTypes: (type) => (type === CREDENTIAL_TYPES.oAuth2 ? ['oAuth2Api'] : []),
		getDecrypted: async () => structuredClone(setup.credentials),
		authenticate: async (credentials, _type, requestOptions) =>
			await new FireflyiiiApi().authenticate(credentials, requestOptions),
		preAuthentication: async () => undefined,
		runPreAuthentication: async () => undefined,
		getCredentialsProperties: () => [],
		updateCredentials: async () => {},
		updateCredentialsOauthTokenData: async (_nodeCredentials, _type, data) => {
			savedTokens.push(structuredClone(data.oauthTokenData ?? {}));
		},
	};

	const additionalData = {
		credentialsHelper,
		executionId: 'execution',
		restApiUrl: '',
		instanceBaseUrl: '',
		webhookBaseUrl: '',
		variables: {},
		userId: 'user',
	};

	// The workflow restores parameters left at their default, as n8n does before a node runs.
	return {
		nodeType,
		node: workflow.getNode(node.name) ?? node,
		workflow,
		additionalData,
		savedTokens,
	};
}

function describeError(error) {
	return {
		// The workflow engine stores an error as a plain object that keeps its class name.
		name: typeof error?.name === 'string' ? error.name : (error?.constructor?.name ?? typeof error),
		message: String(error?.message ?? error),
		description: typeof error?.description === 'string' ? error.description : undefined,
		httpCode: typeof error?.httpCode === 'string' ? error.httpCode : undefined,
		itemIndex: typeof error?.context?.itemIndex === 'number' ? error.context.itemIndex : undefined,
	};
}

/**
 * @param {Record<string, any>} binary The binary data of an item.
 * @returns {Promise<Record<string, OutputFile>>}
 */
async function readFiles(binary) {
	/** @type {Record<string, OutputFile>} */
	const files = {};
	for (const [property, file] of Object.entries(binary)) {
		files[property] = {
			mimeType: file.mimeType,
			fileName: file.fileName,
			fileExtension: file.fileExtension,
			content: await binaryData.getAsBuffer(file),
		};
	}
	return files;
}

async function executeContext(setup) {
	const built = build(setup);
	const runExecutionData = {
		resultData: { runData: {} },
		executionData: {
			contextData: {},
			nodeExecutionStack: [],
			metadata: {},
			waitingExecution: {},
			waitingExecutionSource: {},
		},
	};
	const contextFor = (inputItems) => {
		const inputData = { main: [inputItems] };
		return new ExecuteContext(
			built.workflow,
			built.node,
			built.additionalData,
			'manual',
			runExecutionData,
			0,
			inputItems,
			inputData,
			{ node: built.node, data: inputData, source: null },
			[],
		);
	};

	// The files of the input, stored and described by n8n's own helper.
	const { helpers } = contextFor([]);
	const inputItems = [];
	for (const [index, json] of (setup.items ?? [{}]).entries()) {
		const files = Object.entries(setup.files?.[index] ?? {});
		if (files.length === 0) {
			inputItems.push({ json });
			continue;
		}
		const binary = {};
		for (const [property, file] of files) {
			binary[property] = await helpers.prepareBinaryData(file.data, file.fileName, file.mimeType);
		}
		inputItems.push({ json, binary });
	}
	return { ...built, context: contextFor(inputItems) };
}

/**
 * Runs the built node once inside n8n-core's real execution context, so every
 * request goes through n8n's own request helpers.
 *
 * @param {NodeSetup} setup
 * @returns {Promise<NodeRun>}
 */
export async function runNode(setup) {
	const { nodeType, context, savedTokens } = await executeContext(setup);
	try {
		const [output] = await nodeType.execute.call(context);
		const items = [];
		for (const item of output) {
			items.push({
				json: item.json,
				pairedItem: item.pairedItem,
				hasError: item.error !== undefined,
				...(item.binary === undefined ? {} : { files: await readFiles(item.binary) }),
			});
		}
		return { savedTokens, items };
	} catch (error) {
		return { savedTokens, error: describeError(error) };
	}
}

/**
 * @typedef {object} TransportRequest
 * @property {'GET' | 'POST' | 'PUT' | 'DELETE'} method
 * @property {Array<string | number>} path
 * @property {Record<string, unknown>} [query]
 * @property {Record<string, unknown>} [body]
 * @property {number} [itemIndex]
 * @property {string} [traceId]
 */

/**
 * Calls one function of the built transport module directly, with n8n-core's
 * real execution context. Used for behaviour no action exercises yet.
 *
 * @param {NodeSetup} setup
 * @param {'apiRequest' | 'apiRequestNoContent' | 'apiRequestAllItems' | 'apiRequestFile' | 'apiRequestUpload'} fn
 * @param {TransportRequest} request `apiRequestUpload` is a POST whatever the method says.
 * @param {number | Buffer} [extra] The limit of `apiRequestAllItems`, or the bytes of `apiRequestUpload`.
 * @returns {Promise<{ result?: unknown, error?: NodeFailure, savedTokens: Array<Record<string, unknown>> }>}
 */
export async function callTransport(setup, fn, request, extra) {
	const { context, savedTokens } = await executeContext(setup);
	try {
		const result = await transport[fn](context, request, extra);
		return { savedTokens, result };
	} catch (error) {
		return { savedTokens, error: describeError(error) };
	}
}

/**
 * Calls one of the node's picker search methods inside n8n-core's real
 * load-options context.
 *
 * @param {NodeSetup} setup
 * @param {string} method Name of the function in `methods.listSearch`.
 * @param {string} [filter]
 * @returns {Promise<{ results?: Array<{ name: string, value: unknown }>, error?: NodeFailure }>}
 */
export async function searchList(setup, method, filter) {
	const { nodeType, node, workflow, additionalData } = build(setup);
	// The editor sends the parameters as its form holds them, which is the shown
	// ones with their defaults filled in, and the path of the picker.
	const currentNodeParameters =
		NodeHelpers.getNodeParameters(
			nodeType.description.properties,
			{
				...(setup.authentication === undefined ? {} : { authentication: setup.authentication }),
				...setup.parameters,
			},
			true,
			false,
			node,
			nodeType.description,
		) ?? {};
	const context = new LoadOptionsContext(
		workflow,
		node,
		{ ...additionalData, currentNodeParameters },
		setup.pickerPath ?? '',
	);
	try {
		const result = await nodeType.methods.listSearch[method].call(context, filter);
		return { results: result.results.map(({ name, value }) => ({ name, value })) };
	} catch (error) {
		return { error: describeError(error) };
	}
}

// The trigger node. n8n runs its three lifecycle methods when a workflow is
// activated, deactivated or listens for a test event, and its `webhook` method
// for every request to the address of the node.
const { HookContext, WebhookContext } = require('n8n-core');
const { FireflyiiiTrigger } = require('../../dist/nodes/FireFlyIII/FireflyiiiTrigger.node.js');

/**
 * @typedef {object} TriggerSetup
 * @property {'accessToken' | 'oAuth2'} [authentication] Defaults to the node's own default.
 * @property {Record<string, unknown>} credentials The decrypted credential, as n8n would hand it over.
 * @property {Record<string, unknown>} [parameters] Node parameters besides `authentication`.
 * @property {Record<string, unknown>} [staticData] The static data of the workflow before the
 *   run. It is not changed: each run returns what it leaves behind.
 * @property {string} [webhookBaseUrl] Where n8n says its production webhooks are.
 * @property {string} [webhookTestBaseUrl] Where n8n says its test webhooks are.
 * @property {string} [workflowName]
 */

/**
 * @param {TriggerSetup} setup
 * @param {boolean} isTest Whether n8n is listening for a test event.
 */
function buildTrigger(setup, isTest) {
	const built = build({ ...setup, parameters: {} });
	const nodeType = new FireflyiiiTrigger();
	const name = nodeType.description.defaults.name;
	const workflow = new Workflow({
		id: 'workflow',
		name: setup.workflowName ?? 'Test workflow',
		nodes: [
			{
				id: 'firefly-trigger',
				name,
				type: 'n8n-nodes-fireflyiii.fireflyiiiTrigger',
				typeVersion: 1,
				position: [0, 0],
				// n8n gives every node with a webhook an ID of its own, for its address.
				webhookId: 'trigger-webhook-id',
				parameters: {
					...(setup.authentication === undefined ? {} : { authentication: setup.authentication }),
					...setup.parameters,
				},
				credentials: {
					[CREDENTIAL_TYPES[setup.authentication ?? 'accessToken']]: {
						id: '1',
						name: 'Test credential',
					},
				},
			},
		],
		connections: {},
		active: !isTest,
		nodeTypes: {
			getByName: () => nodeType,
			getByNameAndVersion: () => nodeType,
			getKnownTypes: () => ({}),
		},
		staticData: structuredClone(setup.staticData ?? {}),
		settings: {},
	});
	const additionalData = {
		...built.additionalData,
		webhookBaseUrl: setup.webhookBaseUrl ?? 'http://n8n.test/webhook',
		webhookTestBaseUrl: setup.webhookTestBaseUrl ?? 'http://n8n.test/webhook-test',
	};
	const webhookData = {
		httpMethod: 'POST',
		node: name,
		path: 'trigger-webhook-id/webhook',
		webhookDescription: nodeType.description.webhooks[0],
		workflowId: workflow.id,
		workflowExecuteAdditionalData: additionalData,
		isTest,
	};
	return { nodeType, workflow, node: workflow.getNode(name), additionalData, webhookData };
}

/**
 * The subtitle of the trigger node as the editor works it out: the expression
 * of the description, with `$parameter` as the parameters of the node.
 *
 * @param {TriggerSetup} setup
 * @returns {unknown}
 */
export function triggerSubtitle(setup) {
	const { nodeType, workflow, node } = buildTrigger(setup, false);
	return workflow.expression.getSimpleParameterValue(
		node,
		nodeType.description.subtitle,
		'internal',
		{},
	);
}

/**
 * @typedef {object} HookRun
 * @property {boolean} [result] What the method returned.
 * @property {NodeFailure} [error] Present when the method threw.
 * @property {string} url The address n8n gave the node for its webhook.
 * @property {Record<string, any>} staticData The static data of the workflow after the run.
 * @property {boolean} staticDataChanged Whether n8n saw a change, which is when it saves the data.
 */

/**
 * Runs one lifecycle method of the built trigger node inside n8n-core's real
 * hook context. n8n runs `checkExists` and, if that says no, `create` when a
 * workflow is activated, and `delete` when it is deactivated. With `isTest` it
 * is the run of "Listen for test event": the mode is `manual` and the address
 * is the test address. `delete` runs in the mode `internal` for either address
 * (n8n 1.85.0 and newer, `active-workflow-manager.ts` and `test-webhooks.ts`).
 *
 * @param {TriggerSetup} setup
 * @param {'checkExists' | 'create' | 'delete'} method
 * @param {{ isTest?: boolean }} [options]
 * @returns {Promise<HookRun>}
 */
export async function runHook(setup, method, options = {}) {
	const isTest = options.isTest === true;
	const { nodeType, workflow, node, additionalData, webhookData } = buildTrigger(setup, isTest);
	const context = new HookContext(
		workflow,
		node,
		additionalData,
		method === 'delete' ? 'internal' : isTest ? 'manual' : 'trigger',
		method === 'delete' ? 'update' : isTest ? 'manual' : 'activate',
		webhookData,
	);
	const after = () => ({
		url: context.getNodeWebhookUrl('default'),
		staticData: JSON.parse(JSON.stringify(workflow.staticData)),
		staticDataChanged: workflow.staticData.__dataChanged === true,
	});
	try {
		const result = await nodeType.webhookMethods.default[method].call(context);
		return { result, ...after() };
	} catch (error) {
		return { error: describeError(error), ...after() };
	}
}

/**
 * @typedef {object} WebhookRun
 * @property {Array<Record<string, unknown>>} [items] The JSON of the items the workflow starts
 *   with. Absent when the node did not start it.
 * @property {{ status?: number, body?: unknown }} [response] What the node itself answered.
 *   Absent when it left the answer to n8n, which then says 200.
 * @property {NodeFailure} [error] Present when the node threw.
 */

/**
 * Hands one request to the `webhook` method of the built trigger node, inside
 * n8n-core's real webhook context. n8n's own HTTP layer is not part of this:
 * the request is what n8n would have read, with the body as bytes and parsed.
 * The mode is `webhook`, and `manual` for a request to the test address (n8n
 * 1.85.0 and newer, `live-webhooks.ts` and `test-webhooks.ts`).
 *
 * @param {TriggerSetup} setup
 * @param {{ headers?: Record<string, string>, rawBody: Buffer | string }} request
 * @param {{ isTest?: boolean }} [options]
 * @returns {Promise<WebhookRun>}
 */
export async function runWebhook(setup, request, options = {}) {
	const isTest = options.isTest === true;
	const { nodeType, workflow, node, additionalData, webhookData } = buildTrigger(setup, isTest);
	const headers = Object.fromEntries(
		Object.entries(request.headers ?? {}).map(([name, value]) => [name.toLowerCase(), value]),
	);
	const rawBody = Buffer.from(request.rawBody);
	let body = {};
	try {
		body = JSON.parse(rawBody.toString('utf8'));
	} catch {
		// n8n leaves the body empty when it is not what the content type says.
	}
	const httpRequest = {
		method: 'POST',
		headers,
		header: (name) => headers[String(name).toLowerCase()],
		rawBody,
		body,
		query: {},
		params: {},
	};
	/** @type {{ status?: number, body?: unknown }} */
	const answered = {};
	const httpResponse = {
		status(code) {
			answered.status = code;
			return httpResponse;
		},
		send(content) {
			answered.body = content;
			return httpResponse;
		},
		end() {
			return httpResponse;
		},
	};
	const context = new WebhookContext(
		workflow,
		node,
		{ ...additionalData, httpRequest, httpResponse },
		isTest ? 'manual' : 'webhook',
		webhookData,
		[],
	);
	try {
		const result = await nodeType.webhook.call(context);
		return {
			items: result.workflowData?.[0]?.map((item) => item.json),
			response: result.noWebhookResponse === true ? answered : undefined,
		};
	} catch (error) {
		return { error: describeError(error) };
	}
}

/**
 * @typedef {object} WorkflowRun
 * @property {NodeFailure} [error] Present when the node failed and stopped the workflow.
 * @property {Array<Array<{ json: Record<string, unknown>, pairedItem: unknown }>>} outputs
 *   The items on each output of the node, after n8n has processed them. With
 *   `onError: 'continueErrorOutput'` the second output is the error output.
 * @property {Array<Record<string, unknown>>} savedTokens
 */

/**
 * Runs a two-node workflow through n8n-core's real workflow engine: a start
 * node that emits `setup.items`, then the Firefly III node. Unlike `runNode`,
 * this includes what n8n does with the node's result afterwards: routing error
 * items to the error output, merging them with their input item, and passing
 * the input through when a node set to continue throws.
 *
 * @param {NodeSetup} setup
 * @returns {Promise<WorkflowRun>}
 */
export async function runWorkflow(setup) {
	const { workflow, node, additionalData, savedTokens } = build(setup, { withStart: true });
	const engine = new WorkflowExecute(
		{
			...additionalData,
			restApiUrl: 'http://localhost:5678/rest',
			instanceBaseUrl: 'http://localhost:5678/',
			webhookBaseUrl: 'http://localhost:5678/webhook',
			webhookWaitingBaseUrl: 'http://localhost:5678/webhook-waiting',
			formWaitingBaseUrl: 'http://localhost:5678/form-waiting',
			hooks: new ExecutionLifecycleHooks('manual', 'execution', {
				id: 'workflow',
				nodes: [],
				connections: {},
			}),
		},
		'manual',
	);
	const run = await engine.run({ workflow, startNode: workflow.getNode(START_NAME) });
	const task = run.data.resultData.runData[node.name]?.[0];
	return {
		savedTokens,
		error: task?.error === undefined ? undefined : describeError(task.error),
		outputs: (task?.data?.main ?? []).map((items) =>
			(items ?? []).map((item) => ({ json: item.json, pairedItem: item.pairedItem })),
		),
	};
}
