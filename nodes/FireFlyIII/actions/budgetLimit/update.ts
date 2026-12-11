import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { fieldProperties, fieldsToBody } from '../../helpers/fields';
import { simplifyRecord } from '../../helpers/output';
import { asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { isAfter, startAfterEnd } from '../../helpers/ranges';
import { apiRequest } from '../../transport';
import { UPDATE_FIELDS, budgetPicker, limitIdProperty, limitPath } from './fields';

const show = { resource: ['budgetLimit'], operation: ['update'] };

export const description: INodeProperties[] = [
	budgetPicker(show, 'The budget the limit belongs to. A limit cannot be moved to another budget.'),
	limitIdProperty(show),
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add field',
		default: {},
		description: 'Only the fields you add are changed. A field you add and leave empty is cleared.',
		displayOptions: { show },
		options: fieldProperties(UPDATE_FIELDS),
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
 * Stops an update that would leave the limit ending before it starts.
 *
 * Firefly III checks the two dates against each other only when it gets both.
 * Given one that crosses the other, 6.4.0 and 6.7.17 store it and answer 500,
 * and from then on they answer 500 to every new limit of that currency whose
 * period touches the broken one, and store those as well. So when one date
 * changes, the other is read first.
 */
async function checkPeriod(
	context: IExecuteFunctions,
	path: string[],
	body: IDataObject,
	itemIndex: number,
	traceId: string | undefined,
): Promise<void> {
	const sent = (key: string): string | undefined => {
		const value: unknown = body[key];
		return typeof value === 'string' ? value : undefined;
	};
	let start = sent('start');
	let end = sent('end');
	if (start === undefined && end === undefined) return;

	if (start === undefined || end === undefined) {
		const current = await apiRequest(context, { method: 'GET', path, itemIndex, traceId });
		const attributes = isPlainObject(current.data) ? current.data.attributes : undefined;
		// A stored date reads `2026-03-01T00:00:00+00:00`: the day, as the server counts it.
		const stored = (key: string): string | undefined => {
			const value: unknown = isPlainObject(attributes) ? attributes[key] : undefined;
			return typeof value === 'string' ? value.slice(0, 10) : undefined;
		};
		start ??= stored('start');
		end ??= stored('end');
	}
	if (isAfter(start, end)) {
		throw startAfterEnd(
			context,
			itemIndex,
			`The limit would start on ${String(start)} and end on ${String(end)}. Nothing was changed.`,
		);
	}
}

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const path = limitPath(this, itemIndex);
	const body = fieldsToBody(
		this,
		readCollection(this, 'updateFields', itemIndex),
		UPDATE_FIELDS,
		itemIndex,
		{ clearEmpty: true },
	);
	if (Object.keys(body).length === 0) {
		throw new NodeOperationError(this.getNode(), "Add at least one field to 'Update Fields'", {
			itemIndex,
			description: 'Nothing was sent to Firefly III, because there is nothing to change.',
		});
	}

	const options = readCollection(this, 'options', itemIndex);
	const traceId = asTraceId(this, options.traceId, itemIndex);
	await checkPeriod(this, path, body, itemIndex, traceId);

	const reply = await apiRequest(this, { method: 'PUT', path, body, itemIndex, traceId });
	return [isPlainObject(reply.data) ? simplifyRecord(reply.data) : reply];
}
