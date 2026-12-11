import type { IDataObject, INodeProperties, INodePropertyOptions } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';

import { countCsvRecords } from '../../nodes/FireFlyIII/actions/report/exportData';
import { router } from '../../nodes/FireFlyIII/actions/router';
import { Fireflyiii } from '../../nodes/FireFlyIII/Fireflyiii.node';
import { failure } from '../support/expect-error';
import { fakeExecute, httpError } from '../support/fake-context';
import type { FakeReply, FakeSetup } from '../support/fake-context';
import { DateTime } from '../support/luxon.mjs';

const API = 'https://firefly.test/api/v1';

async function run(setup: FakeSetup) {
	const { context, requests } = fakeExecute(setup);
	const [output] = await router.call(context);
	return { output, json: output.map((item) => item.json), requests, options: requests[0]?.options };
}

/** The message of an operation that must fail before anything is sent. */
async function refusal(setup: FakeSetup): Promise<string> {
	const { context, requests } = fakeExecute(setup);
	const error = await failure(router.call(context));
	expect(requests).toHaveLength(0);
	return error.message;
}

const properties = new Fireflyiii().description.properties;

function parametersOf(operation: string): INodeProperties[] {
	return properties.filter((property) => {
		const show = property.displayOptions?.show ?? {};
		return (show.resource ?? []).includes('report') && (show.operation ?? []).includes(operation);
	});
}

const optionsOf = (property: INodeProperties | undefined) =>
	(property?.options ?? []) as INodePropertyOptions[];
const membersOf = (property: INodeProperties | undefined) =>
	((property?.options ?? []) as INodeProperties[]).map((option) => option.displayName);
const sorted = (names: string[]) => [...names].sort((a, b) => a.localeCompare(b));

describe('Report: what the form offers', () => {
	it('registers its four operations', () => {
		const operation = properties.find(
			(property) =>
				property.name === 'operation' &&
				(property.displayOptions?.show?.resource ?? []).includes('report'),
		);
		expect(
			optionsOf(operation).map((option) => [option.name, option.value, option.action]),
		).toEqual([
			['Export Data', 'exportData', 'Export data'],
			['Get Chart', 'getChart', 'Get chart data'],
			['Get Insight', 'getInsight', 'Get insight'],
			['Get Summary', 'getSummary', 'Get summary'],
		]);
	});

	it('lists the options of every list and the members of every collection in alphabetical order', () => {
		for (const operation of ['exportData', 'getChart', 'getInsight', 'getSummary']) {
			for (const property of parametersOf(operation)) {
				if (property.type === 'options') {
					const names = optionsOf(property).map((option) => option.name);
					expect(names, property.name).toEqual(sorted(names));
				}
				if (property.type === 'collection') {
					const names = membersOf(property);
					expect(names, property.name).toEqual(sorted(names));
				}
			}
		}
	});

	it('gives every option and every member of a collection a description', () => {
		for (const operation of ['exportData', 'getChart', 'getInsight', 'getSummary']) {
			for (const property of parametersOf(operation)) {
				for (const option of property.options ?? []) {
					const text = 'description' in option ? option.description : undefined;
					expect(text, `${property.name}: ${option.name}`).toBeTruthy();
				}
			}
		}
	});
});

// ---------------------------------------------------------------------------

const csv = 'user_id,account_id,name\n1,1,"Checking"\n1,2,"Savings"\n';
const download = (text = csv, name = '2026-12-11-14-14-31-export-accounts.csv'): FakeReply => ({
	headers: {
		'content-type': 'application/octet-stream',
		'content-disposition': `attachment; filename=${name}`,
	},
	body: Buffer.from(text, 'utf8'),
});
const exportOf = (dataToExport: string, rest: IDataObject = {}): IDataObject => ({
	resource: 'report',
	operation: 'exportData',
	dataToExport,
	...rest,
});

