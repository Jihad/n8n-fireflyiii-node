import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { listProperties, outputProperties, traceIdOption } from '../../helpers/descriptions';
import { readLocatorText, readRecordId } from '../../helpers/locators';
import { shapeOutput } from '../../helpers/output';
import { asTraceId, readCollection, readLimit, readOption } from '../../helpers/params';
import { apiRequestAllItems } from '../../transport';
import { tagSegment } from '../tag/segment';
import { PARENTS, parentPickers } from './fields';

const show = { resource: ['attachment'], operation: ['getAll'] };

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
				description:
					parent.value === 'transaction'
						? 'The attachments of one transaction, of all its splits'
						: `The attachments of one ${parent.displayName.toLowerCase()}`,
			})),
		].sort((a, b) => a.name.localeCompare(b.name)),
	},
	...parentPickers(show, 'attachedTo'),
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
