import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { fieldProperties, fieldsToBody } from '../../helpers/fields';
import { asRecordId, readLocatorText, readRecordId } from '../../helpers/locators';
import { simplifyRecord } from '../../helpers/output';
import {
	asTraceId,
	describe,
	isEmpty,
	isPlainObject,
	quoted,
	readCollection,
	readOption,
} from '../../helpers/params';
import { apiRequest, apiRequestNoContent, apiRequestUpload } from '../../transport';
import { tagIdByName } from '../tag/segment';
import { journalOf } from '../transaction/journals';
import {
	PARENTS,
	TEXT_FIELDS,
	fileNameField,
	parentPickers,
	readInputFile,
	recordOf,
	withOutcome,
} from './fields';
import type { Parent } from './fields';

const show = { resource: ['attachment'], operation: ['create'] };

const SPLIT_LABEL = 'Split ID';

/**
 * Which split of a transaction gets the file. A file belongs to one split,
 * while the picker names the transaction: see `actions/transaction/journals.ts`.
 */
const splitProperty: INodeProperties = {
	displayName: SPLIT_LABEL,
	name: 'splitId',
	type: 'string',
	default: '',
	placeholder: 'e.g. 42',
	description:
		"For a transaction with several splits: the ID of the split that gets the file, which Firefly III returns as 'transaction_journal_id'. Without it, the file is attached to the split that was created first.",
	displayOptions: { show: { '/attachTo': ['transaction'] } },
};

const fileName = {
	...fileNameField.property,
	description:
		'The name the attachment gets in Firefly III. Without it, the name of the file in the input is used. Firefly III works out the type of the file from its content, not from this name.',
};

