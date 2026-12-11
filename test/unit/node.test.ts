import { NodeHelpers } from 'n8n-workflow';
import type { INode, INodeParameters, INodeProperties, INodePropertyOptions } from 'n8n-workflow';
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
				// n8n's UX guidelines: an action label has no article ("Create account").
				expect(operation.action, `${resource}.${String(operation.value)}`).not.toMatch(
					/\b(a|an|the)\b/i,
				);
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

	it('tells two parameters of one name apart by a parameter that takes no expression', () => {
		// n8n picks the one that is shown. It cannot tell when the parameter that
		// decides is an expression, which is evaluated only when the node runs.
		const fixed = description.properties
			.filter((property) => property.noDataExpression === true)
			.map((property) => property.name);
		const showOf = (property: INodeProperties) => property.displayOptions?.show ?? {};
		const toldApart = (a: INodeProperties, b: INodeProperties) =>
			fixed.some((name) => {
				const [first, second] = [showOf(a)[name], showOf(b)[name]];
				if (first === undefined || second === undefined) return false;
				return !first.some((value) => second.includes(value));
			});

		const byName = new Map<string, INodeProperties[]>();
		for (const property of description.properties) {
			byName.set(property.name, [...(byName.get(property.name) ?? []), property]);
		}
		for (const [name, sameName] of byName) {
			sameName.forEach((property, index) => {
				for (const other of sameName.slice(index + 1)) {
					expect(toldApart(property, other), name).toBe(true);
				}
			});
		}
	});

	it('offers the same values wherever a list of options has the same name', () => {
		// n8n keeps the value of a parameter when the resource or the operation
		// changes to one that has a parameter of the same name in the same place.
		// With another list of values there, the value kept would not be among them.
		const lists = new Map<string, string>();
		const visit = (properties: INodeProperties[], parents: string[]) => {
			for (const property of properties) {
				const path = [...parents, property.name];
				if (property.type === 'options' || property.type === 'multiOptions') {
					const values = optionsOf(property)
						.map((option) => String(option.value))
						.sort()
						.join(', ');
					const key = path.join('.');
					expect(lists.get(key) ?? values, key).toBe(values);
					lists.set(key, values);
					continue;
				}
				for (const option of property.options ?? []) {
					if ('values' in option) visit(option.values, [...path, option.name]);
					else if ('type' in option) visit([option], path);
				}
			}
		};
		// The operation is the exception n8n itself makes: every resource has its own.
		visit(
			description.properties.filter((property) => property.name !== 'operation'),
			[],
		);
		expect(lists.size).toBeGreaterThan(5);
	});

	it('accepts an optional picker that was added and left empty', () => {
		// n8n checks the pattern of By ID on an empty value too.
		const issuesOf = (parameters: INodeParameters) => {
			const stub = { typeVersion: 2 };
			const filled = NodeHelpers.getNodeParameters(
				description.properties,
				parameters,
				true,
				false,
				stub,
				description,
			);
			const workflowNode: INode = {
				id: '1',
				name: 'Firefly III',
				type: 'n8n-nodes-fireflyiii.fireflyiii',
				typeVersion: 2,
				position: [0, 0],
				parameters: filled ?? {},
			};
			return NodeHelpers.getNodeParametersIssues(description.properties, workflowNode, description);
		};
		const empty = { __rl: true, mode: 'id', value: '' };
		const update = {
			resource: 'transaction',
			operation: 'update',
			transactionId: { __rl: true, mode: 'id', value: '7' },
			inputMode: 'single',
		};
		expect(issuesOf({ ...update, updateFields: { bill: empty, budget: empty } })).toBeNull();
		// A required picker left empty is still reported.
		expect(issuesOf({ ...update, transactionId: empty })?.parameters).toHaveProperty(
			'transactionId',
		);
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
	it('registers both nodes and both credentials from the build output', () => {
		expect(packageJson.n8n.nodes).toEqual([
			'dist/nodes/FireFlyIII/Fireflyiii.node.js',
			'dist/nodes/FireFlyIII/FireflyiiiTrigger.node.js',
		]);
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
