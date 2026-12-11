import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { fieldProperties, fieldsToBody } from '../../helpers/fields';
import { simplifyRecord } from '../../helpers/output';
import { asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { apiRequest, apiRequestAllItems } from '../../transport';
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
			'Only the fields you add are changed. Notes you add and leave empty are removed. A Split ID is taken only together with its transaction.',
		displayOptions: { show },
		options: [
			...fieldProperties(UPDATE_FIELDS),
			transactionPicker('inward'),
			splitProperty('inward', true),
			transactionPicker('outward'),
			splitProperty('outward', true),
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
		updates[`${side}SplitId`],
		itemIndex,
	);
	if (reference === undefined && has(updates, transactionKey)) {
		const label = side === 'inward' ? 'Inward Transaction' : 'Outward Transaction';
		throw new NodeOperationError(context.getNode(), `'${label}' cannot be empty`, {
			itemIndex,
			description:
				'A link always joins two transactions. Choose one, or remove the field to leave that side as it is.',
		});
	}
	return reference;
}

const idOf = (value: unknown) =>
	typeof value === 'string' || typeof value === 'number' ? String(value) : '';

/** A stored ID, which must be there for the link to be sent back whole. */
function storedId(
	context: IExecuteFunctions,
	stored: IDataObject,
	key: string,
	linkId: string,
	itemIndex: number,
): string {
	const id = idOf(stored[key]);
	if (/^[1-9]\d*$/.test(id)) return id;
	throw new NodeOperationError(
		context.getNode(),
		`Firefly III returned the transaction link ${linkId} without '${key}'`,
		{ itemIndex, description: 'Nothing was changed.' },
	);
}

/**
 * Stops an update that would join two journals another link joins already.
 * Firefly III refuses such a link on create, in either direction. On update
 * it refuses only some (6.4.0 and 6.7.17): a link whose one side changes to
 * make the pair of a link of another type is stored, in either direction, and
 * which of the other cases are refused differs between the versions. So when
 * a side changes, the links of the new inward journal are read first.
 */
async function refuseDuplicate(
	context: IExecuteFunctions,
	linkId: string,
	next: IDataObject,
	itemIndex: number,
	traceId: string | undefined,
): Promise<void> {
	const pair = [idOf(next.inward_id), idOf(next.outward_id)].sort().join(',');
	const others = await apiRequestAllItems(context, {
		method: 'GET',
		path: ['transaction-journals', idOf(next.inward_id), 'links'],
		itemIndex,
		traceId,
	});
	const duplicate = others.find((row) => {
		const attributes = isPlainObject(row.attributes) ? row.attributes : {};
		const joins = [idOf(attributes.inward_id), idOf(attributes.outward_id)].sort().join(',');
		return idOf(row.id) !== linkId && joins === pair;
	});
	if (duplicate === undefined) return;
	throw new NodeOperationError(
		context.getNode(),
		`The transaction link ${idOf(duplicate.id)} joins these two splits already`,
		{
			itemIndex,
			description:
				'Firefly III would store a second link between them. Nothing was changed. Update or delete the other link instead.',
		},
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
		throw new NodeOperationError(this.getNode(), "Add at least one field to 'Update Fields'", {
			itemIndex,
			description: 'Nothing was sent to Firefly III, because there is nothing to change.',
		});
	}

	const options = readCollection(this, 'options', itemIndex);
	const traceId = asTraceId(this, options.traceId, itemIndex);
	const found = await apiRequest(this, { method: 'GET', path, itemIndex, traceId });
	const stored = storedLink(found);
	// As Firefly III has it: it takes `01` for the link 1, and lists that link as `1`.
	const linkId = (isPlainObject(found.data) ? idOf(found.data.id) : '') || path[1];

	const [inward, outward] = sides;
	// A side that is given again with the transaction it is on keeps its split.
	const current = (side: Side) => idOf(stored[`${side}_id`]) || undefined;
	const next: IDataObject = {
		link_type_id: body.link_type_id ?? storedId(this, stored, 'link_type_id', linkId, itemIndex),
		inward_id:
			inward === undefined
				? storedId(this, stored, 'inward_id', linkId, itemIndex)
				: await journalOfSide(this, inward, itemIndex, traceId, current('inward')),
		outward_id:
			outward === undefined
				? storedId(this, stored, 'outward_id', linkId, itemIndex)
				: await journalOfSide(this, outward, itemIndex, traceId, current('outward')),
		notes: has(body, 'notes') ? body.notes : (stored.notes ?? null),
	};

	if (inward !== undefined || outward !== undefined) {
		await refuseDuplicate(this, linkId, next, itemIndex, traceId);
	}

	const reply = await apiRequest(this, { method: 'PUT', path, body: next, itemIndex, traceId });
	return [isPlainObject(reply.data) ? simplifyRecord(reply.data) : reply];
}
