import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { promisify } from 'node:util';

// Global setup of the live tests: one fresh Firefly III per version, each in a
// Docker container with an SQLite database, a user and a personal access
// token. The containers are removed when the tests are done.
//
//   FIREFLY_LIVE_VERSIONS  tags of fireflyiii/core, comma-separated.
//                          Defaults to the oldest supported version and the latest.
//   FIREFLY_LIVE_KEEP=1    leaves the containers running, to look at what the tests did.

const run = promisify(execFile);
const DEFAULT_VERSIONS = 'version-6.4.0,latest';
const START_TIMEOUT_MS = 5 * 60_000;

/**
 * @typedef {object} LiveServer
 * @property {string} image The tag of the `fireflyiii/core` image.
 * @property {string} version What the server says it is, such as `6.4.0`.
 * @property {string} url Base URL without a trailing slash.
 * @property {string} accessToken A personal access token of the only user.
 * @property {string} container The name of the Docker container, for commands that run inside it.
 */

/** @param {string[]} args */
async function docker(...args) {
	try {
		const { stdout } = await run('docker', args, { maxBuffer: 16 * 1024 * 1024 });
		return stdout.trim();
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		throw new Error(`docker ${args[0]} failed. The live tests need Docker. ${detail}`, {
			cause: error,
		});
	}
}

const pause = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @returns {Promise<number>} */
function freePort() {
	return new Promise((resolve, reject) => {
		const server = createServer();
		server.once('error', reject);
		server.listen(0, '127.0.0.1', () => {
			const address = server.address();
			const port = typeof address === 'object' && address !== null ? address.port : 0;
			server.close(() => resolve(port));
		});
	});
}

/**
 * A `fetch` that keeps cookies and follows redirects itself: Firefly III sets
 * the session cookie on the redirect that follows a form.
 */
function browser() {
	/** @type {Map<string, string>} */
	const cookies = new Map();
	/**
	 * @param {string} url
	 * @param {RequestInit & { headers?: Record<string, string> }} [init]
	 */
	return async function request(url, init = {}) {
		let target = url;
		let options = init;
		for (let hop = 0; hop < 6; hop++) {
			const cookie = [...cookies].map(([name, value]) => `${name}=${value}`).join('; ');
			const response = await fetch(target, {
				...options,
				redirect: 'manual',
				headers: { ...options.headers, cookie },
			});
			for (const line of response.headers.getSetCookie()) {
				const pair = line.split(';')[0];
				const at = pair.indexOf('=');
				cookies.set(pair.slice(0, at), pair.slice(at + 1));
			}
			const location = response.headers.get('location');
			if (response.status < 300 || response.status >= 400 || location === null) return response;
			target = new URL(location, target).href;
			options = {};
		}
		throw new Error(`Too many redirects from ${url}`);
	};
}

/**
 * Registers the first user, who becomes the owner, and creates a personal
 * access token the way the profile page does.
 *
 * @param {string} url
 * @param {string} container
 * @returns {Promise<string>}
 */
async function createAccessToken(url, container) {
	const request = browser();
	const form = await (await request(`${url}/register`)).text();
	const formToken = /name="_token" value="([^"]+)"/.exec(form)?.[1];
	if (formToken === undefined) throw new Error(`${url}/register has no form to sign up with`);

	const password = randomBytes(18).toString('base64url');
	await request(`${url}/register`, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({
			_token: formToken,
			email: 'tester@example.com',
			password,
			password_confirmation: password,
		}).toString(),
	});

	const profile = await (await request(`${url}/profile`)).text();
	const csrf = /name="csrf-token" content="([^"]+)"/.exec(profile)?.[1];
	if (csrf === undefined) throw new Error(`Signing up at ${url} did not work`);

	const askForToken = () =>
		request(`${url}/oauth/personal-access-tokens`, {
			method: 'POST',
			headers: {
				accept: 'application/json',
				'content-type': 'application/json',
				'x-csrf-token': csrf,
				'x-requested-with': 'XMLHttpRequest',
			},
			body: JSON.stringify({ name: 'Live tests', scopes: [] }),
		});
	let reply = await askForToken();
	if (!reply.ok) {
		// Newer versions do not create the OAuth client for personal tokens themselves.
		await docker(
			'exec',
			container,
			'php',
			'artisan',
			'passport:client',
			'--personal',
			'--name=Live tests',
			'--provider=users',
			'--no-interaction',
		);
		reply = await askForToken();
	}
	const body = await reply.text();
	/** @type {unknown} */
	let parsed;
	try {
		parsed = JSON.parse(body);
	} catch {
		parsed = undefined;
	}
	const token =
		typeof parsed === 'object' && parsed !== null && 'accessToken' in parsed
			? parsed.accessToken
			: undefined;
	if (typeof token !== 'string') {
		throw new Error(`${url} gave no access token: HTTP ${reply.status} ${body.slice(0, 300)}`);
	}
	return token;
}

