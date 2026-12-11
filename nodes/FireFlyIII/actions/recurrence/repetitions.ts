import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { asDate, asOption, describe, isEmpty, isPlainObject } from '../../helpers/params';

/**
 * When a recurrence repeats. Firefly III takes each repetition as a type and a
 * `moment` whose format depends on the type; the node offers one field per
 * format and builds the moment itself. Checked on 6.4.0 and 6.7.17.
 */

const REPETITION_TYPES = ['daily', 'monthly', 'ndom', 'weekly', 'yearly'] as const;
type RepetitionType = (typeof REPETITION_TYPES)[number];

const WEEKDAYS = ['1', '2', '3', '4', '5', '6', '7'] as const;
const WEEKS = ['1', '2', '3', '4', '5'] as const;

const shownFor = (...types: RepetitionType[]) => ({ show: { repetitionType: types } });

/** The fields of one repetition, as each entry of a Repetitions list holds them. */
const REPETITION_VALUES: INodeProperties[] = [
	{
		displayName: 'Repeats',
		// A name of its own: Repeats of a bill offers other values.
		name: 'repetitionType',
		type: 'options',
		default: 'monthly',
		options: [
			{ name: 'Daily', value: 'daily' },
			{ name: 'Monthly', value: 'monthly', description: 'On one day of the month' },
			{
				name: 'Monthly on a Weekday',
				value: 'ndom',
				description: 'On one weekday of the month, such as the second Wednesday',
			},
			{ name: 'Weekly', value: 'weekly' },
			{ name: 'Yearly', value: 'yearly' },
		],
	},
	{
		displayName: 'Day of Month',
		name: 'dayOfMonth',
		type: 'number',
		typeOptions: { minValue: 1, maxValue: 31 },
		default: 1,
		description: 'The day of the month, from 1 to 31',
		displayOptions: shownFor('monthly'),
	},
	{
		displayName: 'Week of Month',
		name: 'weekOfMonth',
		type: 'options',
		default: '1',
		options: [
			{
				name: 'Fifth',
				value: '5',
				description: 'In a month without a fifth one, Firefly III moves on to the next month',
			},
			{ name: 'First', value: '1' },
			{ name: 'Fourth', value: '4' },
			{ name: 'Second', value: '2' },
			{ name: 'Third', value: '3' },
		],
		description: 'Which of the weekdays of the month',
		displayOptions: shownFor('ndom'),
	},
	{
		displayName: 'Weekday',
		name: 'weekday',
		type: 'options',
		default: '1',
		options: [
			{ name: 'Friday', value: '5' },
			{ name: 'Monday', value: '1' },
			{ name: 'Saturday', value: '6' },
			{ name: 'Sunday', value: '7' },
			{ name: 'Thursday', value: '4' },
			{ name: 'Tuesday', value: '2' },
			{ name: 'Wednesday', value: '3' },
		],
		displayOptions: shownFor('ndom', 'weekly'),
	},
	{
		displayName: 'Day of Year',
		name: 'dayOfYear',
		type: 'dateTime',
		default: '',
		description:
			'A date with the month and the day to repeat on. Its year does not matter. Firefly III moves 29 February to 1 March.',
		displayOptions: shownFor('yearly'),
	},
	{
		displayName: 'Skip',
		name: 'skip',
		type: 'number',
		typeOptions: { minValue: 0, maxValue: 31 },
		default: 0,
		description:
			'How many times to leave out between two transactions. With 1, a weekly repetition creates a transaction every other week.',
	},
	{
		displayName: 'On a Weekend',
		name: 'weekend',
		type: 'options',
		default: 1,
		description: 'What Firefly III does when the day falls on a Saturday or a Sunday',
		options: [
			{ name: 'Create Anyway', value: 1 },
			{ name: 'Create Nothing', value: 2 },
			{ name: 'Create on the Friday Before', value: 3 },
			{ name: 'Create on the Monday After', value: 4 },
		],
	},
];

/** A Repetitions list: each entry is one repetition. */
export function repetitionsProperty(
	name: string,
	description: string,
	displayOptions: INodeProperties['displayOptions'],
): INodeProperties {
	return {
		displayName: 'Repetitions',
		name,
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		placeholder: 'Add repetition',
		default: {},
		description,
		displayOptions,
		options: [{ displayName: 'Repetition', name: 'repetition', values: REPETITION_VALUES }],
	};
}

