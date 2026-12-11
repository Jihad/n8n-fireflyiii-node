import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { listProperties, outputProperties, traceIdOption } from '../../helpers/descriptions';
import { readRecordId, recordLocator } from '../../helpers/locators';
import { shapeOutput } from '../../helpers/output';
import { asTraceId, readCollection, readLimit, readOption } from '../../helpers/params';
import { apiRequestAllItems } from '../../transport';
import { journalIdsOf } from '../transaction/journals';
import { LINK_EXAMPLE_FIELDS, LINK_FIELDS_DESCRIPTION } from './fields';

const show = { resource: ['transactionLink'], operation: ['getAll'] };

const FILTER_BY = ['all', 'transaction'] as const;

export const description: INodeProperties[] = [
	{
		displayName: 'Filter By',
		// Not `filterBy`: Transaction > Get Many has one with other values, and n8n
		// keeps the value of a parameter when the resource changes.
		name: 'transactionLinkFilterBy',
		type: 'options',
		noDataExpression: true,
		default: 'all',
		description: 'Whether to return every link or those of one transaction',
		displayOptions: { show },
		options: [
			{
				name: 'All Links',
				value: 'all',
				description: 'Every link between two transactions',
			},
			{
				name: 'Links of a Transaction',
				value: 'transaction',
				description:
					'The links of every split of one transaction, whichever side the transaction is on',
			},
		],
	},
	recordLocator({
		displayName: 'Transaction',
		name: 'transactionId',
		searchListMethod: 'searchTransactions',
		description: 'The transaction whose links to return',
		displayOptions: { show: { ...show, transactionLinkFilterBy: ['transaction'] } },
	}),
	...listProperties(show),
	...outputProperties(show, LINK_EXAMPLE_FIELDS, LINK_FIELDS_DESCRIPTION),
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

/**
 * The links of a transaction: those of each of its journals, each link once.
 * A link between two splits of the transaction is in the list of both.
 *
 * Each journal is asked for at most `limit` links. The links already collected
 * are fewer than that, so a journal that has enough of its own always fills
 * the list up to the limit, duplicates or not.
 */
async function linksOfTransaction(
	context: IExecuteFunctions,
	itemIndex: number,
	limit: number | undefined,
	traceId: string | undefined,
): Promise<IDataObject[]> {
	const transactionId = readRecordId(context, 'transactionId', itemIndex, 'Transaction');
	const journals = await journalIdsOf(context, transactionId, itemIndex, traceId);
	const links: IDataObject[] = [];
	const seen = new Set<string>();
	for (const journal of journals) {
		const rows = await apiRequestAllItems(
			context,
			{ method: 'GET', path: ['transaction-journals', journal, 'links'], itemIndex, traceId },
			limit,
		);
		for (const row of rows) {
			const id = typeof row.id === 'string' || typeof row.id === 'number' ? String(row.id) : '';
			if (id !== '' && seen.has(id)) continue;
			if (id !== '') seen.add(id);
			links.push(row);
			if (limit !== undefined && links.length >= limit) return links;
		}
	}
	return links;
}

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const filterBy = readOption(
		this,
		'transactionLinkFilterBy',
		itemIndex,
		'Filter By',
		FILTER_BY,
		'all',
	);
	const limit = readLimit(this, itemIndex);
	const options = readCollection(this, 'options', itemIndex);
	const traceId = asTraceId(this, options.traceId, itemIndex);
	const records =
		filterBy === 'transaction'
			? await linksOfTransaction(this, itemIndex, limit, traceId)
			: await apiRequestAllItems(
					this,
					{ method: 'GET', path: ['transaction-links'], itemIndex, traceId },
					limit,
				);
	return shapeOutput(this, itemIndex, records);
}
