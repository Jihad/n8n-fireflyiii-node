import type { ICredentialType, Icon, INodeProperties } from 'n8n-workflow';

export class FireflyiiiOAuth2Api implements ICredentialType {
	name = 'fireflyiiiOAuth2Api';

	displayName = 'Firefly III OAuth2 API';

	icon: Icon = {
		light: 'file:../icons/fireflyiii.svg',
		dark: 'file:../icons/fireflyiii.svg',
	};

	documentationUrl = 'https://docs.firefly-iii.org/how-to/firefly-iii/features/api/';

	// n8n's generic OAuth2 credential runs the authorization flow and refreshes the token.
	extends = ['oAuth2Api'];

	properties: INodeProperties[] = [
		{
			displayName:
				'Firefly III is self-hosted, so every address below is the address of your own instance. Create the OAuth client in Firefly III under Options > Profile > OAuth. If a proxy with its own login protects the instance, use the Firefly III API credential with an access token instead.',
			name: 'notice',
			type: 'notice',
			default: '',
		},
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
			displayName: 'Client ID',
			name: 'clientId',
			description: 'The ID of the OAuth client, shown in the OAuth tab of your profile',
			type: 'string',
			default: '',
			required: true,
		},
		{
			displayName: 'Client Secret',
			name: 'clientSecret',
			description: 'The secret of the OAuth client, shown in the OAuth tab of your profile',
			type: 'string',
			typeOptions: {
				password: true,
			},
			required: true,
			default: '',
		},
		{
			displayName: 'Authorization URL',
			name: 'authUrl',
			type: 'string',
			default: '',
			placeholder: 'e.g. https://firefly.example.com/oauth/authorize',
			description:
				"The 'Base URL' followed by /oauth/authorize. Your browser opens this address, so it must be reachable from your computer.",
			required: true,
		},
		{
			displayName: 'Access Token URL',
			name: 'accessTokenUrl',
			type: 'string',
			default: '',
			placeholder: 'e.g. https://firefly.example.com/oauth/token',
			description:
				"The 'Base URL' followed by /oauth/token. The n8n server calls this address, so it must be reachable from n8n. It can differ from the host in the 'Authorization URL', for example inside a Docker network.",
			required: true,
		},
		{
			displayName: 'Ignore SSL Issues (Insecure)',
			name: 'ignoreSSLIssues',
			type: 'boolean',
			default: false,
			description:
				'Whether to connect even if the TLS certificate cannot be verified, as with a self-signed certificate',
		},
		{
			displayName: 'Grant Type',
			name: 'grantType',
			type: 'hidden',
			default: 'pkce',
		},
		{
			displayName: 'Scope',
			name: 'scope',
			type: 'hidden',
			default: '',
		},
		{
			displayName: 'Auth URI Query Parameters',
			name: 'authQueryParameters',
			type: 'hidden',
			default: '',
		},
		{
			displayName: 'Authentication',
			name: 'authentication',
			type: 'hidden',
			default: 'header',
		},
	];
}
