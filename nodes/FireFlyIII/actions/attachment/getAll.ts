import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { listProperties, outputProperties, traceIdOption } from '../../helpers/descriptions';
import { readLocatorText, readRecordId, recordLocator } from '../../helpers/locators';
import { shapeOutput } from '../../helpers/output';
import { asTraceId, readCollection, readLimit, readOption } from '../../helpers/params';
import { apiRequestAllItems } from '../../transport';
import { tagSegment } from '../tag/segment';

const show = { resource: ['attachment'], operation: ['getAll'] };

/** A kind of record that can have attachments, with a list of its own. */
interface Parent {
	/** The value of Attached To. */
	value: string;
	displayName: string;
	description: string;
	/** The first part of the address, as in `/bills/{id}/attachments`. */
	segment: string;
	/** Name of the record picker. */
	parameter: string;
	searchListMethod: string;
	/** A tag is given by its name or its ID. */
	byName?: true;
}

/**
 * The seven lists Firefly III has besides the one of all attachments. Each of
 * them comes in pages. Checked on 6.4.0 and 6.7.17.
 */
const PARENTS: Parent[] = [
	{
		value: 'account',
		displayName: 'Account',
		description: 'The attachments of one account',
		segment: 'accounts',
		parameter: 'accountId',
		searchListMethod: 'searchAccounts',
	},
	{
		value: 'bill',
		displayName: 'Bill',
		description: 'The attachments of one bill',
		segment: 'bills',
		parameter: 'billId',
		searchListMethod: 'searchBills',
	},
	{
		value: 'budget',
		displayName: 'Budget',
		description: 'The attachments of one budget',
		segment: 'budgets',
		parameter: 'budgetId',
		searchListMethod: 'searchBudgets',
	},
	{
		value: 'category',
		displayName: 'Category',
		description: 'The attachments of one category',
		segment: 'categories',
		parameter: 'categoryId',
		searchListMethod: 'searchCategories',
	},
	{
		value: 'piggyBank',
		displayName: 'Piggy Bank',
		description: 'The attachments of one piggy bank',
		segment: 'piggy-banks',
		parameter: 'piggyBankId',
		searchListMethod: 'searchPiggyBanks',
	},
	{
		value: 'tag',
		displayName: 'Tag',
		description: 'The attachments of one tag',
		segment: 'tags',
		parameter: 'tag',
		searchListMethod: 'searchTags',
		byName: true,
	},
	{
		value: 'transaction',
		displayName: 'Transaction',
		description: 'The attachments of one transaction, of all its splits',
		segment: 'transactions',
		parameter: 'transactionId',
		searchListMethod: 'searchTransactions',
	},
];

const ANYTHING = 'anything';
const ATTACHED_TO = [ANYTHING, ...PARENTS.map((parent) => parent.value)];

export const description: INodeProperties[] = [
	{
		displayName: 'Attached To',
		name: 'attachedTo',
		type: 'options',
		// Decides which record picker is shown, so it takes no expression.
		noDataExpression: true,
		default: 'anything',
		description: 'Return the attachments of one record, or all of them',
		displayOptions: { show },
		options: [
			{ name: 'Anything', value: ANYTHING, description: 'All attachments' },
			...PARENTS.map((parent) => ({
				name: parent.displayName,
				value: parent.value,
				description: parent.description,
			})),
		].sort((a, b) => a.name.localeCompare(b.name)),
	},
	...PARENTS.map((parent) =>
		recordLocator({
			displayName: parent.displayName,
			name: parent.parameter,
			searchListMethod: parent.searchListMethod,
			enterBy: parent.byName ? 'nameOrId' : 'id',
			displayOptions: { show: { ...show, attachedTo: [parent.value] } },
		}),
	),
	...listProperties(show),
	...outputProperties(show, 'filename,title,size'),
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

/** Each kind of record has a list of its own. */
async function listPath(
	context: IExecuteFunctions,
	itemIndex: number,
	traceId: string | undefined,
): Promise<string[]> {
	const attachedTo = readOption(
		context,
		'attachedTo',
		itemIndex,
		'Attached To',
		ATTACHED_TO,
		ANYTHING,
	);
	const parent = PARENTS.find((candidate) => candidate.value === attachedTo);
	if (parent === undefined) return ['attachments'];

	const { parameter, displayName } = parent;
	const record = parent.byName
		? await tagSegment(
				context,
				readLocatorText(context, parameter, itemIndex, displayName),
				itemIndex,
				traceId,
			)
		: readRecordId(context, parameter, itemIndex, displayName);
	return [parent.segment, record, 'attachments'];
}

/**
 * The attachments, with what Firefly III knows about each file: its name, its
 * size and what it is attached to. The file itself is not part of the list.
 */
export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const options = readCollection(this, 'options', itemIndex);
	const traceId = asTraceId(this, options.traceId, itemIndex);
	const records = await apiRequestAllItems(
		this,
		{ method: 'GET', path: await listPath(this, itemIndex, traceId), itemIndex, traceId },
		readLimit(this, itemIndex),
	);
	return shapeOutput(this, itemIndex, records);
}