describe('Report: Export Data', () => {
	it('offers the eight exports that work, and filters for transactions only', () => {
		const data = parametersOf('exportData').find((property) => property.name === 'dataToExport');
		expect(data?.noDataExpression).toBe(true);
		// Not piggy banks: that export answers HTTP 500 when a piggy bank exists.
		expect(optionsOf(data).map((option) => option.value)).toEqual([
			'accounts',
			'bills',
			'budgets',
			'categories',
			'recurring',
			'rules',
			'tags',
			'transactions',
		]);

		const filters = parametersOf('exportData').filter((property) => property.name === 'filters');
		expect(filters).toHaveLength(1);
		expect(filters[0].displayOptions?.show?.dataToExport).toEqual(['transactions']);
		expect(membersOf(filters[0])).toEqual(['Account IDs', 'End Date', 'Start Date']);
	});

	it.each(['accounts', 'bills', 'budgets', 'categories', 'recurring', 'rules', 'tags'])(
		'asks for the export of %s as a file, without a query',
		async (data) => {
			const { options, requests } = await run({
				// Filters left over from an export of transactions are not sent.
				parameters: exportOf(data, { filters: { startDate: '2026-01-01', accountIds: '1' } }),
				reply: () => download(),
			});
			expect(requests).toHaveLength(1);
			expect(options).toEqual({
				method: 'GET',
				url: `${API}/data/export/${data}`,
				headers: { Accept: 'application/json' },
				json: true,
				returnFullResponse: true,
				disableFollowRedirect: true,
				encoding: 'arraybuffer',
			});
		},
	);

	it('returns the file as binary data, and says in the JSON what it holds', async () => {
		const { output } = await run({ parameters: exportOf('accounts'), reply: () => download() });
		expect(output).toEqual([
			{
				json: {
					exported: 'accounts',
					fileName: '2026-12-11-14-14-31-export-accounts.csv',
					mimeType: 'text/csv',
					size: Buffer.byteLength(csv),
					rows: 2,
				},
				binary: {
					data: {
						data: Buffer.from(csv).toString('base64'),
						mimeType: 'text/csv',
						fileName: '2026-12-11-14-14-31-export-accounts.csv',
					},
				},
				pairedItem: { item: 0 },
			},
		]);
	});

	it('never puts the text of the file in the JSON', async () => {
		const { json } = await run({ parameters: exportOf('accounts'), reply: () => download() });
		expect(JSON.stringify(json)).not.toContain('Checking');
	});

	it('puts the file in the binary field named in the options', async () => {
		const { output } = await run({
			parameters: exportOf('tags', { options: { binaryPropertyName: ' export ' } }),
			reply: () => download(),
		});
		expect(Object.keys(output[0].binary ?? {})).toEqual(['export']);

		const blank = await run({
			parameters: exportOf('tags', { options: { binaryPropertyName: '  ' } }),
			reply: () => download(),
		});
		expect(Object.keys(blank.output[0].binary ?? {})).toEqual(['data']);
	});

	it('names the file itself when the server does not', async () => {
		const { output } = await run({
			parameters: exportOf('recurring'),
			reply: () => ({
				headers: { 'content-disposition': 'attachment' },
				body: Buffer.from('id\n'),
			}),
		});
		expect(output[0].json).toMatchObject({ fileName: 'recurring.csv', rows: 0 });
		expect(output[0].binary?.data.fileName).toBe('recurring.csv');
	});

	it('exports one file per input item, each paired to its item', async () => {
		const { output, requests } = await run({
			parameters: [exportOf('accounts'), exportOf('tags')],
			items: [{}, {}],
			reply: (_request, index) => download(index === 0 ? csv : 'id\n', `export-${index}.csv`),
		});
		expect(requests.map((request) => request.options.url)).toEqual([
			`${API}/data/export/accounts`,
			`${API}/data/export/tags`,
		]);
		expect(output.map((item) => [item.json.fileName, item.json.rows, item.pairedItem])).toEqual([
			['export-0.csv', 2, { item: 0 }],
			['export-1.csv', 0, { item: 1 }],
		]);
	});

	it('sends the trace ID', async () => {
		const traceId = '123e4567-e89b-12d3-a456-426614174000';
		const { options } = await run({
			parameters: exportOf('bills', { options: { traceId } }),
			reply: () => download(),
		});
		expect(options.headers).toEqual({ Accept: 'application/json', 'X-Trace-Id': traceId });
	});

	describe('of transactions', () => {
		const query = async (filters: IDataObject, timezone?: string) => {
			const { options } = await run({
				parameters: exportOf('transactions', { filters }),
				timezone,
				reply: () => download(),
			});
			return options.url.split('?')[1];
		};

		it('sends no range when none is given: Firefly III exports the last twelve months', async () => {
			const { options } = await run({
				parameters: exportOf('transactions'),
				reply: () => download(),
			});
			expect(options.url).toBe(`${API}/data/export/transactions`);
		});

		it('sends both ends of a range', async () => {
			expect(await query({ startDate: '2026-01-01', endDate: '2026-01-31' })).toBe(
				'start=2026-01-01&end=2026-01-31',
			);
		});

		// The server answers 422 to a start alone, and reads an end alone as the
		// end of the last twelve months.
		it('fills in the end that is missing', async () => {
			expect(await query({ startDate: '2026-01-01' })).toBe('start=2026-01-01&end=2038-01-16');
			expect(await query({ endDate: '2026-01-31' })).toBe('start=1970-01-03&end=2026-01-31');
		});

		// The server answers 422 to the same day at both ends.
		it('sends one day as a range that ends with its last second', async () => {
			expect(await query({ startDate: '2026-02-12', endDate: '2026-02-12' })).toBe(
				'start=2026-02-12&end=2026-02-12%2023%3A59%3A59',
			);
		});

		it('reads a date from an expression in the time zone of the workflow', async () => {
			const late = DateTime.fromISO('2026-01-31T23:30:00', { zone: 'America/New_York' });
			expect(
				await query({ startDate: '2026-01-01T00:00:00', endDate: late }, 'America/New_York'),
			).toBe('start=2026-01-01&end=2026-01-31');
		});

		// Unlike every other list of IDs: `accounts[]=1` is ignored here.
		it('sends the accounts as one comma-separated value', async () => {
			expect(await query({ accountIds: '1, 4' })).toBe('accounts=1%2C4');
			expect(await query({ accountIds: [7, '9'], startDate: '2026-01-01' })).toBe(
				'start=2026-01-01&end=2038-01-16&accounts=7%2C9',
			);
			expect(await query({ accountIds: 12 })).toBe('accounts=12');
		});

		it('refuses accounts that are not IDs, which the server would ignore', async () => {
			expect(
				await refusal({
					parameters: exportOf('transactions', { filters: { accountIds: 'Checking' } }),
				}),
			).toBe('\'Account IDs\' must be IDs separated by commas, such as 1,4, but got "Checking"');
		});

		it('refuses a date that is none', async () => {
			expect(
				await refusal({
					parameters: exportOf('transactions', { filters: { startDate: { year: 2026 } } }),
				}),
			).toBe("'Start Date' must be a date, but got an object");
			// The server does not refuse every text it cannot read as a date in a query.
			expect(
				await refusal({
					parameters: exportOf('transactions', { filters: { endDate: 'last month' } }),
				}),
			).toBe('\'End Date\' must be a date, but got "last month"');
		});
	});

	describe('when it fails', () => {
		it('refuses a web page that is answered in place of the file', async () => {
			const { context } = fakeExecute({
				parameters: exportOf('accounts'),
				reply: () => ({
					headers: { 'content-type': 'text/html; charset=UTF-8' },
					body: Buffer.from('<html>Sign in</html>'),
				}),
			});
			const error = await failure(router.call(context));
			expect(error.message).toBe('Firefly III did not answer with a file');
			expect(error.context.itemIndex).toBe(0);
		});

		it('passes on the error of the server, which arrives as bytes', async () => {
			const { context } = fakeExecute({
				parameters: exportOf('transactions', {
					filters: { startDate: '2026-02-28', endDate: '2026-02-01' },
				}),
				reply: () => {
					throw httpError(
						422,
						Buffer.from(
							JSON.stringify({
								message: 'The start must be a date before end.',
								errors: { start: ['The start must be a date before end.'] },
							}),
						),
					);
				},
			});
			const error = await failure(router.call(context));
			expect(error.message).toBe(
				"Firefly III rejected the data: 'start': The start must be a date before end.",
			);
		});

		it('leaves an error item without a file when the node is set to continue', async () => {
			const { context } = fakeExecute({
				parameters: exportOf('accounts'),
				items: [{}, {}],
				continueOnFail: true,
				reply: (_request, index) => {
					if (index === 0)
						throw httpError(500, Buffer.from('{"message":"Internal Firefly III Exception."}'));
					return download();
				},
			});
			const [output] = await router.call(context);
			expect(output[0]).toEqual({
				json: { error: 'Internal Firefly III Exception.' },
				pairedItem: { item: 0 },
			});
			expect(output[1].json).toMatchObject({ exported: 'accounts', rows: 2 });
			expect(output[1].pairedItem).toEqual({ item: 1 });
			expect(output[1].binary?.data.fileName).toBe('2026-12-11-14-14-31-export-accounts.csv');
		});

		it('refuses a kind of data it does not export', async () => {
			expect(await refusal({ parameters: exportOf('piggy-banks') })).toContain(
				"'Data to Export' must be one of accounts, bills,",
			);
		});
	});
});

