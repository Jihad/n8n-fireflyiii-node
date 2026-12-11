import { describe, expect, it } from 'vitest';

import {
	selectFields,
	shapeOutput,
	shapeRecords,
	simplifyRecord,
} from '../../nodes/FireFlyIII/helpers/output';
import { fakeExecute } from '../support/fake-context';

const account = {
	type: 'accounts',
	id: '5',
	attributes: {
		name: 'Checking',
		type: 'asset',
		iban: null,
		current_balance: '12.50',
		nested: { keep: 0, drop: null, list: [{ a: null, b: false }] },
	},
	links: { self: 'https://firefly.test/api/v1/accounts/5' },
};

describe('simplifyRecord', () => {
	it('lifts the attributes next to the ID and drops links and nulls', () => {
		expect(simplifyRecord(account)).toEqual({
			id: '5',
			name: 'Checking',
			type: 'asset',
			current_balance: '12.50',
			nested: { keep: 0, list: [{ b: false }] },
		});
	});

	it('only drops nulls from a reply that is not a record', () => {
		expect(simplifyRecord({ version: '6.4.0', os: null })).toEqual({ version: '6.4.0' });
	});

	it('does not change the record it is given', () => {
		const copy = structuredClone(account);
		simplifyRecord(account);
		expect(account).toEqual(copy);
	});
});

describe('simplifyRecord with an unusual record', () => {
	it('keeps the ID of the record first, even when an attribute is called id', () => {
		const record = { id: '5', attributes: { id: 'other', name: 'x' } };
		expect(simplifyRecord(record)).toEqual({ id: '5', name: 'x' });
		expect(Object.keys(simplifyRecord(record))).toEqual(['id', 'name']);
	});

	it('handles a record without an ID', () => {
		expect(simplifyRecord({ attributes: { name: 'x', gone: null } })).toEqual({ name: 'x' });
	});
});

describe('selectFields', () => {
	it('ignores names that are not fields of the record', () => {
		const selected = selectFields({ id: '1', name: 'Checking' }, [
			'name',
			'missing',
			'toString',
			'constructor',
			'__proto__',
		]);
		expect(selected).toEqual({ id: '1', name: 'Checking' });
		expect(Object.keys(selected)).toEqual(['id', 'name']);
	});

	it('keeps the named fields and always the ID', () => {
		expect(selectFields({ id: '5', name: 'Checking', type: 'asset' }, ['name', 'missing'])).toEqual(
			{
				id: '5',
				name: 'Checking',
			},
		);
	});
});

describe('shapeRecords', () => {
	it('returns records untouched in raw mode', () => {
		expect(shapeRecords([account], 'raw')).toEqual([account]);
	});

	it('selects fields from the flattened record', () => {
		expect(shapeRecords([account], 'selectedFields', ['current_balance'])).toEqual([
			{ id: '5', current_balance: '12.50' },
		]);
	});

	it('keeps a field that was asked for when it is null, so every item has the same keys', () => {
		expect(shapeRecords([account], 'selectedFields', ['name', 'iban'])).toEqual([
			{ id: '5', name: 'Checking', iban: null },
		]);
	});

	it('drops nulls only in simplified mode', () => {
		expect(shapeRecords([account], 'simplified')[0]).not.toHaveProperty('iban');
	});
});

describe('shapeOutput', () => {
	it('simplifies by default', () => {
		const { context } = fakeExecute();
		expect(shapeOutput(context, 0, [account])[0]).toMatchObject({ id: '5', name: 'Checking' });
	});

	it('follows the Output and Fields parameters', () => {
		const raw = fakeExecute({ parameters: { output: 'raw' } });
		expect(shapeOutput(raw.context, 0, [account])).toEqual([account]);

		const selected = fakeExecute({
			parameters: { output: 'selectedFields', fields: 'name, type' },
		});
		expect(shapeOutput(selected.context, 0, [account])).toEqual([
			{ id: '5', name: 'Checking', type: 'asset' },
		]);
	});

	it('asks for field names when Selected Fields has none', () => {
		for (const fields of ['', ' , ', undefined]) {
			const { context } = fakeExecute({
				parameters: { output: 'selectedFields', ...(fields === undefined ? {} : { fields }) },
			});
			expect(() => shapeOutput(context, 0, [account])).toThrow(
				"'Fields' is required when 'Output' is set to Selected Fields",
			);
		}
	});

	it('rejects an unknown output mode', () => {
		const { context } = fakeExecute({ parameters: { output: 'everything' } });
		expect(() => shapeOutput(context, 0, [account])).toThrow("'Output' must be one of");
	});
});
