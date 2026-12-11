import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { fieldProperties, fieldsToBody, requireFields } from '../../helpers/fields';
import { readRecordId, recordLocator } from '../../helpers/locators';
import {
	asBoolean,
	asTraceId,
	isPlainObject,
	readCollection,
	readOption,
} from '../../helpers/params';
import { apiRequest } from '../../transport';
import { requiredFields, updateFields } from './fields';
import { simplifyTransaction } from './output';
import { TYPE_OPTIONS } from './types';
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
			"Firefly III deletes every split of the transaction that is not listed here with its 'Split ID'. To remove a single split, use the Delete Split operation instead.",
		name: 'splitsNotice',
		type: 'notice',
		default: '',
		displayOptions: { show: { ...show, inputMode: ['splits', 'json'] } },
	},
	groupTitleProperty(
		show,
		'A new title for the transaction as a whole. Leave empty to keep the current one.',
	),
	{
		displayName: 'Splits',
		// A name of its own: the list of Create holds other fields, and the editor
		// would carry its entries over as empty ones.
		name: 'updateSplits',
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
							"The ID of the split to keep or change, as Firefly III returns it in 'transaction_journal_id'. Leave empty to add a new split.",
					},
					{
						displayName: 'Fields',
						name: 'fields',
						type: 'collection',
						placeholder: 'Add field',
						default: {},
						description:
							'Only the fields you add are changed. A new split needs a date, an amount, a description and its accounts, and gets the type of the transaction unless you set one.',
						options: fieldProperties(updateFields),
					},
				],
			},
		],
	},
	splitsJsonProperty(
		show,
		"A list of splits in the field names of the Firefly III API. Give 'transaction_journal_id' to keep or change a split, and leave it out to add one.",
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

interface Current {
	groupTitle: string | undefined;
	splits: IDataObject[];
}

/** The transaction as it is now: its group title and its splits. */
async function readCurrent(
	context: IExecuteFunctions,
	itemIndex: number,
	id: string,
	traceId: string | undefined,
): Promise<Current> {
	const reply = await apiRequest(context, {
		method: 'GET',
		path: ['transactions', id],
		itemIndex,
		traceId,
	});
	const attributes = isPlainObject(reply.data) ? reply.data.attributes : undefined;
	const title: unknown = isPlainObject(attributes) ? attributes.group_title : undefined;
	const splits: unknown = isPlainObject(attributes) ? attributes.transactions : undefined;
	const list: unknown[] = Array.isArray(splits) ? splits : [];
	return {
		groupTitle: typeof title === 'string' && title.trim() !== '' ? title : undefined,
		splits: list.filter(isPlainObject),
	};
}

/**
 * The type of the transaction, as an update takes it. Firefly III returns an
 * opening balance as `opening balance` and takes it as `opening-balance`.
 */
function currentType(current: Current): string | undefined {
	const type: unknown = current.splits[0]?.type;
	if (typeof type !== 'string') return undefined;
	const value = type.trim().toLowerCase().replace(/[ _]/g, '-');
	return TYPE_OPTIONS.some((option) => option.value === value) ? value : undefined;
}

/** Firefly III ignores a foreign currency that comes without a foreign amount, and says nothing. */
function checkForeignCurrency(
	context: IExecuteFunctions,
	fields: IDataObject,
	itemIndex: number,
	where: string,
): void {
	if (fields.foreign_currency_code !== undefined && fields.foreign_amount === undefined) {
		throw fail(
			context,
			itemIndex,
			`'Foreign Currency' needs 'Foreign Amount'${where}`,
			"Firefly III changes the foreign currency only together with the foreign amount. Add 'Foreign Amount' to the same update.",
		);
	}
}

const isNewSplit = (split: IDataObject) => split.transaction_journal_id === undefined;

/** The accounts a new split cannot do without. Firefly III fills in a cash account for the other side. */
const NEEDED_ACCOUNTS: Record<string, Array<'source' | 'destination'>> = {
	withdrawal: ['source'],
	deposit: ['destination'],
	transfer: ['source', 'destination'],
};

/**
 * On an update Firefly III drops a new split that lacks an account it needs,
 * and still answers that all went well. So the node checks.
 */
function checkNewSplitAccounts(
	context: IExecuteFunctions,
	splits: IDataObject[],
	itemIndex: number,
): void {
	splits.forEach((split, index) => {
		if (!isNewSplit(split) || typeof split.type !== 'string') return;
		for (const side of NEEDED_ACCOUNTS[split.type] ?? []) {
			if (split[`${side}_id`] !== undefined || split[`${side}_name`] !== undefined) continue;
			const label = side === 'source' ? 'Source Account' : 'Destination Account';
			throw fail(
				context,
				itemIndex,
				`'${label}' is required in split ${index + 1}, which is a new ${split.type}`,
				'Firefly III would leave this split out without an error.',
			);
		}
	});
}

/** Builds the splits entered as a list of fields. A split without an ID is a new one. */
function readFormSplits(context: IExecuteFunctions, itemIndex: number): IDataObject[] {
	return readSplitEntries(context, itemIndex, 'updateSplits', 'fields').map((entry, index) => {
		const where = ` in split ${index + 1}`;
		const splitId = asSplitId(context, entry.splitId, itemIndex);
		const fields = fieldsToBody(context, entry, updateFields, itemIndex, { clearEmpty: true });
		checkForeignCurrency(context, fields, itemIndex, where);
		if (splitId !== undefined) return { transaction_journal_id: splitId, ...fields };

		// Firefly III would create a split from whatever it gets, dated today and
		// without a description.
		requireFields(
			context,
			fields,
			requiredFields,
			itemIndex,
			`${where}, which is a new split because it has no 'Split ID'`,
		);
		return fields;
	});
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
		checkForeignCurrency(this, fields, itemIndex, '');

		// Firefly III deletes every split that an update does not send back with
		// its ID. So an update of "the" transaction first looks up its one split,
		// and stops when there are several instead of deleting all but one.
		const current = await readCurrent(this, itemIndex, id, traceId);
		const only = current.splits[0];
		const splitId =
			only === undefined ? undefined : asSplitId(this, only.transaction_journal_id, itemIndex);
		if (current.splits.length !== 1 || splitId === undefined) {
			throw fail(
				this,
				itemIndex,
				`Transaction ${id} has ${current.splits.length} splits, and Single Transaction mode can only update a transaction that has one`,
				"Set 'Input Mode' to Multiple Splits and list every split you want to keep, each with its 'Split ID'.",
			);
		}
		body.transactions = [{ transaction_journal_id: splitId, ...fields }];
	} else {
		const splits =
			mode === 'json' ? readJsonSplits(this, itemIndex) : readFormSplits(this, itemIndex);
		const groupTitle = readGroupTitle(this, itemIndex);
		if (splits.length === 0 && groupTitle === undefined) throw nothingToUpdate(this, itemIndex);
		if (groupTitle !== undefined) body.group_title = groupTitle;

		// Two things Firefly III wants again on every update although it has
		// them: the group title of a transaction with several splits, and the
		// type of a split that is new. The node looks them up when they are needed.
		const needsTitle = splits.length > 1 && groupTitle === undefined;
		const needsType =
			mode === 'splits' && splits.some((split) => isNewSplit(split) && split.type === undefined);
		if (needsTitle || needsType) {
			const current = await readCurrent(this, itemIndex, id, traceId);
			if (needsTitle) {
				if (current.groupTitle === undefined) {
					throw fail(
						this,
						itemIndex,
						"'Group Title' is required when a transaction has two or more splits",
						'This transaction has no group title yet.',
					);
				}
				body.group_title = current.groupTitle;
			}
			const type = currentType(current);
			if (needsType && type !== undefined) {
				for (const split of splits) {
					if (isNewSplit(split) && split.type === undefined) split.type = type;
				}
			}
		}
		if (mode === 'splits') checkNewSplitAccounts(this, splits, itemIndex);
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
