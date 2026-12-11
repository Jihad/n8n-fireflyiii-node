import type { IDataObject } from 'n8n-workflow';

/** One file an operation hands over: its bytes, and what is known about them. */
export interface OutputFile {
	data: Buffer;
	fileName?: string;
	/** Left out, n8n works the type out from the name and the bytes. */
	mimeType?: string;
}

/**
 * A record that comes with files, for an operation such as Export Data or the
 * download of an attachment.
 *
 * An operation returns plain records, and only the router makes n8n items of
 * them. A file does not fit in a record: n8n keeps it next to the JSON of an
 * item, and stores it through a helper of the execution, in memory or on disk
 * as the instance is set up. So an operation that has a file returns this in
 * place of a plain record, with the bytes as they arrived, and the router
 * stores them and builds the item. The operation still creates no item, and
 * pairing and continue-on-fail stay where they are.
 *
 * `files` maps the name of each binary property of the item to its file.
 *
 * It is a class so that the router can tell it from a record with `instanceof`.
 * A plain object of any shape could also be something Firefly III sent.
 */
export class RecordWithFiles {
	constructor(
		readonly json: IDataObject,
		readonly files: Record<string, OutputFile>,
	) {}
}
