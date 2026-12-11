import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { fieldProperties, fieldsToBody } from '../../helpers/fields';
import { simplifyRecord } from '../../helpers/output';
import { asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { apiRequest } from '../../transport';
import {
	journalOfSide,
	linkIdProperty,
	linkPath,
	linkTypeField,
	notesField,
	readSide,
	splitProperty,
	storedLink,
	transactionPicker,
} from './fields';
import type { Side, SideReference } from './fields';

const show = { resource: ['transactionLink'], operation: ['update'] };

const UPDATE_FIELDS = [linkTypeField(), notesField];

const SIDES: Side[] = ['inward', 'outward'];

export const description: INodeProperties[] = [
	linkIdProperty(show),
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add field',
		default: {},
		description:
			'Only the fields you add are changed. Notes you add and leave empty are removed. A Split field is taken only together with its transaction.',
		displayOptions: { show },
		options: [
			...fieldProperties(UPDATE_FIELDS),
			transactionPicker('inward'),
			splitProperty('inward'),
			transactionPicker('outward'),
			splitProperty('outward'),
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

const has = (values: IDataObject, key: string) => Object.prototype.hasOwnProperty.call(values, key);

/** The side the user changes, if any. A transaction added and left empty is refused. */
function changedSide(
	context: IExecuteFunctions,
	updates: IDataObject,
	side: Side,
	itemIndex: number,
): SideReference | undefined {
	const transactionKey = `${side}Transaction`;
	const reference = readSide(
		context,
		side,
		updates[transactionKey],
		updates[`${side}JournalId`],
		itemIndex,
	);
	if (reference === undefined && has(updates, transactionKey)) {
		const label = side === 'inward' ? 'Inward Transaction' : 'Outward Transaction';
		throw new NodeOperationError(context.getNode(), `${label} cannot be empty`, {
			itemIndex,
			description:
				'A link always joins two transactions. Choose one, or remove the field to leave that side as it is.',
		});
	}
	return reference;
}

/** A stored ID, which must be there for the link to be sent back whole. */
function storedId(
	context: IExecuteFunctions,
	stored: IDataObject,
	key: string,
	linkId: string,
	itemIndex: number,
): string {
	const value = stored[key];
	const id = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
	if (/^[1-9]\d*$/.test(id)) return id;
	throw new NodeOperationError(
		context.getNode(),
		`Firefly III returned the transaction link ${linkId} without ${key}`,
		{ itemIndex, description: 'Nothing was changed.' },
	);
}

/*
 * Firefly III 6.4.0 takes no part of a link: a PUT with only the notes answers
 * 200, sets both journals and the type to 0, and the link cannot be reached
 * afterwards. A PUT without a type answers HTTP 500, and one without notes
 * removes them. So the link is read first and sent back whole, with the
 * changes. 6.7.17 takes that too.
 */
export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const path = linkPath(this, itemIndex);
	const updates = readCollection(this, 'updateFields', itemIndex);
	const body = fieldsToBody(this, updates, UPDATE_FIELDS, itemIndex, { clearEmpty: true });
	const sides = SIDES.map((side) => changedSide(this, updates, side, itemIndex));
	if (Object.keys(body).length === 0 && sides.every((side) => side === undefined)) {
		throw new NodeOperationError(this.getNode(), 'Add at least one field to Update Fields', {
			itemIndex,
			description: 'Nothing was sent to Firefly III, because there is nothing to change.',
		});
	}

	const options = readCollection(this, 'options', itemIndex);
	const traceId = asTraceId(this, options.traceId, itemIndex);
	const linkId = path[1];
	const stored = storedLink(await apiRequest(this, { method: 'GET', path, itemIndex, traceId }));

	const [inward, outward] = sides;
	const next: IDataObject = {
		link_type_id: body.link_type_id ?? storedId(this, stored, 'link_type_id', linkId, itemIndex),
		inward_id:
			inward === undefined
				? storedId(this, stored, 'inward_id', linkId, itemIndex)
				: await journalOfSide(this, inward, itemIndex, traceId),
		outward_id:
			outward === undefined
				? storedId(this, stored, 'outward_id', linkId, itemIndex)
				: await journalOfSide(this, outward, itemIndex, traceId),
		notes: has(body, 'notes') ? body.notes : (stored.notes ?? null),
	};

	const reply = await apiRequest(this, { method: 'PUT', path, body: next, itemIndex, traceId });
	return [isPlainObject(reply.data) ? simplifyRecord(reply.data) : reply];
}