describe('countCsvRecords', () => {
	it.each([
		['', 0],
		['\n', 0],
		['id,name\n', 1],
		['id,name', 1],
		['id,name\n1,a\n2,b\n', 3],
		['id,name\r\n1,a\r\n', 2],
		['id,name\n1,a', 2],
		// A line break inside quotes is part of a field.
		['id,notes\n1,"first line\nsecond line"\n2,x\n', 3],
		['id,notes\n1,"say ""hi""\nthere"\n', 2],
		['id,notes\n1,"a\n\nb"\n\n', 2],
		// Firefly III writes a quote after a backslash once, as PHP does.
		['id,notes\n1,"back\\"slash"\n2,x\n', 3],
		['id,notes\n1,"one\nwith \\" inside\nthree"\n2,x\n', 3],
		['id,notes\n1,"say \\"hi\\""\n2,x\n', 3],
		// A field that ends with a backslash, in the middle and at the end of a row.
		['id,notes,date\n1,"ends with\\",2031\n2,x,2031\n', 3],
		['id,notes\n1,"ends with\\"\n2,x\n', 3],
		['id,notes\n1,"ends with\\"\r\n2,x\r\n', 3],
		['id,notes\n1,"ends with\\"', 2],
		// Two backslashes are a pair, and the quote after them is an ordinary one.
		['id,notes\n1,"a\\\\""b\nc"\n2,x\n', 3],
		['id,notes\n1,"ends with two\\\\"\n2,x\n', 3],
		['id,notes\n1,"a\\\nb"\n2,x\n', 3],
		// Outside quotes a backslash is a character like any other.
		['id,notes\n1,a\\\n2,x\n', 3],
	])('counts the records of %j', (text, records) => {
		expect(countCsvRecords(Buffer.from(text))).toBe(records);
	});
});

// ---------------------------------------------------------------------------

