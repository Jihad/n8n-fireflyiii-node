import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { RecordWithFiles } from '../../helpers/files';
import { asIdList, asTraceId, readCollection, readOption, readString } from '../../helpers/params';
import { asQueryDate, closeRange } from '../../helpers/ranges';
import { apiRequestFile } from '../../transport';
import type { QueryParams } from '../../transport';
import type { OperationRecord } from '../router';

const show = { resource: ['report'], operation: ['exportData'] };

/**
 * What can be exported: each value is the last part of the address.
 *
 * Piggy banks are not offered. `/data/export/piggy-banks` answers HTTP 500
 * ("Piggy bank repetitions are EOL") as soon as one piggy bank exists. Seen on
 * 6.4.0 and 6.7.17.
 */
const EXPORTS = [
	'accounts',
	'bills',
	'budgets',
	'categories',
	'recurring',
	'rules',
	'tags',
	'transactions',
] as const;

export const description: INodeProperties[] = [
	{
		displayName: 'Data to Export',
		name: 'dataToExport',
		type: 'options',
		noDataExpression: true,
		default: 'transactions',
		displayOptions: { show },
		options: [
			{ name: 'Accounts', value: 'accounts', description: 'One row per account, of every type' },
			{
				name: 'Bills',
				value: 'bills',
				description:
					'One row per bill. Newer versions of Firefly III leave out a bill that is not active.',
			},
			{
				name: 'Budgets',
				value: 'budgets',
				description: 'One row per limit of a budget. A budget without a limit is left out.',
			},
			{ name: 'Categories', value: 'categories', description: 'One row per category' },
			{
				name: 'Recurring Transactions',
				value: 'recurring',
				description: 'One row per recurring transaction, per repetition and per transaction of it',
			},
			{
				name: 'Rules',
				value: 'rules',
				description: 'One row per rule, per trigger and per action of it',
			},
			{ name: 'Tags', value: 'tags', description: 'One row per tag' },
			{
				name: 'Transactions',
				value: 'transactions',
				description: 'One row per split, of the last twelve months or between two dates',
			},
		],
	},
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add filter',
		default: {},
		displayOptions: { show: { ...show, dataToExport: ['transactions'] } },
		options: [
			{
				displayName: 'Account IDs',
				name: 'accountIds',
				type: 'string',
				default: '',
				placeholder: 'e.g. 1,4',
				description:
					'Export only the transactions of these asset accounts: their IDs, separated by commas. Firefly III ignores an ID that is not an asset account, and exports the transactions of every account when none of the IDs is one.',
			},
			{
				displayName: 'End Date',
				name: 'endDate',
				type: 'dateTime',
				default: '',
				description:
					"Export the transactions up to and including this day. Without a 'Start Date' and an 'End Date', Firefly III exports the last twelve months, up to today.",
			},
			{
				displayName: 'Start Date',
				name: 'startDate',
				type: 'dateTime',
				default: '',
				description:
					"Export the transactions from this day on. Without a 'Start Date' and an 'End Date', Firefly III exports the last twelve months, up to today.",
			},
		],
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: { show },
		options: [
			{
				displayName: 'Put Output File in Field',
				name: 'binaryPropertyName',
				type: 'string',
				default: 'data',
				placeholder: 'e.g. data',
				description: 'The name of the binary field of the output item that gets the file',
			},
			traceIdOption,
		],
	},
];

/**
 * The query of the transaction export.
 *
 * Without a range Firefly III exports the last twelve months, up to today. It
 * answers 422 to a start without an end, and reads an end without a start as
 * the end of those twelve months, so a missing end is filled in, with the same
 * days as for the lists of transactions and of categories. The export itself
 * takes days beyond them: seen with 1900 and 2100 on 6.4.0 and 6.7.17. It also
 * answers 422 to the same day at both ends: the last second of that day as the
 * end is accepted. A start after the end is left to the server, which says so.
 *
 * The accounts are one comma-separated value here, unlike everywhere else:
 * `accounts[]=1` is ignored. Seen on 6.4.0 and 6.7.17.
 */
function readFilters(context: IExecuteFunctions, itemIndex: number): QueryParams {
	const filters = readCollection(context, 'filters', itemIndex);
	const accounts = asIdList(context, filters.accountIds, itemIndex, 'Account IDs').join(',');
	const start = asQueryDate(context, filters.startDate, itemIndex, 'Start Date');
	const end = asQueryDate(context, filters.endDate, itemIndex, 'End Date');
	if (start === undefined && end === undefined) return { accounts };
	return { ...closeRange({ start, end }), accounts };
}

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const COMMA = 0x2c;
const LINE_FEED = 0x0a;
const CARRIAGE_RETURN = 0x0d;

/** Whether a quote at this place is followed by the end of its field. */
function endsField(csv: Buffer, index: number): boolean {
	const next = csv[index + 1];
	return next === undefined || next === COMMA || next === LINE_FEED || next === CARRIAGE_RETURN;
}

/**
 * The number of records in a CSV file, its header included. A line break
 * inside quotes belongs to a field, such as notes of several lines, so the
 * lines cannot be counted as they come. A quote inside a field is written
 * twice, which leaves the count as it was.
 *
 * Firefly III writes its files the way PHP does: inside quotes, a backslash
 * and the character after it are taken as they are, so a quote after a
 * backslash is written once. `back\"slash` becomes `"back\"slash"`. A field that
 * ends with a backslash looks the same, so a quote after a backslash closes
 * the field when a comma or the end of the line follows. A text that has
 * `\"` right before a comma or a line break is therefore counted wrong, which
 * no reader of such a file can avoid. Seen on 6.4.0 and 6.7.17.
 */
export function countCsvRecords(csv: Buffer): number {
	let records = 0;
	let quoted = false;
	let blank = true;
	for (let index = 0; index < csv.length; index++) {
		const byte = csv[index];
		if (byte === QUOTE) quoted = !quoted;
		if (byte === BACKSLASH && quoted) {
			// The character after the backslash is part of the text, unless it closes the field.
			if (!(csv[index + 1] === QUOTE && endsField(csv, index + 1))) index++;
			blank = false;
		} else if (byte === LINE_FEED && !quoted) {
			if (!blank) records++;
			blank = true;
		} else if (byte !== CARRIAGE_RETURN) {
			blank = false;
		}
	}
	return blank ? records : records + 1;
}

export async function execute(
	this: IExecuteFunctions,
	itemIndex: number,
): Promise<OperationRecord[]> {
	const data = readOption(
		this,
		'dataToExport',
		itemIndex,
		'Data to Export',
		EXPORTS,
		'transactions',
	);
	const options = readCollection(this, 'options', itemIndex);
	const property =
		readString(
			this,
			'options.binaryPropertyName',
			itemIndex,
			'Put Output File in Field',
			'data',
		).trim() || 'data';

	const file = await apiRequestFile(this, {
		method: 'GET',
		path: ['data', 'export', data],
		query: data === 'transactions' ? readFilters(this, itemIndex) : undefined,
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});

	// Firefly III sends every file as application/octet-stream. CSV is the only
	// format the export has.
	const fileName = file.fileName ?? `${data}.csv`;
	const mimeType = 'text/csv';
	// What was exported, never the text itself: it is in the file.
	const json: IDataObject = {
		exported: data,
		fileName,
		mimeType,
		size: file.data.length,
		rows: Math.max(0, countCsvRecords(file.data) - 1),
	};
	return [new RecordWithFiles(json, { [property]: { data: file.data, fileName, mimeType } })];
}
