import type { INodeProperties } from 'n8n-workflow';

/**
 * The resource and operations a shared parameter is shown for, with any other
 * parameter it depends on.
 */
export type ShowFor = {
	resource: string[];
	operation: string[];
	[parameter: string]: string[];
};

/** Return All and Limit, for every operation that returns a list. */
export function listProperties(show: ShowFor): INodeProperties[] {
	return [
		{
			displayName: 'Return All',
			name: 'returnAll',
			type: 'boolean',
			default: false,
			description: 'Whether to return all results or only up to a given limit',
			displayOptions: { show },
		},
		{
			displayName: 'Limit',
			name: 'limit',
			type: 'number',
			typeOptions: { minValue: 1 },
			default: 50,
			description: 'Max number of results to return',
			displayOptions: { show: { ...show, returnAll: [false] } },
		},
	];
}

/**
 * The Output parameter and its Fields companion, for operations that return
 * records. `exampleFields` are two or three field names of that record, shown
 * as the placeholder of Fields. `fieldsDescription` replaces the description of
 * Fields where naming a field needs explaining.
 */
export function outputProperties(
	show: ShowFor,
	exampleFields: string,
	fieldsDescription = 'Comma-separated names of the fields to return. The ID is always included.',
): INodeProperties[] {
	return [
		{
			displayName: 'Output',
			name: 'output',
			type: 'options',
			noDataExpression: true,
			default: 'simplified',
			displayOptions: { show },
			options: [
				{
					name: 'Raw',
					value: 'raw',
					description: 'The record exactly as Firefly III returns it',
				},
				{
					name: 'Selected Fields',
					value: 'selectedFields',
					description: 'Only the fields you name',
				},
				{
					name: 'Simplified',
					value: 'simplified',
					description: 'The ID and the fields of the record, without the fields that are null',
				},
			],
		},
		{
			displayName: 'Fields',
			name: 'fields',
			type: 'string',
			default: '',
			required: true,
			placeholder: `e.g. ${exampleFields}`,
			description: fieldsDescription,
			displayOptions: { show: { ...show, output: ['selectedFields'] } },
		},
	];
}

/** Optional per-request trace ID, placed inside an operation's Options collection. */
export const traceIdOption: INodeProperties = {
	displayName: 'Trace ID',
	name: 'traceId',
	type: 'string',
	default: '',
	placeholder: 'e.g. 123e4567-e89b-12d3-a456-426614174000',
	description: 'A UUID sent in the X-Trace-ID header, to find this request in the Firefly III logs',
};
