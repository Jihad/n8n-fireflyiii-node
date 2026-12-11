import type { INodePropertyOptions } from 'n8n-workflow';

/**
 * Account types, in the two sets Firefly III uses. An account is created as
 * one of four types. The list and the search are narrowed by another set,
 * which has `all` and `cash` and spells the liabilities in the plural. Both
 * lists live here so the two sets cannot be mixed up elsewhere.
 */
export const TYPE_OPTIONS: INodePropertyOptions[] = [
	{
		name: 'Asset',
		value: 'asset',
		description: 'An account of your own, such as a checking or savings account',
	},
	{
		name: 'Expense',
		value: 'expense',
		description: 'Where you spend money, such as a shop or a landlord',
	},
	{
		name: 'Liability',
		value: 'liability',
		description: 'A loan, a debt or a mortgage',
	},
	{
		name: 'Revenue',
		value: 'revenue',
		description: 'Where your money comes from, such as an employer',
	},
];

export const TYPE_FILTER_OPTIONS: INodePropertyOptions[] = [
	{ name: 'All', value: 'all' },
	{ name: 'Asset', value: 'asset' },
	{ name: 'Cash', value: 'cash' },
	{ name: 'Expense', value: 'expense' },
	{ name: 'Liabilities', value: 'liabilities' },
	{ name: 'Revenue', value: 'revenue' },
];

/** The values an option list offers, as the parameter readers take them. */
export function valuesOf(options: INodePropertyOptions[]): string[] {
	return options.map((option) => String(option.value));
}