/**
 * @param {string} image
 * @param {string[]} started Names of the containers started so far, for the cleanup.
 * @returns {Promise<LiveServer>}
 */
async function start(image, started) {
	const port = await freePort();
	const url = `http://127.0.0.1:${port}`;
	const container = `n8n-fireflyiii-live-${image.replace(/[^a-z0-9]+/gi, '-')}-${randomBytes(3).toString('hex')}`;
	const environment = {
		// Laravel wants a key of exactly 32 characters.
		APP_KEY: randomBytes(16).toString('hex'),
		APP_URL: url,
		DB_CONNECTION: 'sqlite',
		TRUSTED_PROXIES: '**',
		TZ: 'UTC',
		DEFAULT_LANGUAGE: 'en_US',
		SEND_TELEMETRY: 'false',
		ENABLE_EXTERNAL_RATES: 'false',
		MAIL_MAILER: 'log',
		// Off by default. Up to 6.4.x nothing else turns webhooks on.
		ALLOW_WEBHOOKS: 'true',
	};
	await docker(
		'run',
		'--detach',
		'--name',
		container,
		'--publish',
		`127.0.0.1:${port}:8080`,
		// Webhooks are sent to a listener on the host. Docker Desktop knows this
		// name by itself; on Linux it has to be given.
		'--add-host=host.docker.internal:host-gateway',
		...Object.entries(environment).flatMap(([name, value]) => ['--env', `${name}=${value}`]),
		`fireflyiii/core:${image}`,
	);
	started.push(container);

	const deadline = Date.now() + START_TIMEOUT_MS;
	for (;;) {
		const status = await fetch(`${url}/health`).then(
			(response) => response.status,
			() => 0,
		);
		if (status === 200) break;
		if (Date.now() > deadline) throw new Error(`fireflyiii/core:${image} did not start in time`);
		await pause(2000);
	}

	const accessToken = await createAccessToken(url, container);
	const about = await fetch(`${url}/api/v1/about`, {
		headers: { accept: 'application/json', authorization: `Bearer ${accessToken}` },
	});
	/** @type {{ data?: { version?: string } }} */
	const { data } = await about.json();
	if (!about.ok || typeof data?.version !== 'string') {
		throw new Error(`The access token for ${url} does not work: HTTP ${about.status}`);
	}
	return { image, version: data.version, url, accessToken, container };
}

/** @param {import('vitest/node').TestProject} project */
export default async function setup(project) {
	const images = (process.env.FIREFLY_LIVE_VERSIONS ?? DEFAULT_VERSIONS)
		.split(',')
		.map((image) => image.trim())
		.filter((image) => image !== '');
	const keep = process.env.FIREFLY_LIVE_KEEP === '1';

	/** @type {string[]} */
	const containers = [];
	const remove = async () => {
		if (containers.length > 0) await docker('rm', '--force', ...containers);
	};

	/** @type {LiveServer[]} */
	let servers;
	try {
		servers = await Promise.all(images.map((image) => start(image, containers)));
	} catch (error) {
		await remove().catch(() => undefined);
		throw error;
	}
	project.provide('fireflyServers', servers);
	for (const server of servers) {
		console.log(`Firefly III ${server.version} (fireflyiii/core:${server.image}) at ${server.url}`);
	}

	return async () => {
		if (keep) console.log(`Left running: ${containers.join(', ')}`);
		else await remove();
	};
}
