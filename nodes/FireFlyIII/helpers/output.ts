import type { IDataObject, IExecuteFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { isPlainObject, readOption, readString } from './params';
import { toList } from './values';

export const OUTPUT_MODES = ['simplified', 'raw', 'selectedFields'] as const;
export type OutputMode = (typeof OUTPUT_MODES)[number];

/** Removes keys whose value is `null`, at every depth. Arrays keep their length. */
function withoutNulls(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(withoutNulls);
	if (!isPlainObject(value)) return value;
	const result: IDataObject = {};
	for (const [key, entry] of Object.entries(value)) {
		if (entry === null) continue;
		result[key] = withoutNulls(entry) as IDataObject[string];
	}
	return result;
}

/**
 * Flattens a Firefly III record (`{ type, id, attributes, links }`) to its ID
 * followed by its attributes. A reply that is not such a record is returned
 * as it is.
 */
export function flattenRecord(record: IDataObject): IDataObject {
	if (!isPlainObject(record.attributes)) return record;
	if (record.id === undefined || record.id === null) return { ...record.attributes };
	// The record's own ID comes first and wins over an attribute of that name.
	const flat: IDataObject = { id: record.id, ...record.attributes };
	flat.id = record.id;
	return flat;
}

/** The flattened record without its `null` values. */
export function simplifyRecord(record: IDataObject): IDataObject {
	return withoutNulls(flattenRecord(record)) as IDataObject;
}

/** Keeps the named top-level fields of a record. `id` always stays. */
export function selectFields(record: IDataObject, fields: string[]): IDataObject {
	const selected: IDataObject = {};
	if (record.id !== undefined) selected.id = record.id;
	for (const field of fields) {
		if (Object.prototype.hasOwnProperty.call(record, field)) selected[field] = record[field];
	}
	return selected;
}

export function shapeRecords(
	records: IDataObject[],
	mode: OutputMode,
	fields: string[] = [],
): IDataObject[] {
	if (mode === 'raw') return records;
	if (mode === 'simplified') return records.map(simplifyRecord);
	// A field that was asked for stays in the output even when it is null.
	return records.map((record) => selectFields(flattenRecord(record), fields));
}

export interface OutputChoice {
	mode: OutputMode;
	/** The names given in Fields. Empty unless the mode is Selected Fields. */
	fields: string[];
}

/** Reads the operation's Output parameter and, for Selected Fields, its Fields. */
export function readOutputChoice(context: IExecuteFunctions, itemIndex: number): OutputChoice {
	const mode = readOption(context, 'output', itemIndex, 'Output', OUTPUT_MODES, 'simplified');
	if (mode !== 'selectedFields') return { mode, fields: [] };
	const fields = toList(readString(context, 'fields', itemIndex, 'Fields'));
	if (fields.length === 0) {
		throw new NodeOperationError(
			context.getNode(),
			"'Fields' is required when 'Output' is set to Selected Fields",
			{ itemIndex, description: 'Enter the names of the fields to return, separated by commas.' },
		);
	}
	return { mode, fields };
}

/** Applies the operation's Output parameter to the records Firefly III returned. */
export function shapeOutput(
	context: IExecuteFunctions,
	itemIndex: number,
	records: IDataObject[],
): IDataObject[] {
	const { mode, fields } = readOutputChoice(context, itemIndex);
	return shapeRecords(records, mode, fields);
}
