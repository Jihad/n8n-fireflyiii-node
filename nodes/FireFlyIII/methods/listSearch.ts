import type {
	IDataObject,
	ILoadOptionsFunctions,
	INodeListSearchItems,
	INodeListSearchResult,
} from 'n8n-workflow';

import { recurrenceAccountTypesFor } from '../actions/recurrence/types';
import { accountTypesFor } from '../actions/transaction/types';
import { isPlainObject } from '../helpers/params';
import { apiRequest, apiRequestAllItems } from '../transport';
import type { QueryParams } from '../transport';

/** Rows asked from an autocomplete endpoint. They do not paginate. */
const SEARCH_LIMIT = 50;

type ListSearch = (this: ILoadOptionsFunctions, filter?: string) => Promise<INodeListSearchResult>;

interface AutocompleteSource {
	/** Path segment after `/autocomplete/`. */
	endpoint: string;
	label: (row: IDataObject) => unknown;
	value?: (row: IDataObject) => unknown;
	/** Extra query parameters, for example to narrow accounts by type. */
	query?: (context: ILoadOptionsFunctions) => QueryParams;
}

function text(value: unknown): string {
	return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

/**
 * Builds the search function behind a record picker from one of Firefly III's
 * autocomplete endpoints. Rows without a usable name or value are skipped, and
 * so is a row whose value is already in the list.
 */
export function autocompleteSearch(source: AutocompleteSource): ListSearch {
	return async function (this: ILoadOptionsFunctions, filter?: string) {
		const rows = await apiRequest<IDataObject[]>(this, {
			method: 'GET',
			path: ['autocomplete', source.endpoint],
			query: { ...source.query?.(this), query: filter ?? '', limit: SEARCH_LIMIT },
		});

		const results: INodeListSearchItems[] = [];
		const seen = new Set<string>();
		for (const row of Array.isArray(rows) ? rows : []) {
			const name = text(source.label(row));
			const value = text((source.value ?? ((entry) => entry.id))(row));
			if (name === '' || value === '' || seen.has(value)) continue;
			seen.add(value);
			results.push({ name, value });
		}
		return { results };
	};
}

const byName = (row: IDataObject) => row.name;
const tagName = (row: IDataObject) => row.name ?? row.tag;

/** `name (detail)`, or the name alone when there is no detail. Empty without a name. */
function withDetail(name: unknown, detail: unknown): string {
	if (text(name) === '') return '';
	return text(detail) === '' ? text(name) : `${text(name)} (${text(detail)})`;
}

/**
 * The transaction type chosen in the form the picker belongs to. It is next to
 * the picker when both are in Update Fields or in one split, and a parameter
 * of its own on create. An expression is not a type that can be read here.
 */
function transactionType(context: ILoadOptionsFunctions): string | undefined {
	// Only Create has a Type of its own. On another operation a value of that
	// name is a leftover.
	const ownType = context.getCurrentNodeParameter('operation') === 'create' ? ['type'] : [];
	for (const path of ['&type', ...ownType]) {
		const value: unknown = context.getCurrentNodeParameter(path);
		if (typeof value === 'string' && value !== '' && !value.startsWith('=')) return value;
	}
	return undefined;
}

/** Accounts that a transaction of the chosen type can use on one side. */
function accountsFor(side: 'source' | 'destination'): ListSearch {
	return autocompleteSearch({
		endpoint: 'accounts',
		label: (row) => withDetail(row.name, row.type),
		query: (context) => ({ types: accountTypesFor(side, transactionType(context)) }),
	});
}

/** The account types a piggy bank can save in, as `/autocomplete/accounts` takes them in `types`. */
const PIGGY_BANK_ACCOUNT_TYPES = 'Asset account,Loan,Debt,Mortgage';

/**
 * The type of the recurrence the picker belongs to. Only Create has one: an
 * update cannot change the type, so its pickers are not narrowed.
 */
function recurrenceType(context: ILoadOptionsFunctions): string | undefined {
	if (context.getCurrentNodeParameter('operation') !== 'create') return undefined;
	const value: unknown = context.getCurrentNodeParameter('recurrenceType');
	return typeof value === 'string' && !value.startsWith('=') ? value : undefined;
}

/** Accounts that a recurrence of the chosen type can use on one side. */
function recurrenceAccountsFor(side: 'source' | 'destination'): ListSearch {
	return autocompleteSearch({
		endpoint: 'accounts',
		label: (row) => withDetail(row.name, row.type),
		query: (context) => ({ types: recurrenceAccountTypesFor(side, recurrenceType(context)) }),
	});
}

/**
 * Link types have no autocomplete endpoint, so the list of them is read and
 * filtered here. A server has the four it comes with and those a user added.
 *
 * Each entry says what the inward transaction does to the outward one, such as
 * "Refund: inward (partially) refunds outward". That is the outward phrase of
 * the type: Firefly III shows it on the transaction a link was stored with as
 * `inward_id`. See `actions/transactionLink/fields.ts`.
 */
async function searchLinkTypes(
	this: ILoadOptionsFunctions,
	filter?: string,
): Promise<INodeListSearchResult> {
	const rows = await apiRequestAllItems(this, { method: 'GET', path: ['link-types'] });
	const wanted = (filter ?? '').trim().toLowerCase();
	const results: INodeListSearchItems[] = [];
	for (const row of rows) {
		const attributes = isPlainObject(row.attributes) ? row.attributes : {};
		const name = text(attributes.name);
		const value = text(row.id);
		if (name === '' || value === '') continue;
		const words = [name, text(attributes.inward), text(attributes.outward)].join(' ');
		if (wanted !== '' && !words.toLowerCase().includes(wanted)) continue;
		const phrase = text(attributes.outward);
		results.push({ name: phrase === '' ? name : `${name}: inward ${phrase} outward`, value });
	}
	return { results };
}

// The `currencies-with-code` and `transactions-with-id` endpoints of older
// Firefly III versions are not used: they were removed after 6.4.0.
export const listSearch = {
	searchAccounts: autocompleteSearch({
		endpoint: 'accounts',
		label: (row) => withDetail(row.name, row.type),
	}),
	searchBills: autocompleteSearch({ endpoint: 'bills', label: byName }),
	searchBudgets: autocompleteSearch({ endpoint: 'budgets', label: byName }),
	searchCategories: autocompleteSearch({ endpoint: 'categories', label: byName }),
	searchDestinationAccounts: accountsFor('destination'),
	searchCurrencies: autocompleteSearch({
		endpoint: 'currencies',
		label: (row) => withDetail(row.name, row.code),
		value: (row) => row.code,
	}),
	searchLinkTypes,
	searchObjectGroups: autocompleteSearch({
		endpoint: 'object-groups',
		label: (row) => row.title ?? row.name,
	}),
	// A piggy bank saves in asset accounts and liabilities. Firefly III answers
	// HTTP 500 to an expense or a revenue account.
	searchPiggyBankAccounts: autocompleteSearch({
		endpoint: 'accounts',
		label: (row) => withDetail(row.name, row.type),
		query: () => ({ types: PIGGY_BANK_ACCOUNT_TYPES }),
	}),
	searchPiggyBanks: autocompleteSearch({ endpoint: 'piggy-banks', label: byName }),
	searchRecurrenceDestinationAccounts: recurrenceAccountsFor('destination'),
	searchRecurrences: autocompleteSearch({ endpoint: 'recurring', label: byName }),
	searchRecurrenceSourceAccounts: recurrenceAccountsFor('source'),
	searchRuleGroups: autocompleteSearch({ endpoint: 'rule-groups', label: byName }),
	searchRules: autocompleteSearch({ endpoint: 'rules', label: byName }),
	searchSourceAccounts: accountsFor('source'),
	// The name, not the ID: Firefly III looks a tag up by name before it tries an
	// ID, so the ID of one tag reaches another that is named like it.
	searchTags: autocompleteSearch({ endpoint: 'tags', label: tagName, value: tagName }),
	// Each row is one split. The picker selects the transaction it belongs to,
	// so a transaction with several matching splits is listed once.
	searchTransactions: autocompleteSearch({
		endpoint: 'transactions',
		label: (row) =>
			text(row.name) === '' ? '' : `#${text(row.transaction_group_id)}: ${text(row.name)}`,
		value: (row) => row.transaction_group_id,
	}),
};
