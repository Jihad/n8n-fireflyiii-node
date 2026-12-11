import type {
	IDataObject,
	ILoadOptionsFunctions,
	INodeListSearchItems,
	INodeListSearchResult,
} from 'n8n-workflow';

import { apiRequest } from '../transport';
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

/** `name (detail)`, or the name alone when there is no detail. Empty without a name. */
function withDetail(name: unknown, detail: unknown): string {
	if (text(name) === '') return '';
	return text(detail) === '' ? text(name) : `${text(name)} (${text(detail)})`;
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
	searchCurrencies: autocompleteSearch({
		endpoint: 'currencies',
		label: (row) => withDetail(row.name, row.code),
		value: (row) => row.code,
	}),
	searchObjectGroups: autocompleteSearch({
		endpoint: 'object-groups',
		label: (row) => row.title ?? row.name,
	}),
	searchPiggyBanks: autocompleteSearch({ endpoint: 'piggy-banks', label: byName }),
	searchRecurrences: autocompleteSearch({ endpoint: 'recurring', label: byName }),
	searchRuleGroups: autocompleteSearch({ endpoint: 'rule-groups', label: byName }),
	searchRules: autocompleteSearch({ endpoint: 'rules', label: byName }),
	searchTags: autocompleteSearch({ endpoint: 'tags', label: (row) => row.name ?? row.tag }),
	// Each row is one split. The picker selects the transaction it belongs to,
	// so a transaction with several matching splits is listed once.
	searchTransactions: autocompleteSearch({
		endpoint: 'transactions',
		label: (row) =>
			text(row.name) === '' ? '' : `#${text(row.transaction_group_id)}: ${text(row.name)}`,
		value: (row) => row.transaction_group_id,
	}),
};