const insight = (rest: IDataObject = {}): IDataObject => ({
	resource: 'report',
	operation: 'getInsight',
	insightScope: 'expense',
	expenseGroupBy: 'total',
	startDate: '2026-02-01',
	endDate: '2026-02-28',
	...rest,
});
const rows = (...list: IDataObject[]): FakeReply => ({
	headers: { 'content-type': 'application/json' },
	body: list,
});
const RANGE = 'start=2026-02-01&end=2026-02-28';

/** The 24 insights Firefly III has: scope, value of Group By, last part of the address. */
const INSIGHTS: Array<[string, string, string]> = [
	['expense', 'asset', 'asset'],
	['expense', 'bill', 'bill'],
	['expense', 'budget', 'budget'],
	['expense', 'category', 'category'],
	['expense', 'expense', 'expense'],
	['expense', 'tag', 'tag'],
	['expense', 'total', 'total'],
	['expense', 'noBill', 'no-bill'],
	['expense', 'noBudget', 'no-budget'],
	['expense', 'noCategory', 'no-category'],
	['expense', 'noTag', 'no-tag'],
	['income', 'asset', 'asset'],
	['income', 'category', 'category'],
	['income', 'revenue', 'revenue'],
	['income', 'tag', 'tag'],
	['income', 'total', 'total'],
	['income', 'noCategory', 'no-category'],
	['income', 'noTag', 'no-tag'],
	['transfer', 'asset', 'asset'],
	['transfer', 'category', 'category'],
	['transfer', 'tag', 'tag'],
	['transfer', 'total', 'total'],
	['transfer', 'noCategory', 'no-category'],
	['transfer', 'noTag', 'no-tag'],
];