function fail(context: IExecuteFunctions, itemIndex: number, message: string) {
	return new NodeOperationError(context.getNode(), message, { itemIndex });
}

/** A whole number between `min` and `max`, as a number field or an expression gives it. */
function wholeNumber(
	context: IExecuteFunctions,
	value: unknown,
	itemIndex: number,
	label: string,
	range: [number, number],
): number | undefined {
	if (isEmpty(value)) return undefined;
	const number = typeof value === 'string' ? Number(value.trim()) : value;
	const [min, max] = range;
	if (typeof number === 'number' && Number.isInteger(number) && number >= min && number <= max) {
		return number;
	}
	throw fail(
		context,
		itemIndex,
		`${label} must be a whole number from ${min} to ${max}, but got ${describe(value)}`,
	);
}

/** One of the values an options field offers. A number from an expression is read as text. */
function choice<T extends string>(
	context: IExecuteFunctions,
	value: unknown,
	itemIndex: number,
	label: string,
	allowed: readonly T[],
): T | undefined {
	const text = typeof value === 'number' ? String(value) : value;
	return asOption(context, text, itemIndex, label, allowed);
}

function required<T>(
	context: IExecuteFunctions,
	value: T | undefined,
	itemIndex: number,
	label: string,
): T {
	if (value === undefined) throw fail(context, itemIndex, `${label} is required`);
	return value;
}

/** The `moment` Firefly III takes for a repetition of this type. Always text: 6.7.17 refuses a number. */
function momentOf(
	context: IExecuteFunctions,
	type: RepetitionType,
	entry: IDataObject,
	itemIndex: number,
	where: string,
): string {
	const weekday = () =>
		required(
			context,
			choice(context, entry.weekday, itemIndex, `Weekday${where}`, WEEKDAYS),
			itemIndex,
			`Weekday${where}`,
		);
	switch (type) {
		case 'daily':
			return '';
		case 'weekly':
			return weekday();
		case 'ndom': {
			const label = `Week of Month${where}`;
			const week = required(
				context,
				choice(context, entry.weekOfMonth, itemIndex, label, WEEKS),
				itemIndex,
				label,
			);
			return `${week},${weekday()}`;
		}
		case 'monthly': {
			const label = `Day of Month${where}`;
			const day = wholeNumber(context, entry.dayOfMonth, itemIndex, label, [1, 31]);
			return String(required(context, day, itemIndex, label));
		}
		case 'yearly': {
			const label = `Day of Year${where}`;
			return required(
				context,
				asDate(context, entry.dayOfYear, itemIndex, label),
				itemIndex,
				label,
			);
		}
	}
}

/**
 * Reads the repetitions of the list `name` in the shape Firefly III takes them.
 * An empty list is returned as such.
 */
export function readRepetitions(
	context: IExecuteFunctions,
	name: string,
	itemIndex: number,
): IDataObject[] {
	const raw: unknown = context.getNodeParameter(name, itemIndex, {});
	const entries: unknown = isPlainObject(raw) ? raw.repetition : undefined;
	if (entries === undefined || entries === null) return [];
	const list: unknown[] = Array.isArray(entries) ? entries : [entries];
	if (!list.every(isPlainObject)) {
		throw fail(
			context,
			itemIndex,
			`Repetitions must be a list of repetitions, but got ${describe(entries)}`,
		);
	}

	return list.map((entry, index) => {
		const where = list.length > 1 ? ` in repetition ${index + 1}` : '';
		const typeLabel = `Repeats${where}`;
		const type = required(
			context,
			asOption(context, entry.repetitionType, itemIndex, typeLabel, REPETITION_TYPES),
			itemIndex,
			typeLabel,
		);
		return {
			type,
			moment: momentOf(context, type, entry, itemIndex, where),
			skip: wholeNumber(context, entry.skip, itemIndex, `Skip${where}`, [0, 31]) ?? 0,
			weekend: wholeNumber(context, entry.weekend, itemIndex, `On a Weekend${where}`, [1, 4]) ?? 1,
		};
	});
}
