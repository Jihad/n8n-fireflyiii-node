import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { fieldProperties, fieldsToBody } from '../../helpers/fields';
import { simplifyRecord } from '../../helpers/output';
import { asTraceId, readCollection } from '../../helpers/params';
import { apiRequest, apiRequestUpload } from '../../transport';
import {
	TEXT_FIELDS,
	attachmentIdProperty,
	readAttachmentId,
	readInputFile,
	recordOf,
	withOutcome,
} from './fields';

const show = { resource: ['attachment'], operation: ['update'] };

const REPLACE_FILE_LABEL = 'Replace File From Field';

/** A second upload replaces the file of an attachment (6.4.0 and 6.7.17). */
const replaceFileProperty: INodeProperties = {
	displayName: REPLACE_FILE_LABEL,
	name: 'replaceFileFrom',
	type: 'string',
	default: 'data',
	placeholder: 'e.g. data',
	description:
		"The name of the binary field of the input item that holds the new file. It takes the place of the file the attachment has. The file name of the attachment stays as it is, unless you add 'File Name'.",
};

export const description: INodeProperties[] = [
	attachmentIdProperty(show),
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add field',
		default: {},
		description: 'Only the fields you add are changed. No field of an attachment can be cleared.',
		displayOptions: { show },
		options: [...fieldProperties(TEXT_FIELDS), replaceFileProperty].sort((a, b) =>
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

/**
 * Changes the file name, the title and the notes of an attachment, and
 * replaces its file. The texts go in one PUT. A file is uploaded after that,
 * and the record is read again, because only then it has the new size, type
 * and hash.
 */
export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const id = readAttachmentId(this, itemIndex);
	const fields = readCollection(this, 'updateFields', itemIndex);
	const body = fieldsToBody(this, fields, TEXT_FIELDS, itemIndex, { clearEmpty: true });
	const replacesFile = Object.prototype.hasOwnProperty.call(fields, replaceFileProperty.name);
	const file = replacesFile
		? await readInputFile(this, fields[replaceFileProperty.name], itemIndex, REPLACE_FILE_LABEL)
		: undefined;
	const changesTexts = Object.keys(body).length > 0;
	if (!changesTexts && file === undefined) {
		throw new NodeOperationError(this.getNode(), "Add at least one field to 'Update Fields'", {
			itemIndex,
			description: 'Nothing was sent to Firefly III, because there is nothing to change.',
		});
	}

	const options = readCollection(this, 'options', itemIndex);
	const traceId = asTraceId(this, options.traceId, itemIndex);
	const path = ['attachments', id];
	let reply: IDataObject = {};
	if (changesTexts) {
		reply = await apiRequest(this, { method: 'PUT', path, body, itemIndex, traceId });
	}
	if (file !== undefined) {
		try {
			await apiRequestUpload(this, { path: [...path, 'upload'], itemIndex, traceId }, file.data);
		} catch (error) {
			// The texts are changed by now, which the reply to the upload cannot say.
			const explained = changesTexts
				? withOutcome(error, 'The other fields were changed, but the file was not replaced')
				: error;
			throw explained;
		}
		try {
			reply = await apiRequest(this, { method: 'GET', path, itemIndex, traceId });
		} catch (error) {
			const explained = withOutcome(
				error,
				'The file was replaced, but the attachment could not be read afterwards',
			);
			throw explained;
		}
	}
	return [simplifyRecord(recordOf(reply))];
}
