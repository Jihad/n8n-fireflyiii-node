import type { IDataObject, INodeProperties, INodePropertyOptions } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';

import { router } from '../../nodes/FireFlyIII/actions/router';
import { Fireflyiii } from '../../nodes/FireFlyIII/Fireflyiii.node';
import { failure } from '../support/expect-error';
import { fakeExecute } from '../support/fake-context';
import type { FakeSetup } from '../support/fake-context';
import { DateTime } from '../support/luxon.mjs';

// Rule and Rule Group share their Test and Trigger, so they are tested together.

const API = 'https://firefly.test/api/v1';

async function run(setup: FakeSetup) {
	const { context, requests } = fakeExecute(setup);
	const [output] = await router.call(context);
	return { json: output.map((item) => item.json), requests, options: requests[0]?.options };
}

/** The message of an operation that must fail before anything is sent. */
async function refusal(setup: FakeSetup): Promise<string> {
	const { context, requests } = fakeExecute(setup);
	const error = await failure(router.call(context));
	expect(requests).toHaveLength(0);
	return error.message;
}

const picked = (value: string, mode = 'list') => ({ __rl: true, mode, value });

const onePage = (...records: IDataObject[]) => ({
	body: { data: records, meta: { pagination: { current_page: 1, total_pages: 1 } } },
});
const noContent = () => ({ statusCode: 204, headers: {}, body: '' });

const rule = {
	type: 'rules',
	id: '7',
	attributes: {
		title: 'Groceries',
		description: null,
		rule_group_id: '2',
		active: true,
		trigger: 'store-journal',
		triggers: [{ id: '1', type: 'description_contains', value: 'market' }],
		actions: [{ id: '1', type: 'set_category', value: 'Groceries' }],
	},
};
const simplifiedRule = {
	id: '7',
	title: 'Groceries',
	rule_group_id: '2',
	active: true,
	trigger: 'store-journal',
	triggers: [{ id: '1', type: 'description_contains', value: 'market' }],
	actions: [{ id: '1', type: 'set_category', value: 'Groceries' }],
};
const group = {
	type: 'rule_groups',
	id: '2',
	attributes: { title: 'Household', description: null, order: 1, active: true },
};
const simplifiedGroup = { id: '2', title: 'Household', order: 1, active: true };

const transaction = (id: string, ...descriptions: string[]) => ({
	type: 'transactions',
	id,
	attributes: {
		group_title: null,
		transactions: descriptions.map((description, index) => ({
			transaction_journal_id: `${id}${index}`,
			description,
			amount: '5',
			category_name: null,
		})),
	},
});

const properties = new Fireflyiii().description.properties;

/** The two resources, and what differs between them. */
const kinds = [
	{
		resource: 'rule',
		picker: 'ruleId',
		label: 'Rule',
		path: 'rules',
		record: rule,
		simplified: simplifiedRule,
		noun: 'rule',
	},
	{
		resource: 'ruleGroup',
		picker: 'ruleGroupId',
		label: 'Rule Group',
		path: 'rule-groups',
		record: group,
		simplified: simplifiedGroup,
		noun: 'rule group',
	},
];

function parametersOf(resource: string, operation: string): INodeProperties[] {
	return properties.filter((property) => {
		const show = property.displayOptions?.show ?? {};
		return (show.resource ?? []).includes(resource) && (show.operation ?? []).includes(operation);
	});
}

