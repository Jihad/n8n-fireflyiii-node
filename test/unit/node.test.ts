import type { INodeProperties, INodePropertyOptions } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';

import { resources } from '../../nodes/FireFlyIII/actions/router';
import { Fireflyiii } from '../../nodes/FireFlyIII/Fireflyiii.node';
import packageJson from '../../package.json';

const node = new Fireflyiii();
const { description } = node;

const optionsOf = (property: INodeProperties | undefined) =>
	(property?.options ?? []) as INodePropertyOptions[];

const resourceProperty = description.properties.find((property) => property.name === 'resource');
const operationProperties = description.properties.filter(
	(property) => property.name === 'operation',
);
const resourceValues = optionsOf(resourceProperty).map((option) => String(option.value));

function operationsOf(resource: string): INodePropertyOptions[] {
	const property = operationProperties.find((candidate) =>
		(candidate.displayOptions?.show?.resource ?? []).includes(resource),
	);
	return optionsOf(property);
}

/** Every parameter, including those nested in collections and lists of fields. */
function allProperties(properties: INodeProperties[]): INodeProperties[] {
	const found: INodeProperties[] = [];
	for (const property of properties) {
		found.push(property);
		for (const option of property.options ?? []) {
			if ('values' in option) found.push(...allProperties(option.values));
			else if ('type' in option) found.push(...allProperties([option]));
		}
	}
	return found;
}

describe('node description', () => {
	it('keeps the node name and declares version 2 only', () => {
		expect(description.name).toBe('fireflyiii');
		expect(description.version).toBe(2);
		expect(description.usableAsTool).toBe(true);
	});

	it('offers exactly one credential for each authentication mode', () => {
		const authentication = description.properties.find(
			(property) => property.name === 'authentication',
		);
		expect(authentication?.default).toBe('accessToken');
		expect(optionsOf(authentication).map((option) => option.value)).toEqual([
			'accessToken',
			'oAuth2',
		]);
		expect(description.credentials).toEqual([
			{
				name: 'fireflyiiiApi',
				required: true,
				displayOptions: { show: { authentication: ['accessToken'] } },
			},
			{
				name: 'fireflyiiiOAuth2Api',
				required: true,
				displayOptions: { show: { authentication: ['oAuth2'] } },
			},
		]);
	});

	it('does not let an expression choose the credential, the resource or the operation', () => {
		const names = ['authentication', 'resource', 'operation'];
		const selectors = description.properties.filter((property) => names.includes(property.name));
		expect(selectors.length).toBeGreaterThanOrEqual(3);
		for (const property of selectors) {
			expect(property.noDataExpression, property.name).toBe(true);
		}
	});

	it('has a handler for every operation it shows, and shows every handler it has', () => {
		expect([...resourceValues].sort()).toEqual(Object.keys(resources).sort());
		for (const resource of resourceValues) {
			const shown = operationsOf(resource).map((option) => String(option.value));
			expect(shown.sort(), resource).toEqual(Object.keys(resources[resource]).sort());
		}
	});

	it('gives every operation an action label for the Actions panel', () => {
		for (const resource of resourceValues) {
			for (const operation of operationsOf(resource)) {
				expect(operation.action, `${resource}.${String(operation.value)}`).toBeTruthy();
				expect(operation.description, `${resource}.${String(operation.value)}`).toBeTruthy();
			}
		}
	});

	it('lists resources and operations in alphabetical order', () => {
		const sorted = (names: string[]) => [...names].sort((a, b) => a.localeCompare(b));
		const resourceNames = optionsOf(resourceProperty).map((option) => option.name);
		expect(resourceNames).toEqual(sorted(resourceNames));
		for (const resource of resourceValues) {
			const names = operationsOf(resource).map((option) => option.name);
			expect(names, resource).toEqual(sorted(names));
		}
	});

	it('names the default operation of each resource among its operations', () => {
		for (const property of operationProperties) {
			const values = optionsOf(property).map((option) => option.value);
			expect(values).toContain(property.default);
		}
	});

	it('backs every picker with a search method that exists', () => {
		const searchMethods = Object.keys(node.methods.listSearch);
		for (const property of allProperties(description.properties)) {
			for (const mode of property.modes ?? []) {
				const method = mode.typeOptions?.searchListMethod;
				if (method !== undefined) expect(searchMethods, property.name).toContain(method);
			}
		}
	});
});

describe('package manifest', () => {
	it('registers the node and both credentials from the build output', () => {
		expect(packageJson.n8n.nodes).toEqual(['dist/nodes/FireFlyIII/Fireflyiii.node.js']);
		expect(packageJson.n8n.credentials).toEqual([
			'dist/credentials/FireflyiiiApi.credentials.js',
			'dist/credentials/FireflyiiiOAuth2Api.credentials.js',
		]);
	});

	it('has no runtime dependencies and no install scripts', () => {
		expect('dependencies' in packageJson).toBe(false);
		const scripts = Object.keys(packageJson.scripts);
		for (const hook of ['preinstall', 'install', 'postinstall', 'prepare']) {
			expect(scripts).not.toContain(hook);
		}
	});
});
