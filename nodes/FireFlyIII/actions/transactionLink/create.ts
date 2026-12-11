import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { fieldsToBody, readFieldValues, requireFields } from '../../helpers/fields';
import { simplifyRecord } from '../../helpers/output';
import { asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { apiRequest } from '../../transport';
import {
	journalOfSide,
	linkTypeField,
	notesField,
	readRequiredSide,
	splitProperty,
	transactionPicker,
} from './fields';

const show = { resource: ['transactionLink'], operation: ['create'] };

const linkType = linkTypeField(show);

export const description: INodeProperties[] = [
	linkType.property,
	transactionPicker('inward', show),
	transactionPicker('outward', show),
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add field',
		default: {},
		displayOptions: { show },
		options: [splitProperty('inward'), notesField.property, splitProperty('outward')],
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

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const typeBody = fieldsToBody(
		this,
		readFieldValues(this, [linkType], itemIndex),
		[linkType],
		itemIndex,
		{ clearEmpty: false },
	);
	requireFields(this, typeBody, [linkType], itemIndex);
	const additional = readCollection(this, 'additionalFields', itemIndex);
	const notes = fieldsToBody(this, additional, [notesField], itemIndex, { clearEmpty: false });

	const inward = readRequiredSide(
		this,
		'inward',
		this.getNodeParameter('inwardTransaction', itemIndex, ''),
		additional.inwardJournalId,
		itemIndex,
	);
	const outward = readRequiredSide(
		this,
		'outward',
		this.getNodeParameter('outwardTransaction', itemIndex, ''),
		additional.outwardJournalId,
		itemIndex,
	);

	const options = readCollection(this, 'options', itemIndex);
	const traceId = asTraceId(this, options.traceId, itemIndex);
	// A link joins journals. Sending the ID of a transaction instead would link
	// whatever journal has that number, so each side is looked up.
	const inwardId = await journalOfSide(this, inward, itemIndex, traceId);
	const outwardId = await journalOfSide(this, outward, itemIndex, traceId);

	const reply = await apiRequest(this, {
		method: 'POST',
		path: ['transaction-links'],
		body: { ...typeBody, inward_id: inwardId, outward_id: outwardId, ...notes },
		itemIndex,
		traceId,
	});
	return [isPlainObject(reply.data) ? simplifyRecord(reply.data) : reply];
}