describe.each(kinds)('$label', ({ resource, picker, label, path, record, simplified, noun }) => {
	const params = (operation: string, rest: IDataObject = {}): IDataObject => ({
		resource,
		operation,
		...rest,
	});
	const one = (operation: string, rest: IDataObject = {}) =>
		params(operation, { [picker]: picked('7'), ...rest });

	describe('what the form offers', () => {
		it('registers the seven operations', () => {
			const operation = properties.find(
				(property) =>
					property.name === 'operation' &&
					(property.displayOptions?.show?.resource ?? []).includes(resource),
			);
			const options = (operation?.options ?? []) as INodePropertyOptions[];
			expect(options.map((option) => [option.name, option.value, option.action])).toEqual([
				['Create', 'create', `Create ${noun}`],
				['Delete', 'delete', `Delete ${noun}`],
				['Get', 'get', `Get ${noun}`],
				['Get Many', 'getAll', `Get many ${noun}s`],
				['Test', 'test', `Test ${noun}`],
				['Trigger', 'trigger', `Trigger ${noun}`],
				['Update', 'update', `Update ${noun}`],
			]);
		});

		it('lists the members of every collection in alphabetical order', () => {
			for (const operation of ['get', 'getAll', 'test', 'trigger']) {
				for (const property of parametersOf(resource, operation)) {
					if (property.type !== 'collection') continue;
					const names = ((property.options ?? []) as INodeProperties[]).map(
						(option) => option.displayName,
					);
					expect(names, `${operation}: ${property.name}`).toEqual(
						[...names].sort((a, b) => a.localeCompare(b)),
					);
				}
			}
		});

		it('offers the same three filters on Test and Trigger', () => {
			for (const operation of ['test', 'trigger']) {
				const filters = parametersOf(resource, operation).find(
					(property) => property.name === 'filters',
				);
				expect(
					((filters?.options ?? []) as INodeProperties[]).map((option) => option.name),
				).toEqual(['accountIds', 'endDate', 'startDate']);
			}
		});

		// Seen on 6.4.0: a test without accounts finds nothing there.
		it('says on Test what older versions do without accounts', () => {
			const filters = parametersOf(resource, 'test').find(
				(property) => property.name === 'filters',
			);
			const accounts = ((filters?.options ?? []) as INodeProperties[]).find(
				(option) => option.name === 'accountIds',
			);
			expect(accounts?.description).toContain('older ones (seen on 6.4.0) find nothing.');
		});
	});

	describe('Get', () => {
		it('reads one record', async () => {
			const { json, options } = await run({
				parameters: one('get'),
				reply: () => ({ body: { data: record } }),
			});
			expect(options).toMatchObject({ method: 'GET', url: `${API}/${path}/7` });
			expect(json).toEqual([simplified]);
		});

		it('returns the record as Firefly III sent it when Output is Raw', async () => {
			const { json } = await run({
				parameters: one('get', { output: 'raw' }),
				reply: () => ({ body: { data: record } }),
			});
			expect(json).toEqual([record]);
		});

		it('refuses an empty picker and an ID that is not a number', async () => {
			expect(await refusal({ parameters: params('get', { [picker]: picked('') }) })).toBe(
				`'${label}' is required`,
			);
			expect(
				await refusal({ parameters: params('get', { [picker]: picked('../accounts/1', 'id') }) }),
			).toBe(`The ID in '${label}' must be a whole number, but got "../accounts/1"`);
		});
	});

	describe('Test', () => {
		it('asks for the transactions that would change, without filters', async () => {
			const { json, options } = await run({
				parameters: one('test'),
				reply: () => onePage(transaction('31', 'Market')),
			});
			expect(options).toMatchObject({
				method: 'GET',
				url: `${API}/${path}/7/test?limit=50&page=1`,
			});
			expect(json).toEqual([
				{
					id: '31',
					transactions: [{ transaction_journal_id: '310', description: 'Market', amount: '5' }],
				},
			]);
		});

		// Seen on 6.4.0 and 6.7.17: `accounts=1,4` gives HTTP 500, and dates in
		// a body are ignored.
		it('sends the dates and each account in the query', async () => {
			const { options } = await run({
				parameters: one('test', {
					returnAll: true,
					filters: {
						accountIds: '1, 4',
						startDate: '2026-01-01T00:00:00',
						endDate: '2026-01-31',
					},
				}),
				reply: () => onePage(),
			});
			expect(options.url).toBe(
				`${API}/${path}/7/test?start=2026-01-01&end=2026-01-31&accounts%5B%5D=1&accounts%5B%5D=4&limit=100&page=1`,
			);
			expect(options.body).toBeUndefined();
		});

		it('takes the accounts as a number or a list, and a date from an expression', async () => {
			for (const [accountIds, query] of [
				[4, 'accounts%5B%5D=4'],
				[[1, '4'], 'accounts%5B%5D=1&accounts%5B%5D=4'],
			] as const) {
				const { options } = await run({
					parameters: one('test', { filters: { accountIds } }),
					reply: () => onePage(),
				});
				expect(options.url).toBe(`${API}/${path}/7/test?${query}&limit=50&page=1`);
			}

			const { options } = await run({
				parameters: one('test', {
					filters: { startDate: DateTime.fromISO('2026-03-05T10:00:00', { zone: 'UTC' }) },
				}),
				reply: () => onePage(),
			});
			expect(options.url).toBe(`${API}/${path}/7/test?start=2026-03-05&limit=50&page=1`);
		});

		// Seen on 6.4.0 and 6.7.17: the server ignores `limit` and `page` here
		// and returns every match on one page.
		it('cuts the list to the limit itself', async () => {
			const everything = () =>
				onePage(transaction('1', 'a'), transaction('2', 'b'), transaction('3', 'c'));
			const limited = await run({ parameters: one('test', { limit: 2 }), reply: everything });
			expect(limited.json.map((item) => item.id)).toEqual(['1', '2']);
			expect(limited.requests).toHaveLength(1);

			const all = await run({ parameters: one('test', { returnAll: true }), reply: everything });
			expect(all.json.map((item) => item.id)).toEqual(['1', '2', '3']);
			expect(all.requests).toHaveLength(1);
		});

		it('returns one item per split when Split Out Splits is on', async () => {
			const { json } = await run({
				parameters: one('test', { options: { splitOut: true } }),
				reply: () => onePage(transaction('31', 'Market', 'Bakery')),
			});
			expect(json.map((item) => [item.transaction_id, item.description])).toEqual([
				['31', 'Market'],
				['31', 'Bakery'],
			]);
		});

		it('refuses an account that is not an ID, before any request', async () => {
			expect(
				await refusal({ parameters: one('test', { filters: { accountIds: '1,checking' } }) }),
			).toBe('\'Account IDs\' must be IDs separated by commas, such as 1,4, but got "checking"');
			expect(await refusal({ parameters: one('test', { filters: { accountIds: [1, {}] } }) })).toBe(
				"'Account IDs' must be IDs separated by commas, such as 1,4, but got an object",
			);
		});

		// Without accounts in the query, a trigger changes every account.
		it.each([['test'], ['trigger']])(
			'%s refuses Account IDs that were added and hold nothing',
			async (operation) => {
				for (const accountIds of ['', ' ', null]) {
					expect(await refusal({ parameters: one(operation, { filters: { accountIds } }) })).toBe(
						"'Account IDs' is empty",
					);
				}
				for (const accountIds of [',', []]) {
					expect(await refusal({ parameters: one(operation, { filters: { accountIds } }) })).toBe(
						"'Account IDs' must hold at least one ID, such as 1,4",
					);
				}
			},
		);

		it('refuses a range that ends before it starts', async () => {
			const message = await refusal({
				parameters: one('test', { filters: { startDate: '2026-03-01', endDate: '2026-01-01' } }),
			});
			expect(message).toBe("'Start Date' must not be after 'End Date'");
		});

		it('accepts one end of the range, and the same day at both ends', async () => {
			const open = await run({
				parameters: one('test', { filters: { endDate: '2026-01-31' } }),
				reply: () => onePage(),
			});
			expect(open.options.url).toBe(`${API}/${path}/7/test?end=2026-01-31&limit=50&page=1`);

			const day = await run({
				parameters: one('test', { filters: { startDate: '2026-01-31', endDate: '2026-01-31' } }),
				reply: () => onePage(),
			});
			expect(day.options.url).toBe(
				`${API}/${path}/7/test?start=2026-01-31&end=2026-01-31&limit=50&page=1`,
			);
		});
	});

	describe('Trigger', () => {
		it('runs without filters and reports success for the empty reply', async () => {
			const { json, options } = await run({ parameters: one('trigger'), reply: noContent });
			expect(options).toMatchObject({ method: 'POST', url: `${API}/${path}/7/trigger` });
			expect(json).toEqual([{ success: true }]);
		});

		// Audit D1: version 1 sent the range in the body, where the server does
		// not read it, and the rules ran on the whole history.
		it('sends the dates and the accounts in the query, not in the body', async () => {
			const { options } = await run({
				parameters: one('trigger', {
					filters: { accountIds: '1,4', startDate: '2026-01-01', endDate: '2026-01-31' },
				}),
				reply: noContent,
			});
			expect(options.url).toBe(
				`${API}/${path}/7/trigger?start=2026-01-01&end=2026-01-31&accounts%5B%5D=1&accounts%5B%5D=4`,
			);
			expect(options.body).toBeUndefined();
		});

		it('refuses a bad filter before anything runs', async () => {
			expect(
				await refusal({ parameters: one('trigger', { filters: { accountIds: 'all' } }) }),
			).toBe('\'Account IDs\' must be IDs separated by commas, such as 1,4, but got "all"');
			expect(
				await refusal({
					parameters: one('trigger', {
						filters: { startDate: '2026-03-01', endDate: '2026-01-01' },
					}),
				}),
			).toBe("'Start Date' must not be after 'End Date'");
			expect(await refusal({ parameters: params('trigger', { [picker]: picked('') }) })).toBe(
				`'${label}' is required`,
			);
		});

		it('sends the trace ID', async () => {
			const traceId = '123e4567-e89b-12d3-a456-426614174000';
			const { options } = await run({
				parameters: one('trigger', { options: { traceId } }),
				reply: noContent,
			});
			expect(options.headers).toMatchObject({ 'X-Trace-Id': traceId });
		});
	});

	it.each(['get', 'getAll', 'test', 'trigger'])(
		'%s sends a trace ID, and refuses one that is not a UUID',
		async (operation) => {
			const traceId = '123e4567-e89b-12d3-a456-426614174000';
			const { options } = await run({
				parameters: one(operation, { options: { traceId } }),
				reply: operation === 'trigger' ? noContent : () => onePage(record),
			});
			expect(options.headers).toMatchObject({ 'X-Trace-Id': traceId });
			expect(await refusal({ parameters: one(operation, { options: { traceId: 'abc' } }) })).toBe(
				'\'Trace ID\' must be a UUID, but got "abc"',
			);
		},
	);
});

