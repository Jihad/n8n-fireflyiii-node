import type { IDataObject } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';

import { journalIdsOf, journalOf } from '../../nodes/FireFlyIII/actions/transaction/journals';
import { failure } from '../support/expect-error';
import { fakeExecute } from '../support/fake-context';
import type { FakeReply } from '../support/fake-context';

const TRACE = '123e4567-e89b-12d3-a456-426614174000';

/** A transaction as Firefly III returns it, with one split per journal ID. */
const transaction = (...journals: Array<string | number | null | undefined>): FakeReply => ({
	body: {
		data: {
			type: 'transactions',
			id: '5',
			attributes: {
				transactions: journals.map(
					(id): IDataObject => ({ transaction_journal_id: id, description: 'Split' }),
				),
			},
		},
	},
});

describe('journalIdsOf', () => {
	it('reads the transaction and returns the journal of each split, in their order', async () => {
		const { context, requests } = fakeExecute({ reply: () => transaction('12', 11, '13') });
		expect(await journalIdsOf(context, '5', 0, TRACE)).toEqual(['12', '11', '13']);
		expect(requests).toHaveLength(1);
		expect(requests[0].options).toMatchObject({
			method: 'GET',
			url: 'https://firefly.test/api/v1/transactions/5',
		});
		expect(requests[0].options.headers?.['X-Trace-Id']).toBe(TRACE);
	});

	it.each([
		['no splits', transaction()],
		['splits without a journal ID', transaction(undefined, null)],
		['no record', { body: {} }],
	])('refuses a transaction that comes back with %s', async (_what, reply) => {
		const { context } = fakeExecute({ reply: () => reply });
		const error = await failure(journalIdsOf(context, '5', 0, undefined));
		expect(error.message).toBe('Firefly III returned the transaction 5 without its splits');
	});
});

describe('journalOf', () => {
	it('takes the split that was created first when none was asked for', async () => {
		// Firefly III returns the splits in another order than they were created in.
		const { context } = fakeExecute({ reply: () => transaction('13', '9', '12') });
		expect(await journalOf(context, '5', undefined, 0, undefined, 'Split ID')).toBe('9');
	});

	it('keeps the split a record is on, when the transaction has it and none was asked for', async () => {
		const { context } = fakeExecute({ reply: () => transaction('13', '9', '12') });
		expect(await journalOf(context, '5', undefined, 0, undefined, 'Split ID', '12')).toBe('12');
		// A split of another transaction is not kept, and one that is asked for wins.
		expect(await journalOf(context, '5', undefined, 0, undefined, 'Split ID', '40')).toBe('9');
		expect(await journalOf(context, '5', '13', 0, undefined, 'Split ID', '12')).toBe('13');
	});

	it('takes the split that was asked for', async () => {
		const { context } = fakeExecute({ reply: () => transaction('12', '13') });
		expect(await journalOf(context, '5', '13', 0, undefined, 'Split')).toBe('13');
	});

	it('refuses a journal the transaction does not have, and names the ones it has', async () => {
		const { context } = fakeExecute({ reply: () => transaction('12', '13') });
		const error = await failure(journalOf(context, '5', '5', 0, undefined, 'Inward Split ID'));
		expect(error.message).toBe("'Inward Split ID' 5 is not a split of the transaction 5");
		expect(error.description).toBe(
			"The transaction has the splits 12, 13. A split ID is the 'transaction_journal_id' of a split, not the ID of the transaction.",
		);

		const single = fakeExecute({ reply: () => transaction('12') });
		const other = await failure(journalOf(single.context, '5', '9', 0, undefined, 'Split'));
		expect(other.description).toContain('The transaction has the split 12.');
	});
});
