import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import type { ShowFor } from '../../helpers/descriptions';
import { listProperties, outputProperties, traceIdOption } from '../../helpers/descriptions';
import {
	asBoolean,
	asDate,
	asIdList,
	asTraceId,
	readCollection,
	readLimit,
} from '../../helpers/params';
import { apiRequestAllItems, apiRequestNoContent } from '../../transport';
import type { QueryParams } from '../../transport';
import { FIELDS_DESCRIPTION, shapeTransactions, splitOutOption } from '../transaction/output';

/**
 * The transactions a rule or a rule group is tested on or run on: those of some
 * accounts, between two dates. Test and Trigger of both resources share this.
 */

const PLAIN_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** What each of the four operations says about its filters. */
export interface ScopeWording {
	/** "tested" or "changed". */
	done: string;
	/** What happens without any account, which is where the versions differ. No final period. */
	withoutAccounts: string;
}

export function scopeFilters(show: ShowFor, wording: ScopeWording): INodeProperties {
	return {
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add filter',
		default: {},
		displayOptions: { show },
		options: [
			{
				displayName: 'Account IDs',
				name: 'accountIds',
				type: 'string',
				default: '',
				placeholder: 'e.g. 1,4',
				description: `Only transactions of these accounts are ${wording.done}: IDs of asset accounts or liabilities, separated by commas. ${wording.withoutAccounts}.`,
			},
			{
				displayName: 'End Date',
				name: 'endDate',
				type: 'dateTime',
				default: '',
				description: `Only transactions up to this day are ${wording.done}`,
			},
			{
				displayName: 'Start Date',
				name: 'startDate',
				type: 'dateTime',
				default: '',
				description: `Only transactions from this day on are ${wording.done}`,
			},
		],
	};
}

/**
 * The filters as a query. Firefly III reads them from the query string only:
 * dates sent in the body are ignored, and the rule runs on every transaction.
 * Accounts must be `accounts[]=1&accounts[]=2`; one comma-separated value gives
 * HTTP 500. Seen on 6.4.0 and 6.7.17.
 */
export function readScope(context: IExecuteFunctions, itemIndex: number): QueryParams {
	const filters = readCollection(context, 'filters', itemIndex);
	const start = asDate(context, filters.startDate, itemIndex, 'Start Date');
	const end = asDate(context, filters.endDate, itemIndex, 'End Date');
	// The server's own answer to this is "validation.after_or_equal".
	if (
		start !== undefined &&
		end !== undefined &&
		PLAIN_DATE.test(start) &&
		PLAIN_DATE.test(end) &&
		start > end
	) {
		throw new NodeOperationError(
			context.getNode(),
			`Start Date ${start} is after End Date ${end}`,
			{ itemIndex },
		);
	}
	const accounts = asIdList(context, filters.accountIds, itemIndex, 'Account IDs');
	return { start, end, accounts: accounts.length > 0 ? accounts : undefined };
}

/** What follows the picker of a Test: the list size, the output and the options. */
export function testProperties(show: ShowFor, wording: ScopeWording): INodeProperties[] {
	return [
		...listProperties(show),
		...outputProperties(show, 'amount,description,date', FIELDS_DESCRIPTION),
		scopeFilters(show, wording),
		{
			displayName: 'Options',
			name: 'options',
			type: 'collection',
			placeholder: 'Add option',
			default: {},
			displayOptions: { show },
			options: [splitOutOption, traceIdOption],
		},
	];
}

/** What follows the picker of a Trigger. */
export function triggerProperties(show: ShowFor, wording: ScopeWording): INodeProperties[] {
	return [
		scopeFilters(show, wording),
		{
			displayName: 'Options',
			name: 'options',
			type: 'collection',
			placeholder: 'Add option',
			default: {},
			displayOptions: { show },
			options: [traceIdOption],
		},
	];
}

/**
 * The transactions a rule or a rule group would change. Firefly III ignores
 * `limit` and `page` here and answers with every match on one page, so the
 * list is cut to the limit after it arrives.
 */
export async function runTest(
	context: IExecuteFunctions,
	itemIndex: number,
	path: string[],
): Promise<IDataObject[]> {
	const options = readCollection(context, 'options', itemIndex);
	const records = await apiRequestAllItems(
		context,
		{
			method: 'GET',
			path,
			query: readScope(context, itemIndex),
			itemIndex,
			traceId: asTraceId(context, options.traceId, itemIndex),
		},
		readLimit(context, itemIndex),
	);
	const splitOut = asBoolean(context, options.splitOut, itemIndex, 'Split Out Splits') === true;
	return shapeTransactions(context, itemIndex, records, splitOut);
}

/** Runs a rule or a rule group. Firefly III answers with nothing. */
export async function runTrigger(
	context: IExecuteFunctions,
	itemIndex: number,
	path: string[],
): Promise<IDataObject[]> {
	const options = readCollection(context, 'options', itemIndex);
	await apiRequestNoContent(context, {
		method: 'POST',
		path,
		query: readScope(context, itemIndex),
		itemIndex,
		traceId: asTraceId(context, options.traceId, itemIndex),
	});
	return [{ success: true }];
}
