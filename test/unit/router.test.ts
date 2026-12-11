import { NodeApiError, NodeOperationError } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';

import { router } from '../../nodes/FireFlyIII/actions/router';
import { failure } from '../support/expect-error';
import { fakeExecute, httpError } from '../support/fake-context';

const getInfo = { resource: 'system', operation: 'getInfo' };

describe('router', () => {
	it('returns one output item per record, paired to its input item', async () => {
		const { context, requests } = fakeExecute({
			parameters: getInfo,
			items: [{}, {}],
			reply: (_request, index) => ({ body: { data: { version: `6.4.${index}` } } }),
		});

		const [output] = await router.call(context);

		expect(requests).toHaveLength(2);
		expect(output).toEqual([
			{ json: { version: '6.4.0' }, pairedItem: { item: 0 } },
			{ json: { version: '6.4.1' }, pairedItem: { item: 1 } },
		]);
	});

	it('stops at the failing item and names it', async () => {
		const { context, requests } = fakeExecute({
			parameters: getInfo,
			items: [{}, {}, {}],
			reply: (_request, index) => {
				if (index === 1) throw httpError(404, { message: 'Resource not found' });
				return { body: { data: { ok: true } } };
			},
		});

		const error = await failure(router.call(context));

		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('Resource not found');
		expect(error.context.itemIndex).toBe(1);
		expect(requests).toHaveLength(2);
	});

	it('keeps going after a failure when the node is set to continue', async () => {
		const { context } = fakeExecute({
			parameters: getInfo,
			items: [{}, {}, {}],
			continueOnFail: true,
			reply: (_request, index) => {
				if (index === 1) {
					throw httpError(422, {
						message: 'The given data was invalid.',
						errors: { date: ['Not a date.'] },
					});
				}
				return { body: { data: { ok: true } } };
			},
		});

		const [output] = await router.call(context);

		expect(output).toHaveLength(3);
		expect(output[0]).toEqual({ json: { ok: true }, pairedItem: { item: 0 } });
		expect(output[2]).toEqual({ json: { ok: true }, pairedItem: { item: 2 } });
		// Exactly this shape reaches the error output on every supported n8n version.
		expect(output[1]).toEqual({
			json: { error: 'Firefly III rejected the data: date: Not a date.' },
			pairedItem: { item: 1 },
		});
	});

	it('turns a bad parameter into an error item too', async () => {
		const { context, requests } = fakeExecute({
			parameters: [getInfo, { ...getInfo, options: { traceId: 'not-a-uuid' } }],
			items: [{}, {}],
			continueOnFail: true,
			reply: () => ({ body: { data: { ok: true } } }),
		});

		const [output] = await router.call(context);

		expect(requests).toHaveLength(1);
		expect(output[1]).toEqual({
			json: { error: 'Trace ID must be a UUID, but got "not-a-uuid"' },
			pairedItem: { item: 1 },
		});
	});

	it('rejects an operation the resource does not have', async () => {
		const { context, requests } = fakeExecute({
			parameters: { resource: 'system', operation: 'listAccounts' },
		});
		const error = await failure(router.call(context));
		expect(error.message).toBe(
			'The operation "listAccounts" is not supported for the resource "system"',
		);
		expect(error.context.itemIndex).toBe(0);
		expect(requests).toHaveLength(0);
	});

	it('refuses to run a node saved by version 1 of the package', async () => {
		const { context, requests } = fakeExecute({
			typeVersion: 1,
			parameters: { resource: 'about', operation: 'getSystemInfo' },
		});
		const error = await failure(router.call(context));
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toContain('created with n8n-nodes-fireflyiii 1.x');
		expect(error.description).toContain('n8n-nodes-fireflyiii@1.1.0');
		expect(requests).toHaveLength(0);
	});

	it('turns every item into an error item for a version 1 node that is set to continue', async () => {
		// Throwing would make n8n pass the input items on as if the call had worked.
		const { context, requests } = fakeExecute({
			typeVersion: 1,
			continueOnFail: true,
			items: [{}, {}],
			parameters: { resource: 'about', operation: 'getSystemInfo' },
		});
		const [output] = await router.call(context);
		const error = 'This node was created with n8n-nodes-fireflyiii 1.x and cannot run on version 2';
		expect(output).toEqual([
			{ json: { error }, pairedItem: { item: 0 } },
			{ json: { error }, pairedItem: { item: 1 } },
		]);
		expect(requests).toHaveLength(0);
	});

	it('wraps an unexpected error with the node and the item', async () => {
		const { context } = fakeExecute({
			parameters: getInfo,
			reply: () => {
				throw new TypeError('boom');
			},
		});
		const error = await failure(router.call(context));
		expect(error.context.itemIndex).toBe(0);
		expect(error.message).not.toBe('');
	});
});
