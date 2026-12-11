import type {
	IDataObject,
	IExecuteFunctions,
	INodeProperties,
	INodePropertyOptions,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import {
	fieldProperties,
	fieldsToBody,
	readFieldValues,
	requireFields,
} from '../../helpers/fields';
import { asBoolean, asTraceId, readCollection, readOption } from '../../helpers/params';
import { apiRequest } from '../../transport';
import { createExtraFields, createFields, mainFields, requiredFields, typeField } from './fields';
import { simplifyTransaction } from './output';
import {
	INPUT_MODES,
	groupTitleProperty,
	inputModeProperty,
	readGroupTitle,
	readJsonSplits,
	readSplitEntries,
	splitsJsonProperty,
} from './splits';

const show = { resource: ['transaction'], operation: ['create'] };
const requiredNames = requiredFields.map((field) => field.property.name);
const typeValues = (typeField.property.options as INodePropertyOptions[]).map((option) =>
	String(option.value),
);

/** The fields at the top of a split, with the required ones marked. */
const mainProperties: INodeProperties[] = mainFields.map((field) => ({
	...field.property,
	required: requiredNames.includes(field.property.name),
}));

export const description: INodeProperties[] = [
	inputModeProperty(show),
	{
		...typeField.property,
		required: true,
		displayOptions: { show: { ...show, inputMode: ['single', 'splits'] } },
	},
	...mainProperties.map((property) => ({
		...property,
		displayOptions: { show: { ...show, inputMode: ['single'] } },
	})),
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add field',
		default: {},
		displayOptions: { show: { ...show, inputMode: ['single'] } },
		options: fieldProperties(createExtraFields),
	},
	groupTitleProperty(
		show,
		'The title of the transaction as a whole. Required when it has two or more splits.',
	),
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
					...mainProperties,
					{
						displayName: 'Additional Fields',
						name: 'additionalFields',
						type: 'collection',
						placeholder: 'Add field',
						default: {},
						options: fieldProperties(createExtraFields),
					},
				],
			},
		],
	},
	splitsJsonProperty(
		show,
		"A list of splits. Each needs 'type', 'date', 'amount' and 'description', and takes any other field of a split in the Firefly III API, such as 'source_id', 'destination_name' or 'category_name'.",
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
				description: 'Whether Firefly III runs your rules on the new transaction',
			},
			{
				displayName: 'Error on Duplicate',
				name: 'errorOnDuplicate',
				type: 'boolean',
				default: true,
				description:
					'Whether to fail when the same transaction already exists. This node asks for the check unless you turn it off here; Firefly III itself does not check by default.',
			},
			{
				displayName: 'Fire Webhooks',
				name: 'fireWebhooks',
				type: 'boolean',
				default: true,
				description: 'Whether Firefly III calls the webhooks that listen for new transactions',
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

/** Builds the splits entered as fields: one in Single Transaction mode, a list otherwise. */
function readFormSplits(
	context: IExecuteFunctions,
	itemIndex: number,
	single: boolean,
): IDataObject[] {
	const type = readOption(context, 'type', itemIndex, 'Type', typeValues, 'withdrawal');
	const entries = single
		? [
				{
					...readFieldValues(context, mainFields, itemIndex),
					...readCollection(context, 'additionalFields', itemIndex),
				},
			]
		: readSplitEntries(context, itemIndex, 'splits', 'additionalFields');

	return entries.map((values, index) => {
		const split = fieldsToBody(context, values, createFields, itemIndex, { clearEmpty: false });
		requireFields(
			context,
			split,
			requiredFields,
			itemIndex,
			single ? '' : ` in split ${index + 1}`,
		);
		return { type, ...split };
	});
}

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const mode = readOption(this, 'inputMode', itemIndex, 'Input Mode', INPUT_MODES, 'single');
	const options = readCollection(this, 'options', itemIndex);

	const splits =
		mode === 'json'
			? readJsonSplits(this, itemIndex)
			: readFormSplits(this, itemIndex, mode === 'single');
	if (splits.length === 0) {
		throw fail(this, itemIndex, 'A transaction needs at least one split');
	}

	const groupTitle = mode === 'single' ? undefined : readGroupTitle(this, itemIndex);
	if (splits.length > 1 && groupTitle === undefined) {
		throw fail(
			this,
			itemIndex,
			"'Group Title' is required when a transaction has two or more splits",
		);
	}

	const body: IDataObject = {
		// On unless turned off: see the description of the option.
		error_if_duplicate_hash:
			asBoolean(this, options.errorOnDuplicate, itemIndex, 'Error on Duplicate') ?? true,
	};
	const applyRules = asBoolean(this, options.applyRules, itemIndex, 'Apply Rules');
	if (applyRules !== undefined) body.apply_rules = applyRules;
	const fireWebhooks = asBoolean(this, options.fireWebhooks, itemIndex, 'Fire Webhooks');
	if (fireWebhooks !== undefined) body.fire_webhooks = fireWebhooks;
	if (groupTitle !== undefined) body.group_title = groupTitle;
	body.transactions = splits;

	const reply = await apiRequest(this, {
		method: 'POST',
		path: ['transactions'],
		body,
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	return [simplifyTransaction(reply)];
}
