import { describe, expect, it } from 'vitest';

import { router } from '../../nodes/FireFlyIII/actions/router';
import { fakeExecute } from '../support/fake-context';
import type { FakeSetup } from '../support/fake-context';

async function run(setup: FakeSetup) {
	const { context, requests } = fakeExecute(setup);
	const [output] = await router.call(context);
	return { json: output.map((item) => item.json), options: requests[0]?.options };
}

const user = {
	type: 'users',
	id: '1',
	attributes: { email: 'someone@example.com', blocked: false, blocked_code: null, role: 'owner' },
	links: { self: 'https://firefly.test/api/v1/users/1' },
};

describe('System', () => {
	it('Get Info returns the versions', async () => {
		const { json, options } = await run({
			parameters: { resource: 'system', operation: 'getInfo' },
			reply: () => ({ body: { data: { version: '6.4.0', api_version: '6.4.0', os: 'Linux' } } }),
		});
		expect(options).toMatchObject({ method: 'GET', url: 'https://firefly.test/api/v1/about' });
		expect(json).toEqual([{ version: '6.4.0', api_version: '6.4.0', os: 'Linux' }]);
	});

	it('Get Info sends the trace ID', async () => {
		const traceId = '123e4567-e89b-12d3-a456-426614174000';
		const { options } = await run({
			parameters: { resource: 'system', operation: 'getInfo', options: { traceId } },
			reply: () => ({ body: { data: {} } }),
		});
		expect(options.headers).toMatchObject({ 'X-Trace-Id': traceId });
	});

	it('Get Current User returns a simplified user by default', async () => {
		const { json, options } = await run({
			parameters: { resource: 'system', operation: 'getCurrentUser' },
			reply: () => ({ body: { data: user } }),
		});
		expect(options).toMatchObject({ method: 'GET', url: 'https://firefly.test/api/v1/about/user' });
		expect(json).toEqual([
			{ id: '1', email: 'someone@example.com', blocked: false, role: 'owner' },
		]);
	});

	it('Get Current User can return the raw record or selected fields', async () => {
		const raw = await run({
			parameters: { resource: 'system', operation: 'getCurrentUser', output: 'raw' },
			reply: () => ({ body: { data: user } }),
		});
		expect(raw.json).toEqual([user]);

		const selected = await run({
			parameters: {
				resource: 'system',
				operation: 'getCurrentUser',
				output: 'selectedFields',
				fields: 'role',
			},
			reply: () => ({ body: { data: user } }),
		});
		expect(selected.json).toEqual([{ id: '1', role: 'owner' }]);
	});

	it('Run Cron Jobs puts the token in the path and returns the job results', async () => {
		const result = { recurring_transactions: { job_fired: true, job_succeeded: true } };
		const { json, options } = await run({
			parameters: { resource: 'system', operation: 'runCron', cliToken: ' d5ea6b5f/x ' },
			reply: () => ({ body: result }),
		});
		expect(options).toMatchObject({
			method: 'GET',
			url: 'https://firefly.test/api/v1/cron/d5ea6b5f%2Fx',
		});
		expect(json).toEqual([result]);
	});

	it('Run Cron Jobs sends the date as YYYY-MM-DD and force only when on', async () => {
		const on = await run({
			timezone: 'America/New_York',
			parameters: {
				resource: 'system',
				operation: 'runCron',
				cliToken: 'abc',
				options: { date: '2026-12-11T02:00:00.000Z', force: true },
			},
		});
		expect(on.options.url).toBe('https://firefly.test/api/v1/cron/abc?date=2026-12-10&force=true');

		const off = await run({
			parameters: {
				resource: 'system',
				operation: 'runCron',
				cliToken: 'abc',
				options: { force: false },
			},
		});
		expect(off.options.url).toBe('https://firefly.test/api/v1/cron/abc');
	});

	it('Run Cron Jobs refuses a date that is not one', async () => {
		const { context, requests } = fakeExecute({
			parameters: {
				resource: 'system',
				operation: 'runCron',
				cliToken: 'abc',
				options: { date: 'tomorrow' },
			},
		});
		await expect(router.call(context)).rejects.toThrow(
			'\'Date\' must be a date, but got "tomorrow"',
		);
		expect(requests).toHaveLength(0);
	});

	it('Run Cron Jobs requires the token', async () => {
		const { context, requests } = fakeExecute({
			parameters: { resource: 'system', operation: 'runCron', cliToken: '  ' },
		});
		await expect(router.call(context)).rejects.toThrow("'Command Line Token' is required");
		expect(requests).toHaveLength(0);
	});
});
