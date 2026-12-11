import type {
	IAuthenticate,
	ICredentialTestRequest,
	ICredentialType,
	IDataObject,
	IHttpRequestOptions,
	Icon,
	INodeProperties,
} from 'n8n-workflow';

interface HeaderRow {
	name?: unknown;
	value?: unknown;
}

/** The rows of the Custom Headers field, as n8n stores a list of name and value pairs. */
function readCustomHeaders(value: unknown): Array<{ name: string; value: string }> {
	if (typeof value !== 'object' || value === null) return [];
	const rows = (value as { headers?: unknown }).headers;
	if (!Array.isArray(rows)) return [];

	const headers: Array<{ name: string; value: string }> = [];
	for (const row of rows as HeaderRow[]) {
		const name = typeof row?.name === 'string' ? row.name.trim() : '';
		if (name === '') continue;
		headers.push({ name, value: typeof row.value === 'string' ? row.value : '' });
	}
	return headers;
}

export class FireflyiiiApi implements ICredentialType {
	name = 'fireflyiiiApi';

	displayName = 'Firefly III API';

	icon: Icon = {
		light: 'file:../icons/fireflyiii.svg',
		dark: 'file:../icons/fireflyiii.svg',
	};

	documentationUrl =
		'https://docs.firefly-iii.org/how-to/firefly-iii/features/api/#personal-access-tokens';

	properties: INodeProperties[] = [
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: '',
			placeholder: 'e.g. https://firefly.example.com',
			description:
				'The address of your Firefly III instance, without /api at the end. Use https:// if the instance redirects http:// to it.',
			required: true,
		},
		{
			displayName: 'Access Token',
			name: 'accessToken',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			description:
				'A Personal Access Token. Create one in Firefly III under Options > Profile > OAuth > Personal Access Tokens.',
			required: true,
		},
		{
			displayName: 'Custom Headers',
			name: 'customHeaders',
			type: 'fixedCollection',
			typeOptions: { multipleValues: true },
			placeholder: 'Add Header',
			default: {},
			description:
				'Extra headers sent with every request. Use them when a proxy protects the instance, for example CF-Access-Client-ID and CF-Access-Client-Secret for Cloudflare Access.',
			options: [
				{
					displayName: 'Header',
					name: 'headers',
					values: [
						{
							displayName: 'Name',
							name: 'name',
							type: 'string',
							default: '',
							placeholder: 'e.g. CF-Access-Client-Id',
						},
						{
							displayName: 'Value',
							name: 'value',
							type: 'string',
							typeOptions: { password: true },
							default: '',
						},
					],
				},
			],
		},
		{
			displayName: 'Ignore SSL Issues (Insecure)',
			name: 'ignoreSSLIssues',
			type: 'boolean',
			default: false,
			description:
				'Whether to connect even if the TLS certificate cannot be verified, as with a self-signed certificate',
		},
	];

	authenticate: IAuthenticate = async (credentials, requestOptions) => {
		const requestHeaders: IDataObject = requestOptions.headers ?? {};
		// A custom header never replaces one the request sets itself, nor the token,
		// nor a header that describes the connection rather than the caller.
		const taken = new Set([
			'authorization',
			'host',
			'content-length',
			'transfer-encoding',
			'connection',
		]);
		for (const name of Object.keys(requestHeaders)) taken.add(name.toLowerCase());

		const headers: IDataObject = {};
		for (const header of readCustomHeaders(credentials.customHeaders)) {
			if (taken.has(header.name.toLowerCase())) continue;
			headers[header.name] = header.value;
		}
		Object.assign(headers, requestHeaders);

		// A token pasted with its "Bearer " prefix or with line breaks still works.
		const token = String(credentials.accessToken ?? '')
			.replace(/^\s*Bearer\s+/i, '')
			.replace(/\s+/g, '');
		headers.Authorization = `Bearer ${token}`;

		const options: IHttpRequestOptions = { ...requestOptions, headers };
		if (credentials.ignoreSSLIssues === true) options.skipSslCertificateValidation = true;
		return options;
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL:
				'={{$credentials.baseUrl.trim().replace(/\\/+$/, "").replace(/\\/api(\\/v1)?$/i, "")}}',
			url: '/api/v1/about/user',
			headers: { Accept: 'application/json' },
			// A redirect means the Base URL is not the address the API answers on.
			// Requests that change data would fail on it, so the test fails too.
			disableFollowRedirect: true,
		},
	};
}