describe('Report: Get Insight', () => {
	const parameters = parametersOf('getInsight');
	const groupsOf = (scope: string) =>
		parameters.find((property) => property.name === `${scope}GroupBy`);

	describe('what the form offers', () => {
		it('offers expenses, income and transfers', () => {
			const scope = parameters.find((property) => property.name === 'insightScope');
			expect(scope?.noDataExpression).toBe(true);
			expect(optionsOf(scope).map((option) => [option.name, option.value])).toEqual([
				['Expenses', 'expense'],
				['Income', 'income'],
				['Transfers', 'transfer'],
			]);
		});

		// Version 1 offered 36 combinations, 12 of which do not exist.
		it('offers exactly the 24 insights Firefly III has, the groups of each scope on their own', () => {
			const offered: Array<[string, string]> = [];
			for (const scope of ['expense', 'income', 'transfer']) {
				const groups = groupsOf(scope);
				expect(groups?.displayName).toBe('Group By');
				expect(groups?.noDataExpression).toBe(true);
				expect(groups?.displayOptions?.show?.insightScope).toEqual([scope]);
				for (const option of optionsOf(groups)) offered.push([scope, String(option.value)]);
				expect(optionsOf(groups).map((option) => option.value)).toContain(groups?.default);
			}
			expect(offered).toEqual(INSIGHTS.map(([scope, group]) => [scope, group]));
		});

		it('says what each group returns for its scope', () => {
			const described = (scope: string, value: string) =>
				optionsOf(groupsOf(scope)).find((option) => option.value === value)?.description;
			expect(described('expense', 'category')).toBe('Expenses per category');
			expect(described('income', 'revenue')).toBe('Income per revenue account');
			expect(described('transfer', 'total')).toBe('The sum of all transfers');
			expect(described('income', 'noTag')).toBe('The sum of the income without a tag');
		});

		it('asks for both dates', () => {
			for (const name of ['startDate', 'endDate']) {
				const date = parameters.find((property) => property.name === name);
				expect(date).toMatchObject({ type: 'dateTime', required: true });
			}
		});

		it('shows for each insight the filters its endpoint honours, and no other', () => {
			const collections = parameters.filter((property) => property.name === 'filters');
			const shownFor = (scope: string, group: string) =>
				collections.filter((collection) => {
					const show = collection.displayOptions?.show ?? {};
					return (
						(show.insightScope ?? []).includes(scope) &&
						(show[`${scope}GroupBy`] ?? []).includes(group)
					);
				});
			const extra: Record<string, string> = {
				bill: 'Bill IDs',
				budget: 'Budget IDs',
				category: 'Category IDs',
				tag: 'Tag IDs',
			};
			for (const [scope, group] of INSIGHTS) {
				const shown = shownFor(scope, group);
				expect(shown, `${scope} ${group}`).toHaveLength(1);
				expect(membersOf(shown[0]), `${scope} ${group}`).toEqual(
					group in extra ? ['Account IDs', extra[group]] : ['Account IDs'],
				);
			}
		});
	});

	describe('the request', () => {
		it.each(INSIGHTS)(
			'asks for %s grouped by %s at /insight/…/%s',
			async (scope, group, segment) => {
				const { options, requests } = await run({
					parameters: insight({ insightScope: scope, [`${scope}GroupBy`]: group }),
					reply: () => rows(),
				});
				expect(requests).toHaveLength(1);
				expect(options).toEqual({
					method: 'GET',
					url: `${API}/insight/${scope}/${segment}?${RANGE}`,
					headers: { Accept: 'application/json' },
					json: true,
					returnFullResponse: true,
					disableFollowRedirect: true,
				});
			},
		);

		it('reads the group of the chosen scope, not one left over from another', async () => {
			const { options } = await run({
				parameters: insight({
					insightScope: 'income',
					expenseGroupBy: 'bill',
					incomeGroupBy: 'revenue',
					transferGroupBy: 'tag',
				}),
				reply: () => rows(),
			});
			expect(options.url).toBe(`${API}/insight/income/revenue?${RANGE}`);
		});

		it('sends the accounts as a list', async () => {
			const { options } = await run({
				parameters: insight({ filters: { accountIds: '1, 4' } }),
				reply: () => rows(),
			});
			expect(options.url).toBe(
				`${API}/insight/expense/total?${RANGE}&accounts%5B%5D=1&accounts%5B%5D=4`,
			);
		});

		it.each([
			['expense', 'bill', 'billIds', 'bills'],
			['expense', 'budget', 'budgetIds', 'budgets'],
			['expense', 'category', 'categoryIds', 'categories'],
			['income', 'category', 'categoryIds', 'categories'],
			['transfer', 'category', 'categoryIds', 'categories'],
			['expense', 'tag', 'tagIds', 'tags'],
			['income', 'tag', 'tagIds', 'tags'],
			['transfer', 'tag', 'tagIds', 'tags'],
		])('narrows %s by %s with the IDs in %s', async (scope, group, parameter, name) => {
			const { options } = await run({
				parameters: insight({
					insightScope: scope,
					[`${scope}GroupBy`]: group,
					filters: { accountIds: 3, [parameter]: [7, '9'] },
				}),
				reply: () => rows(),
			});
			expect(options.url).toBe(
				`${API}/insight/${scope}/${group}?${RANGE}&accounts%5B%5D=3&${name}%5B%5D=7&${name}%5B%5D=9`,
			);
		});

		it('does not send a list of IDs the endpoint ignores', async () => {
			const { options } = await run({
				parameters: insight({
					expenseGroupBy: 'budget',
					// Left over from other groups.
					filters: { billIds: '1', categoryIds: '2', tagIds: '3', budgetIds: '4' },
				}),
				reply: () => rows(),
			});
			expect(options.url).toBe(`${API}/insight/expense/budget?${RANGE}&budgets%5B%5D=4`);

			const total = await run({
				parameters: insight({ filters: { billIds: '1', categoryIds: '2' } }),
				reply: () => rows(),
			});
			expect(total.options.url).toBe(`${API}/insight/expense/total?${RANGE}`);
		});

		it('takes one day as a range', async () => {
			const { options } = await run({
				parameters: insight({ startDate: '2026-02-12', endDate: '2026-02-12' }),
				reply: () => rows(),
			});
			expect(options.url).toBe(`${API}/insight/expense/total?start=2026-02-12&end=2026-02-12`);
		});

		it('reads dates from expressions in the time zone of the workflow', async () => {
			const { options } = await run({
				parameters: insight({
					startDate: DateTime.fromISO('2026-02-01T00:00:00', { zone: 'Europe/Berlin' }),
					endDate: '2026-02-28T23:30:00+01:00',
				}),
				timezone: 'Europe/Berlin',
				reply: () => rows(),
			});
			expect(options.url).toBe(`${API}/insight/expense/total?${RANGE}`);
		});

		it('sends the trace ID', async () => {
			const traceId = '123e4567-e89b-12d3-a456-426614174000';
			const { options } = await run({
				parameters: insight({ options: { traceId } }),
				reply: () => rows(),
			});
			expect(options.headers).toEqual({ Accept: 'application/json', 'X-Trace-Id': traceId });
		});
	});

	describe('what it refuses before the request', () => {
		it.each([
			[{ startDate: '' }, "'Start Date' is required"],
			[{ endDate: '' }, "'End Date' is required"],
			[{ startDate: '   ', endDate: null }, "'Start Date' is required"],
			// The server's own answer to this is "validation.after_or_equal".
			[
				{ startDate: '2026-03-01', endDate: '2026-02-01' },
				"'Start Date' must not be after 'End Date'",
			],
			// The server does not refuse every text it cannot read as a date in a query.
			[{ startDate: 'last month' }, '\'Start Date\' must be a date, but got "last month"'],
			[{ startDate: ['2026-02-01'] }, "'Start Date' must be a date, but got a list"],
			[
				{ filters: { accountIds: 'Checking' } },
				'\'Account IDs\' must be IDs separated by commas, such as 1,4, but got "Checking"',
			],
			// A tag is given by its ID here: the server ignores a name.
			[
				{ expenseGroupBy: 'tag', filters: { tagIds: 'groceries' } },
				'\'Tag IDs\' must be IDs separated by commas, such as 1,4, but got "groceries"',
			],
			[
				{ expenseGroupBy: 'category', filters: { categoryIds: '1;2' } },
				'\'Category IDs\' must be IDs separated by commas, such as 1,4, but got "1;2"',
			],
		])('%j', async (rest, message) => {
			expect(await refusal({ parameters: insight(rest) })).toBe(message);
		});

		it('refuses a group the scope does not have', async () => {
			// What version 1 offered, and the server answers with 404.
			expect(
				await refusal({ parameters: insight({ insightScope: 'income', incomeGroupBy: 'bill' }) }),
			).toBe(
				'\'Group By\' must be one of asset, category, revenue, tag, total, noCategory, noTag, but got "bill"',
			);
			expect(
				await refusal({
					parameters: insight({ insightScope: 'transfer', transferGroupBy: 'noBudget' }),
				}),
			).toContain("'Group By' must be one of asset, category, tag, total,");
		});
	});

	describe('the output', () => {
		const groceries = {
			id: '1',
			name: 'Groceries',
			difference: '-10.000000000000',
			difference_float: -10,
			currency_id: '1',
			currency_code: 'EUR',
		};
		const rent = { ...groceries, id: '2', name: 'Rent', currency_id: '2', currency_code: 'USD' };

		it('returns one item per row, as Firefly III sent it', async () => {
			const { output } = await run({
				parameters: insight({ expenseGroupBy: 'category' }),
				reply: () => rows(groceries, rent),
			});
			expect(output).toEqual([
				{ json: groceries, pairedItem: { item: 0 } },
				{ json: rent, pairedItem: { item: 0 } },
			]);
		});

		it('keeps what came in and what went out of a transfer', async () => {
			const row = {
				id: '2',
				name: 'Savings',
				difference: '25.000000000000',
				difference_float: 25,
				in: '30.000000000000',
				in_float: 30,
				out: '-5.000000000000',
				out_float: -5,
				currency_id: '1',
				currency_code: 'EUR',
			};
			const { json } = await run({
				parameters: insight({ insightScope: 'transfer', transferGroupBy: 'asset' }),
				reply: () => rows(row),
			});
			expect(json).toEqual([row]);
		});

		it('returns no item when nothing was spent', async () => {
			const { output } = await run({ parameters: insight(), reply: () => rows() });
			expect(output).toEqual([]);
		});

		it('pairs the rows of each input item with it', async () => {
			const { output, requests } = await run({
				parameters: [insight(), insight({ startDate: '2026-03-01', endDate: '2026-03-31' })],
				items: [{}, {}],
				reply: (_request, index) => (index === 0 ? rows(groceries, rent) : rows(rent)),
			});
			expect(requests).toHaveLength(2);
			expect(output.map((item) => [item.json.name, item.pairedItem])).toEqual([
				['Groceries', { item: 0 }],
				['Rent', { item: 0 }],
				['Rent', { item: 1 }],
			]);
		});

		it('passes on the refusal of the server', async () => {
			const { context } = fakeExecute({
				parameters: insight({ startDate: '2026-00-01' }),
				reply: () => {
					throw httpError(422, {
						message: 'The start is not a valid date.',
						errors: { start: ['The start is not a valid date.'] },
					});
				},
			});
			const error = await failure(router.call(context));
			expect(error.message).toBe(
				"Firefly III rejected the data: 'start': The start is not a valid date.",
			);
		});
	});
});

