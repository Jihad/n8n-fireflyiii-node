import { readFileSync } from 'node:fs';

/**
 * @typedef {object} ExampleNode
 * @property {string} name
 * @property {string} type
 * @property {number} typeVersion
 * @property {Record<string, unknown>} parameters
 */

/**
 * @typedef {object} ExampleWorkflow
 * @property {ExampleNode[]} nodes
 * @property {Record<string, unknown>} connections
 */

/**
 * The workflows that the README gives as JSON to paste into n8n.
 *
 * @returns {ExampleWorkflow[]}
 */
export function readmeWorkflows() {
	const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
	const blocks = [...readme.matchAll(/```json\n([\s\S]*?)\n```/g)].map((match) => match[1]);
	return blocks.map((block) => JSON.parse(block)).filter((block) => Array.isArray(block.nodes));
}
