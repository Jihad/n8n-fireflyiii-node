import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { fieldProperties, fieldsToBody } from '../../helpers/fields';
import { readRecordId, recordLocator } from '../../helpers/locators';
import {
	asBoolean,
	asTraceId,
	isPlainObject,
	readCollection,
	readOption,
} from '../../helpers/params';
import { apiRequest } from '../../transport';
import { updateFields } from './fields';
import { simplifyTransaction } from './output';
import {
	INPUT_MODES,
	asSplitId,
	groupTitleProperty,
	inputModeProperty,
	readGroupTitle,
	readJsonSplits,
	readSplitEntries,
	splitsJsonProperty,
} from './splits';

const show = { resource: ['transaction'], operation: ['update'] };

export const description: INodeProperties[] = [
	recordLocator({
		displayName: 'Transaction',
		name: 'transactionId',
		searchListMethod: 'searchTransactions',
		description: 'The transaction to update',
		displayOptions: { show },
	}),
	inputModeProperty(show),
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add field',
		default: {},
		description: 'Only the fields you add are changed. A field you add and leave empty is cleared.',
		displayOptions: { show: { ...show, inputMode: ['single'] } },
		options: fieldProperties(updateFields),
	},
	{
		displayName:
			'Firefly III deletes every split of the transaction that is not listed here with its Split ID. To remove a single split, use the Delete Split operation instead.',
		name: 'splitsNotice',
		type: 'notice',
		default: '',
		displayOptions: { show: { ...show, inputMode: ['splits', 'json'] } },
	},
	groupTitleProperty(show, 'A new title for the transaction as a whole. Leave empty to keep it.'),
	{
		displayName: 'Splits',
		name: 'splits',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true, sortable: true },
		placeholder: 'Add split',
		default: {},
		displayOptions: { show: { ...show, inputMode: ['splits'] } },
		options: [
			{
				displayName: 'Split',
				name: 'split',
				values: [
					{
						displayName: 'Split ID',
						name: 'splitId',
						type: 'string',
						default: '',
						placeholder: 'e.g. 42',
						description:
							'The ID of the split to keep or change, as Firefly III returns it in transaction_journal_id. Leave empty to add a new split.',
					},
					{
						displayName: 'Fields',
						name: 'fields',
						type: 'collection',
						placeholder: 'Add field',
						default: {},
						description:
							'Only the fields you add are changed. A new split needs a date, an amount and a description.',
						options: fieldProperties(updateFields),
					},
				],
			},
		],
	},
	splitsJsonProperty(
		show,
		'A list of splits in the field names of the Firefly III API. Give transaction_journal_id to keep or change a split, and leave it out to add one.',
	),
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: { show },
		options: [
			{
				displayName: 'Apply Rules',
				name: 'applyRules',
				type: 'boolean',
				default: true,
				description: 'Whether Firefly III runs your rules on the updated transaction',
			},
			{
				displayName: 'Fire Webhooks',
				name: 'fireWebhooks',
				type: 'boolean',
				default: true,
				description: 'Whether Firefly III calls the webhooks that listen for updated transactions',
			},
			traceIdOption,
		],
	},
];

function fail(
	context: IExecuteFunctions,
	itemIndex: number,
	message: string,
	description?: string,
) {
	return new NodeOperationError(context.getNode(), message, { itemIndex, description });
}

function nothingToUpdate(context: IExecuteFunctions, itemIndex: number) {
	return fail(
		context,
		itemIndex,
		'There is nothing to update',
		'Add at least one field, split or a group title.',
	);
}

/**
 * Firefly III deletes every split that an update does not send back with its
 * ID. So an update of "the" transaction first looks up its one split, and
 * stops when there are several instead of deleting all but one.
 */
async function singleSplit(
	context: IExecuteFunctions,
	itemIndex: number,
	id: string,
	fields: IDataObject,
	traceId: string | undefined,
): Promise<IDataObject> {
	const current = await apiRequest(context, {
		method: 'GET',
		path: ['transactions', id],
		itemIndex,
		traceId,
	});
	const attributes = isPlainObject(current.data) ? current.data.attributes : undefined;
	const splits: unknown = isPlainObject(attributes) ? attributes.transactions : undefined;
	const list: unknown[] = Array.isArray(splits) ? splits : [];
	const only = list[0];
	const splitId = isPlainObject(only)
		? asSplitId(context, only.transaction_journal_id, itemIndex)
		: undefined;

	if (list.length !== 1 || splitId === undefined) {
		throw fail(
			context,
			itemIndex,
			`Transaction ${id} has ${list.length} splits, and Single Transaction mode can only update a transaction that has one`,
			'Set Input Mode to Multiple Splits and list every split you want to keep, each with its Split ID.',
		);
	}
	return { transaction_journal_id: splitId, ...fields };
}

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const id = readRecordId(this, 'transactionId', itemIndex, 'Transaction');
	const mode = readOption(this, 'inputMode', itemIndex, 'Input Mode', INPUT_MODES, 'single');
	const options = readCollection(this, 'options', itemIndex);
	const traceId = asTraceId(this, options.traceId, itemIndex);

	const body: IDataObject = {};
	const applyRules = asBoolean(this, options.applyRules, itemIndex, 'Apply Rules');
	if (applyRules !== undefined) body.apply_rules = applyRules;
	const fireWebhooks = asBoolean(this, options.fireWebhooks, itemIndex, 'Fire Webhooks');
	if (fireWebhooks !== undefined) body.fire_webhooks = fireWebhooks;

	if (mode === 'single') {
		const values = readCollection(this, 'updateFields', itemIndex);
		const fields = fieldsToBody(this, values, updateFields, itemIndex, { clearEmpty: true });
		if (Object.keys(fields).length === 0) throw nothingToUpdate(this, itemIndex);
		body.transactions = [await singleSplit(this, itemIndex, id, fields, traceId)];
	} else {
		const splits =
			mode === 'json'
				? readJsonSplits(this, itemIndex)
				: readSplitEntries(this, itemIndex, 'fields').map((entry) => {
						const splitId = asSplitId(this, entry.splitId, itemIndex);
						const fields = fieldsToBody(this, entry, updateFields, itemIndex, {
							clearEmpty: true,
						});
						return splitId === undefined ? fields : { transaction_journal_id: splitId, ...fields };
					});
		const groupTitle = readGroupTitle(this, itemIndex);
		if (splits.length === 0 && groupTitle === undefined) throw nothingToUpdate(this, itemIndex);
		if (groupTitle !== undefined) body.group_title = groupTitle;
		if (splits.length > 0) body.transactions = splits;
	}

	const reply = await apiRequest(this, {
		method: 'PUT',
		path: ['transactions', id],
		body,
		itemIndex,
		traceId,
	});
	return [simplifyTransaction(reply)];
}
