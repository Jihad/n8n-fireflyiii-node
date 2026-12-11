import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { fieldProperties, fieldsToBody } from '../../helpers/fields';
import { readRecordId, recordLocator } from '../../helpers/locators';
import { simplifyRecord } from '../../helpers/output';
import { asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { apiRequest } from '../../transport';
import { accountsProperty, asAccounts, linkedAccounts } from './accounts';
import { UPDATE_FIELDS } from './fields';

const show = { resource: ['piggyBank'], operation: ['update'] };

const accounts = accountsProperty(
	"The accounts the piggy bank saves in from now on. An account you do not list is taken off the piggy bank, and what was saved in it is no longer part of the piggy bank. Leave 'Accounts' out to keep the accounts as they are.",
);

export const description: INodeProperties[] = [
	recordLocator({
		displayName: 'Piggy Bank',
		name: 'piggyBankId',
		searchListMethod: 'searchPiggyBanks',
		displayOptions: { show },
	}),
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add field',
		default: {},
		description: 'Only the fields you add are changed. A field you add and leave empty is cleared.',
		displayOptions: { show },
		options: [...fieldProperties(UPDATE_FIELDS), accounts].sort((a, b) =>
			a.displayName.localeCompare(b.displayName),
		),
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

const DATE = /^\d{4}-\d{2}-\d{2}/;

/** The attributes of the piggy bank as it is now. */
async function readCurrent(
	context: IExecuteFunctions,
	id: string,
	itemIndex: number,
	traceId: string | undefined,
): Promise<IDataObject> {
	const reply = await apiRequest(context, {
		method: 'GET',
		path: ['piggy-banks', id],
		itemIndex,
		traceId,
	});
	const attributes = isPlainObject(reply.data) ? reply.data.attributes : undefined;
	return isPlainObject(attributes) ? attributes : {};
}

export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const id = readRecordId(this, 'piggyBankId', itemIndex, 'Piggy Bank');
	const values = readCollection(this, 'updateFields', itemIndex);
	const body = fieldsToBody(this, values, UPDATE_FIELDS, itemIndex, { clearEmpty: true });
	const listed = Object.prototype.hasOwnProperty.call(values, 'accounts')
		? asAccounts(this, values.accounts, itemIndex)
		: undefined;

	if (listed === undefined && Object.keys(body).length === 0) {
		throw new NodeOperationError(this.getNode(), "Add at least one field to 'Update Fields'", {
			itemIndex,
			description: 'Nothing was sent to Firefly III, because there is nothing to change.',
		});
	}
	// Newer versions of Firefly III take an empty list and change nothing;
	// older ones answer 422. Neither takes the accounts away.
	if (listed !== undefined && listed.length === 0) {
		throw new NodeOperationError(this.getNode(), "'Accounts' cannot be empty", {
			itemIndex,
			description:
				"A piggy bank needs at least one account. Remove 'Accounts' from the fields to leave its accounts as they are.",
		});
	}

	const options = readCollection(this, 'options', itemIndex);
	const traceId = asTraceId(this, options.traceId, itemIndex);

	// Two things Firefly III wants again on an update although it has them.
	//
	// The accounts: 6.4.0 answers 422 to an update without them, and every
	// version takes off the accounts that are not listed. So the node reads the
	// piggy bank and sends its accounts back.
	//
	// The target date: 6.4.0 answers HTTP 500 to a start date that comes
	// without one. With it, every version checks that it is after the start.
	//
	// One failure of 6.4.0 is left, and no request avoids it. With SQLite as
	// its database it answers HTTP 500 (`bcsub()`) to an update that lists an
	// account the piggy bank already has, after it has saved the name, the
	// target, the dates, the notes and the order. With PostgreSQL it does not.
	//
	// The start date: a target date that comes alone is not compared with the
	// start the piggy bank has, and one before it is stored. So the start goes
	// along, and the server checks the two.
	const needsTargetDate = body.start_date !== undefined && body.target_date === undefined;
	const needsStartDate = typeof body.target_date === 'string' && body.start_date === undefined;
	if (listed === undefined || needsTargetDate || needsStartDate) {
		const current = await readCurrent(this, id, itemIndex, traceId);
		if (listed === undefined) {
			const linked = linkedAccounts(current);
			if (linked.length > 0) body.accounts = linked;
		}
		if (needsTargetDate) {
			// The day as the server has it, in the form it takes: 6.4.0 answers
			// HTTP 500 to a date that carries a time and an offset.
			const stored: unknown = current.target_date;
			body.target_date =
				typeof stored === 'string' && DATE.test(stored) ? stored.slice(0, 10) : null;
		}
		if (needsStartDate) {
			const stored: unknown = current.start_date;
			if (typeof stored === 'string' && DATE.test(stored)) body.start_date = stored.slice(0, 10);
		}
	}
	if (listed !== undefined) body.accounts = listed;

	const reply = await apiRequest(this, {
		method: 'PUT',
		path: ['piggy-banks', id],
		body,
		itemIndex,
		traceId,
	});
	return [isPlainObject(reply.data) ? simplifyRecord(reply.data) : reply];
}