export const description: INodeProperties[] = [
	{
		// Not `attachedTo`: Get Many offers Anything under that name, and n8n keeps
		// the value of a parameter when the operation changes.
		displayName: 'Attach To',
		name: 'attachTo',
		type: 'options',
		// Decides which record picker is shown, so it takes no expression.
		noDataExpression: true,
		default: 'transaction',
		description: 'The kind of record the file is attached to',
		displayOptions: { show },
		options: PARENTS.map((parent) => ({
			name: parent.displayName,
			value: parent.value,
			description:
				parent.value === 'transaction'
					? 'Attach the file to a transaction: to the split that was created first, or to the one you name'
					: `Attach the file to ${parent.value === 'account' ? 'an' : 'a'} ${parent.displayName.toLowerCase()}`,
		})),
	},
	...parentPickers(show, 'attachTo'),
	{
		displayName: 'Input Binary Field',
		name: 'binaryPropertyName',
		type: 'string',
		default: 'data',
		required: true,
		placeholder: 'e.g. data',
		description:
			'The name of the binary field of the input item that holds the file. Firefly III takes text, HTML, JSON, images, PDF, office documents and e-mails, and refuses CSV, archives, scripts, audio and video.',
		displayOptions: { show },
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add field',
		default: {},
		displayOptions: { show },
		options: [
			...fieldProperties(TEXT_FIELDS).map((property) =>
				property.name === fileName.name ? fileName : property,
			),
			splitProperty,
		].sort((a, b) => a.displayName.localeCompare(b.displayName)),
	},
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
 * The numeric ID of a tag, which is what a new attachment names it by: a name
 * gives 422 (6.4.0 and 6.7.17). The picker stores the name, so the node asks
 * for the tag.
 */
async function tagIdOf(
	context: IExecuteFunctions,
	tag: string,
	itemIndex: number,
	traceId: string | undefined,
): Promise<string> {
	// A name with a slash cannot go into an address, so its ID comes from the
	// search. The ID goes into the body of the request, where it means that tag
	// even when another tag is named like it.
	if (tag.includes('/')) return await tagIdByName(context, tag, itemIndex, traceId);

	const reply = await apiRequest(context, {
		method: 'GET',
		path: ['tags', tag],
		itemIndex,
		traceId,
	});
	const raw: unknown = isPlainObject(reply.data) ? reply.data.id : undefined;
	const id =
		typeof raw === 'string' || typeof raw === 'number'
			? asRecordId(context, String(raw), itemIndex, 'Tag')
			: undefined;
	if (id === undefined) {
		throw new NodeOperationError(
			context.getNode(),
			`Firefly III returned the tag "${tag}" without an ID`,
			{ itemIndex },
		);
	}
	return id;
}

/** What the picker of a kind holds, read before anything is sent. */
interface Target {
	parent: Parent;
	/** The ID of the record, or the name or ID of a tag. */
	record: string;
	/** For a transaction: the journal ID in Split ID. */
	split?: string;
}

/** The journal ID in Split ID. `undefined` when the field was not added or is empty. */
function asSplit(
	context: IExecuteFunctions,
	value: unknown,
	itemIndex: number,
): string | undefined {
	if (isEmpty(value)) return undefined;
	const text = typeof value === 'number' ? String(value) : value;
	if (typeof text === 'string' && /^\d+$/.test(text.trim())) return text.trim();
	throw new NodeOperationError(
		context.getNode(),
		`${quoted(SPLIT_LABEL)} must be a whole number, but got ${describe(value)}`,
		{
			itemIndex,
			description:
				"A split ID is the 'transaction_journal_id' of a split, as Get returns it for the transaction.",
		},
	);
}

function readTarget(
	context: IExecuteFunctions,
	additional: IDataObject,
	itemIndex: number,
): Target {
	const values = PARENTS.map((parent) => parent.value);
	const attachTo = readOption(context, 'attachTo', itemIndex, 'Attach To', values, 'transaction');
	const parent = PARENTS.find((candidate) => candidate.value === attachTo) ?? PARENTS[0];
	const { parameter, displayName } = parent;
	if (parent.byName) {
		return { parent, record: readLocatorText(context, parameter, itemIndex, displayName) };
	}
	return {
		parent,
		record: readRecordId(context, parameter, itemIndex, displayName),
		split:
			parent.value === 'transaction' ? asSplit(context, additional.splitId, itemIndex) : undefined,
	};
}

/** The ID Firefly III takes for the record: of the tag, of the journal, or as given. */
async function attachableIdOf(
	context: IExecuteFunctions,
	target: Target,
	itemIndex: number,
	traceId: string | undefined,
): Promise<string> {
	const { parent, record, split } = target;
	if (parent.byName) return await tagIdOf(context, record, itemIndex, traceId);
	if (parent.value !== 'transaction') return record;
	return await journalOf(context, record, split, itemIndex, traceId, SPLIT_LABEL);
}

/**
 * A record without a file is of no use: nothing can be downloaded for it
 * (HTTP 500), and it shows in every list. So when the upload fails, the record
 * that was created for the file is deleted again, and the error says what
 * became of it.
 */
async function discard(
	context: IExecuteFunctions,
	id: string,
	error: unknown,
	itemIndex: number,
	traceId: string | undefined,
): Promise<unknown> {
	try {
		await apiRequestNoContent(context, {
			method: 'DELETE',
			path: ['attachments', id],
			itemIndex,
			traceId,
		});
	} catch {
		return withOutcome(
			error,
			`The attachment ${id} that was created for the file could not be deleted, and is left without a file`,
			`Delete the attachment ${id}, or give it a file with the operation Update.`,
		);
	}
	return withOutcome(error, 'The attachment that was created for the file was deleted again');
}

/**
 * Attaches a file to a record. Firefly III wants that in two steps: the record
 * of the attachment first, then its content. The record is read again
 * afterwards, because only then it has the size, the type and the hash.
 */
export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const additional = readCollection(this, 'additionalFields', itemIndex);
	const options = readCollection(this, 'options', itemIndex);
	const traceId = asTraceId(this, options.traceId, itemIndex);
	const target = readTarget(this, additional, itemIndex);
	const body = fieldsToBody(this, additional, TEXT_FIELDS, itemIndex, { clearEmpty: false });

	const field: unknown = this.getNodeParameter('binaryPropertyName', itemIndex, 'data');
	const file = await readInputFile(this, field, itemIndex, 'Input Binary Field');
	body.filename ??= file.fileName;
	if (body.filename === undefined) {
		// Firefly III answers 422 to a record without a file name.
		throw new NodeOperationError(this.getNode(), "'File Name' is required", {
			itemIndex,
			description:
				"The file in the input has no name. Add 'File Name' to 'Additional Fields'. Nothing was sent.",
		});
	}

	body.attachable_type = target.parent.attachableType;
	body.attachable_id = await attachableIdOf(this, target, itemIndex, traceId);
	const created = recordOf(
		await apiRequest(this, {
			method: 'POST',
			path: ['attachments'],
			body,
			itemIndex,
			traceId,
		}),
	);
	const id =
		typeof created.id === 'string' || typeof created.id === 'number'
			? asRecordId(this, String(created.id), itemIndex, 'Attachment')
			: undefined;
	if (id === undefined) {
		throw new NodeOperationError(
			this.getNode(),
			'Firefly III returned the new attachment without an ID',
			{ itemIndex, description: 'The file was not uploaded.' },
		);
	}

	try {
		await apiRequestUpload(
			this,
			{ path: ['attachments', id, 'upload'], itemIndex, traceId },
			file.data,
		);
	} catch (error) {
		const explained = await discard(this, id, error, itemIndex, traceId);
		throw explained;
	}

	try {
		const reply = await apiRequest(this, {
			method: 'GET',
			path: ['attachments', id],
			itemIndex,
			traceId,
		});
		return [simplifyRecord(recordOf(reply))];
	} catch (error) {
		// The attachment is there by now, with its file: a second run would attach it twice.
		const explained = withOutcome(
			error,
			`The attachment ${id} was created and has its file, but could not be read afterwards`,
		);
		throw explained;
	}
}