// ---------------------------------------------------------------------------

const PLAIN = {
	headers: { Accept: 'application/json' },
	json: true,
	returnFullResponse: true,
	disableFollowRedirect: true,
};
const TRACE = '123e4567-e89b-12d3-a456-426614174000';

/** A figure of the summary, as Firefly III sends it. */
const figure = (name: string, code: string, value: string): IDataObject => ({
	key: `${name}-in-${code}`,
	title: name,
	monetary_value: value,
	currency_id: code === 'EUR' ? '1' : '12',
	currency_code: code,
	currency_symbol: code === 'EUR' ? '€' : '$',
	currency_decimal_places: 2,
	value_parsed: value,
	sub_title: '',
});
const figures = (...list: IDataObject[]): FakeReply => ({
	headers: { 'content-type': 'application/json' },
	body: Object.fromEntries(list.map((entry) => [String(entry.key), entry])),
});
const summary = (rest: IDataObject = {}): IDataObject => ({
	resource: 'report',
	operation: 'getSummary',
	startDate: '2026-02-01',
	endDate: '2026-02-28',
	...rest,
});

describe('Report: Get Summary', () => {
	const balance = figure('balance', 'EUR', '-3.00');
	const worth = figure('net-worth', 'EUR', '120.00');
	const dollars = figure('balance', 'USD', '-4.00');

	it('asks for the summary of the range', async () => {
		const { options, requests } = await run({ parameters: summary(), reply: () => figures() });
		expect(requests).toHaveLength(1);
		expect(options).toEqual({ method: 'GET', url: `${API}/summary/basic?${RANGE}`, ...PLAIN });
	});

	it('returns one item with every figure under its key, as Firefly III sent it', async () => {
		const { output } = await run({
			parameters: summary(),
			reply: () => figures(balance, worth, dollars),
		});
		expect(output).toEqual([
			{
				json: { 'balance-in-EUR': balance, 'net-worth-in-EUR': worth, 'balance-in-USD': dollars },
				pairedItem: { item: 0 },
			},
		]);
	});

	it('gives one day the last second of that day as its end, which 6.4.0 needs', async () => {
		const { options } = await run({
			parameters: summary({ startDate: '2026-02-10T08:00:00', endDate: '2026-02-10T17:30:00' }),
			reply: () => figures(),
		});
		expect(options.url).toBe(`${API}/summary/basic?start=2026-02-10&end=2026-02-10%2023%3A59%3A59`);
	});

	it('takes the dates from expressions, in the timezone of the workflow', async () => {
		const { options } = await run({
			parameters: summary({
				startDate: DateTime.fromISO('2026-02-01T00:30:00', { zone: 'Europe/Amsterdam' }),
				endDate: new Date('2026-02-28T12:00:00Z'),
			}),
			timezone: 'Europe/Amsterdam',
			reply: () => figures(),
		});
		expect(options.url).toBe(`${API}/summary/basic?${RANGE}`);
	});

	it('sends the currency, and keeps only its figures where the server ignores it', async () => {
		const { options, json } = await run({
			parameters: summary({
				options: { currency: { __rl: true, mode: 'code', value: 'USD' }, traceId: TRACE },
			}),
			// What 6.7.17 does: every currency, whatever was asked for.
			reply: () => figures(balance, worth, dollars),
		});
		expect(options.url).toBe(`${API}/summary/basic?${RANGE}&currency_code=USD`);
		expect(options.headers).toEqual({ Accept: 'application/json', 'X-Trace-Id': TRACE });
		expect(json).toEqual([{ 'balance-in-USD': dollars }]);
	});

	it('tells the codes of currencies apart by their case, as 6.4.0 does', async () => {
		const { json } = await run({
			parameters: summary({ options: { currency: { __rl: true, mode: 'code', value: 'usd' } } }),
			reply: () => figures(balance, dollars),
		});
		expect(json).toEqual([{}]);
	});

	it('returns one item without figures when the server has none', async () => {
		// What 6.4.0 answers for a currency that is not in use: an empty list.
		const { output } = await run({
			parameters: summary({ options: { currency: { __rl: true, mode: 'code', value: 'JPY' } } }),
			reply: () => ({ headers: { 'content-type': 'application/json' }, body: [] }),
		});
		expect(output).toEqual([{ json: {}, pairedItem: { item: 0 } }]);
	});

	it.each([
		[{ startDate: '' }, "'Start Date' is required"],
		[{ endDate: '' }, "'End Date' is required"],
		[
			{ startDate: '2026-03-01', endDate: '2026-02-01' },
			"'Start Date' must not be after 'End Date'",
		],
		[{ endDate: 'yesterday' }, '\'End Date\' must be a date, but got "yesterday"'],
		[{ options: { traceId: 'abc' } }, '\'Trace ID\' must be a UUID, but got "abc"'],
	])('refuses %j before the request', async (rest, message) => {
		expect(await refusal({ parameters: summary(rest) })).toContain(message);
	});

	it('passes on the refusal of the server', async () => {
		const { context } = fakeExecute({
			parameters: summary(),
			reply: () => {
				throw httpError(422, {
					message: 'The start must be a date before end.',
					errors: { start: ['The start must be a date before end.'] },
				});
			},
		});
		const error = await failure(router.call(context));
		expect(error.message).toContain('The start must be a date before end.');
		expect(error.message).not.toContain('firefly.test');
	});
});