describe('Rule: Get Many', () => {
	const params = (rest: IDataObject = {}): IDataObject => ({
		resource: 'rule',
		operation: 'getAll',
		...rest,
	});

	it('lists all rules by default', async () => {
		const { json, options } = await run({ parameters: params(), reply: () => onePage(rule) });
		expect(options.url).toBe(`${API}/rules?limit=50&page=1`);
		expect(json).toEqual([simplifiedRule]);
	});

	it('lists the rules of a rule group and of a bill', async () => {
		const ofGroup = await run({
			parameters: params({ ruleFilterBy: 'ruleGroup', ruleGroupId: picked('2'), limit: 5 }),
			reply: () => onePage(rule),
		});
		expect(ofGroup.options.url).toBe(`${API}/rule-groups/2/rules?limit=5&page=1`);

		const ofBill = await run({
			parameters: params({ ruleFilterBy: 'bill', billId: picked('9'), returnAll: true }),
			reply: () => onePage(rule),
		});
		expect(ofBill.options.url).toBe(`${API}/bills/9/rules?limit=100&page=1`);
	});

	it('asks for the record the filter needs', async () => {
		expect(
			await refusal({ parameters: params({ ruleFilterBy: 'ruleGroup', ruleGroupId: picked('') }) }),
		).toBe("'Rule Group' is required");
		expect(
			await refusal({ parameters: params({ ruleFilterBy: 'bill', billId: picked('') }) }),
		).toBe("'Bill' is required");
	});

	it('refuses a Filter By it does not know', async () => {
		expect(await refusal({ parameters: params({ ruleFilterBy: 'account' }) })).toBe(
			'\'Filter By\' must be one of bill, none, ruleGroup, but got "account"',
		);
	});

	// n8n keeps the value of a parameter when the resource changes to one with
	// a parameter of the same name, and no other Filter By offers these values.
	it('names its Filter By after the resource', () => {
		const names = parametersOf('rule', 'getAll').map((property) => property.name);
		expect(names).toContain('ruleFilterBy');
		expect(names).not.toContain('filterBy');
	});

	it('returns only the fields that were named', async () => {
		const { json } = await run({
			parameters: params({ output: 'selectedFields', fields: 'title, active' }),
			reply: () => onePage(rule),
		});
		expect(json).toEqual([{ id: '7', title: 'Groceries', active: true }]);
	});
});

describe('Rule Group: Get Many', () => {
	it('lists the rule groups, page by page', async () => {
		const { json, requests } = await run({
			parameters: { resource: 'ruleGroup', operation: 'getAll', returnAll: true },
			reply: (_request, index) => ({
				body: {
					data: [{ ...group, id: String(index + 1) }],
					meta: { pagination: { current_page: index + 1, total_pages: 2 } },
				},
			}),
		});
		expect(requests.map((request) => request.options.url)).toEqual([
			`${API}/rule-groups?limit=100&page=1`,
			`${API}/rule-groups?limit=100&page=2`,
		]);
		expect(json.map((item) => item.id)).toEqual(['1', '2']);
	});
});
