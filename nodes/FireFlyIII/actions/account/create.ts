import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import {
	fieldProperties,
	fieldsToBody,
	readFieldValues,
	requireFields,
} from '../../helpers/fields';
import type { Field } from '../../helpers/fields';
import { checkLocation } from '../../helpers/location';
import { simplifyRecord } from '../../helpers/output';
import { asTraceId, isPlainObject, readCollection } from '../../helpers/params';
import { apiRequest } from '../../transport';
import {
	ADDITIONAL_FIELDS,
	accountRoleField,
	createInterestPeriodField,
	creditCardTypeField,
	interestField,
	liabilityDirectionField,
	liabilityTypeField,
	monthlyPaymentDateField,
	nameField,
	typeField,
} from './fields';

const show = { resource: ['account'], operation: ['create'] };

/**
 * A field as a parameter of its own, shown while the parameters in `when` have
 * the given values.
 */
function ownParameter(field: Field, required: boolean, when: Record<string, string[]> = {}): Field {
	const property: INodeProperties = {
		...field.property,
		displayOptions: { show: { ...show, ...when } },
	};
	if (required) property.required = true;
	return { ...field, property };
}

const asset = { accountType: ['asset'] };
const creditCard = { accountType: ['asset'], accountRole: ['ccAsset'] };
const liability = { accountType: ['liability'] };

const name = ownParameter(nameField, true);
const type = ownParameter(typeField, true);
const accountRole = ownParameter(accountRoleField, true, asset);
const creditCardType = ownParameter(creditCardTypeField, true, creditCard);
const monthlyPaymentDate = ownParameter(monthlyPaymentDateField, true, creditCard);
const liabilityType = ownParameter(liabilityTypeField, true, liability);
const liabilityDirection = ownParameter(liabilityDirectionField, true, liability);
const interest = ownParameter(interestField, false, liability);
const interestPeriod = ownParameter(createInterestPeriodField, false, liability);

export const description: INodeProperties[] = [
	name.property,
	type.property,
	accountRole.property,
	creditCardType.property,
	monthlyPaymentDate.property,
	liabilityType.property,
	liabilityDirection.property,
	interest.property,
	interestPeriod.property,
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add field',
		default: {},
		displayOptions: { show },
		options: fieldProperties(ADDITIONAL_FIELDS),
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
	const read = (fields: Field[]) =>
		fieldsToBody(this, readFieldValues(this, fields, itemIndex), fields, itemIndex, {
			clearEmpty: false,
		});
	// The editor marks these as required, but an expression or an AI agent can
	// still leave one empty, and Firefly III would answer 422.
	const readRequired = (fields: Field[], where = '') => {
		const part = read(fields);
		requireFields(this, part, fields, itemIndex, where);
		return part;
	};

	// Only the fields of the chosen type are read: a node that was switched from
	// one type to another may still hold the values of the first.
	const body = readRequired([name, type]);
	if (body.type === 'asset') {
		Object.assign(body, readRequired([accountRole], " when 'Type' is Asset"));
		if (body.account_role === 'ccAsset') {
			Object.assign(
				body,
				readRequired([creditCardType, monthlyPaymentDate], " when 'Account Role' is Credit Card"),
			);
		}
	}
	if (body.type === 'liability') {
		Object.assign(
			body,
			readRequired([liabilityType, liabilityDirection], " when 'Type' is Liability"),
			read([interest]),
		);
		// The period has a default, so n8n always hands one over. It says nothing
		// about an account that has no interest.
		if (body.interest !== undefined) Object.assign(body, read([interestPeriod]));
	}
	Object.assign(
		body,
		fieldsToBody(
			this,
			readCollection(this, 'additionalFields', itemIndex),
			ADDITIONAL_FIELDS,
			itemIndex,
			{ clearEmpty: false },
		),
	);

	checkLocation(this, body, itemIndex);

	const options = readCollection(this, 'options', itemIndex);
	const reply = await apiRequest(this, {
		method: 'POST',
		path: ['accounts'],
		body,
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	return [isPlainObject(reply.data) ? simplifyRecord(reply.data) : reply];
}