// ---------------------------------------------------------------------------

const chart = (rest: IDataObject = {}): IDataObject => ({
	resource: 'report',
	operation: 'getChart',
	chart: 'accountBalances',
	startDate: '2026-02-01',
	endDate: '2026-02-28',
	...rest,
});
const set = (label: string, entries: IDataObject, rest: IDataObject = {}): IDataObject => ({
	label,
	currency_id: '1',
	currency_code: 'EUR',
	start_date: '2026-02-01T00:00:00+00:00',
	end_date: '2026-02-28T23:59:59+00:00',
	type: 'line',
	period: '1M',
	entries,
	...rest,
});

describe('Report: Get Chart', () => {
	it.each([
		['accountBalances', 'account/overview'],
		['budgets', 'budget/overview'],
		['categories', 'category/overview'],
		['earnedAndSpent', 'balance/balance'],
	])('asks for the chart %s at /chart/%s', async (value, address) => {
		const { options, requests } = await run({
			parameters: chart({ chart: value }),
			reply: () => rows(),
		});
		expect(requests).toHaveLength(1);
		expect(options).toEqual({ method: 'GET', url: `${API}/chart/${address}?${RANGE}`, ...PLAIN });
	});

	it('offers the four charts, and the account options for two of them', () => {
		const parameters = parametersOf('getChart');
		const charts = parameters.find((property) => property.name === 'chart');
		expect(optionsOf(charts).map((option) => option.value)).toEqual([
			'accountBalances',
			'budgets',
			'categories',
			'earnedAndSpent',
		]);
		const collections = parameters.filter((property) => property.name === 'options');
		expect(
			collections.map((property) => [property.displayOptions?.show?.chart, membersOf(property)]),
		).toEqual([
			[
				['accountBalances', 'earnedAndSpent'],
				['Account IDs', 'Accounts to Include', 'Period', 'Trace ID'],
			],
			[['budgets', 'categories'], ['Trace ID']],
		]);
	});

	it('returns one item per set, as Firefly III sent it', async () => {
		const checking = set('Checking', { '2026-02-01T00:00:00+00:00': '10.00' });
		const savings = set('Savings', { '2026-02-01T00:00:00+00:00': '0' });
		const { output } = await run({ parameters: chart(), reply: () => rows(checking, savings) });
		expect(output).toEqual([
			{ json: checking, pairedItem: { item: 0 } },
			{ json: savings, pairedItem: { item: 0 } },
		]);
	});

	it('returns no item when the chart is empty', async () => {
		const { output } = await run({ parameters: chart(), reply: () => rows() });
		expect(output).toEqual([]);
	});

	it.each(['accountBalances', 'earnedAndSpent'])(
		'sends the accounts as a list, the period and the trace ID for %s',
		async (value) => {
			const { options } = await run({
				parameters: chart({
					chart: value,
					options: { accountIds: '1, 4', chartPeriod: '1W', traceId: TRACE },
				}),
				reply: () => rows(),
			});
			expect(options.url).toMatch(
				new RegExp(
					`^${API}/chart/[a-z]+/[a-z]+\\?${RANGE}&accounts%5B%5D=1&accounts%5B%5D=4&period=1W$`,
				),
			);
			expect(options.headers).toEqual({ Accept: 'application/json', 'X-Trace-Id': TRACE });
		},
	);

	it('sends the kind of accounts to include', async () => {
		const { options } = await run({
			parameters: chart({ options: { preselectedAccounts: 'liabilities' } }),
			reply: () => rows(),
		});
		expect(options.url).toBe(`${API}/chart/account/overview?${RANGE}&preselected=liabilities`);
	});

	it.each(['budgets', 'categories'])(
		'leaves out what the chart %s does not read, also when it is left over from another chart',
		async (value) => {
			const { options } = await run({
				parameters: chart({
					chart: value,
					options: { accountIds: '1', preselectedAccounts: 'all', chartPeriod: '1W' },
				}),
				reply: () => rows(),
			});
			expect(options.url).toMatch(new RegExp(`/overview\\?${RANGE}$`));
		},
	);

	// 6.7.17 refuses the same day twice for these two, and both versions take the end with a time.
	it.each([
		['budgets', 'budget/overview', 'end=2026-02-10%2023%3A59%3A59'],
		['categories', 'category/overview', 'end=2026-02-10%2023%3A59%3A59'],
		// 6.4.0 answers HTTP 500 to these two when the end has a time.
		['accountBalances', 'account/overview', 'end=2026-02-10'],
		['earnedAndSpent', 'balance/balance', 'end=2026-02-10'],
	])('sends one day to the chart %s in the form it takes', async (value, address, end) => {
		const { options } = await run({
			parameters: chart({ chart: value, startDate: '2026-02-10', endDate: '2026-02-10' }),
			reply: () => rows(),
		});
		expect(options.url).toBe(`${API}/chart/${address}?start=2026-02-10&${end}`);
	});

	it.each([
		[
			{ chart: 'pie' },
			"'Chart' must be one of accountBalances, budgets, categories, earnedAndSpent",
		],
		[{ startDate: '' }, "'Start Date' is required"],
		[{ endDate: '' }, "'End Date' is required"],
		[
			{ startDate: '2026-03-01', endDate: '2026-02-01' },
			"'Start Date' must not be after 'End Date'",
		],
		[{ startDate: 'last month' }, '\'Start Date\' must be a date, but got "last month"'],
		[
			{ options: { accountIds: 'Checking' } },
			'\'Account IDs\' must be IDs separated by commas, such as 1,4, but got "Checking"',
		],
		[
			{ options: { chartPeriod: '2W' } },
			'\'Period\' must be one of 1D, 1W, 1M, 3M, 6M, 1Y, but got "2W"',
		],
		// The specification lists it, and the servers answer 422 to it.
		[
			{ options: { preselectedAccounts: 'empty' } },
			'\'Accounts to Include\' must be one of all, assets, liabilities, but got "empty"',
		],
		// Firefly III would ignore the IDs without a word.
		[
			{ options: { accountIds: '1', preselectedAccounts: 'assets' } },
			"'Account IDs' and 'Accounts to Include' cannot be used together",
		],
	])('refuses %j before the request', async (rest, message) => {
		expect(await refusal({ parameters: chart(rest) })).toContain(message);
	});

	it('pairs the sets of each input item with it', async () => {
		const { output } = await run({
			parameters: [chart(), chart({ chart: 'categories' })],
			items: [{}, {}],
			reply: (request) =>
				String(request.options.url).includes('/account/')
					? rows(set('Checking', {}))
					: rows(set('Food', { spent: '10', earned: '0' }, { type: 'bar', period: null })),
		});
		expect(output.map((item) => [item.json.label, item.pairedItem])).toEqual([
			['Checking', { item: 0 }],
			['Food', { item: 1 }],
		]);
	});
});
