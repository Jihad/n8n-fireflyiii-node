import type { IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { outputProperties, traceIdOption } from '../../helpers/descriptions';
import { RecordWithFiles } from '../../helpers/files';
import { readOutputChoice, shapeRecords } from '../../helpers/output';
import { asTraceId, isPlainObject, readCollection, readString } from '../../helpers/params';
import { apiRequest, apiRequestFile } from '../../transport';
import type { OperationRecord } from '../router';
import { attachmentIdProperty, readAttachmentId, recordOf } from './fields';

const show = { resource: ['attachment'], operation: ['download'] };

export const description: INodeProperties[] = [
	attachmentIdProperty(show),
	...outputProperties(show, 'filename,mime,size'),
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: { show },
		options: [
			{
				displayName: 'Put Output File in Field',
				name: 'binaryPropertyName',
				type: 'string',
				default: 'data',
				placeholder: 'e.g. data',
				description: 'The name of the binary field of the output item that gets the file',
			},
			traceIdOption,
		],
	},
];

/**
 * The name a downloaded file gets, from the `filename` of its record. Firefly
 * III stores that name as it was given, with any folder: `../up/a.txt` stays
 * so in the record (6.4.0 and 6.7.17). Only what follows the last slash is
 * kept, so that the name never leads out of the folder a workflow writes the
 * file to.
 */
function plainFileName(value: unknown): string | undefined {
	if (typeof value !== 'string') return undefined;
	const last = value.split(/[\\/]/).pop()?.trim();
	return last === undefined || last === '' || last === '.' || last === '..' ? undefined : last;
}

/**
 * The file of an attachment, with its record.
 *
 * Firefly III sends every file as `application/octet-stream`, and writes a
 * name that is not ASCII into the header of the download as it is, which an
 * HTTP client reads as other letters. The record has both right: the type
 * Firefly III worked out from the bytes at the upload, and the name. So the
 * record is read first, and the file gets its name and its type from there.
 */
export async function execute(
	this: IExecuteFunctions,
	itemIndex: number,
): Promise<OperationRecord[]> {
	const id = readAttachmentId(this, itemIndex);
	const options = readCollection(this, 'options', itemIndex);
	const traceId = asTraceId(this, options.traceId, itemIndex);
	const output = readOutputChoice(this, itemIndex);
	const property =
		readString(
			this,
			'options.binaryPropertyName',
			itemIndex,
			'Put Output File in Field',
			'data',
		).trim() || 'data';

	const record = recordOf(
		await apiRequest(this, { method: 'GET', path: ['attachments', id], itemIndex, traceId }),
	);
	// For an attachment without a file, Firefly III answers HTTP 500 "File has
	// not been uploaded (yet)" here, which says what is wrong.
	const file = await apiRequestFile(this, {
		method: 'GET',
		path: ['attachments', id, 'download'],
		itemIndex,
		traceId,
	});

	const attributes = isPlainObject(record.attributes) ? record.attributes : {};
	const mime = typeof attributes.mime === 'string' ? attributes.mime.trim() : '';
	const [json] = shapeRecords([record], output.mode, output.fields);
	return [
		new RecordWithFiles(json, {
			[property]: {
				data: file.data,
				fileName: plainFileName(attributes.filename) ?? file.fileName ?? `attachment-${id}`,
				// Left out, n8n works the type out from the name.
				mimeType: mime === '' ? undefined : mime,
			},
		}),
	];
}
