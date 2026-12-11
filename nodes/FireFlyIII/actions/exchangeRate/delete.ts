import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';

import { traceIdOption } from '../../helpers/descriptions';
import { asTraceId, readCollection, readOption } from '../../helpers/params';
import { apiRequestNoContent } from '../../transport';
import { currencyPicker, rateIdProperty, ratePath, readFrom, readTo } from './fields';

const show = { resource: ['exchangeRate'], operation: ['delete'] };

const DELETE_BY = ['id', 'pair'] as const;

export const description: INodeProperties[] = [
	{
		displayName: 'Delete',
		name: 'exchangeRateDeleteBy',
		type: 'options',
		noDataExpression: true,
		default: 'id',
		displayOptions: { show },
		options: [
			{
				name: 'One Rate',
				value: 'id',
				description: 'The rate with the ID you give',
			},
			{
				name: 'All Rates From One Currency to Another',
				value: 'pair',
				description:
					"Every rate from the 'From Currency' to the 'To Currency', of every day. The rates from the 'To Currency' to the 'From Currency' are kept.",
			},
		],
	},
	rateIdProperty({ ...show, exchangeRateDeleteBy: ['id'] }),
	currencyPicker(
		{ ...show, exchangeRateDeleteBy: ['pair'] },
		'from',
		'The currency the rates to delete convert from',
	),
	currencyPicker(
		{ ...show, exchangeRateDeleteBy: ['pair'] },
		'to',
		'The currency the rates to delete convert to. The rates in the other direction are kept.',
	),
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: { show },
		options: [traceIdOption],
	},
];

/*
 * There is no mode for the rate of one day. `DELETE /exchange-rates/{from}/{to}/{date}`
 * deletes nothing on an SQLite server, with 204 on 6.4.0 and HTTP 500 on
 * 6.7.17, and `?date=` on the pair is ignored: it deletes every day.
 */
export async function execute(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject[]> {
	const deleteBy = readOption(this, 'exchangeRateDeleteBy', itemIndex, 'Delete', DELETE_BY, 'id');
	const path =
		deleteBy === 'pair'
			? ['exchange-rates', readFrom(this, itemIndex), readTo(this, itemIndex)]
			: ratePath(this, itemIndex);
	const options = readCollection(this, 'options', itemIndex);
	await apiRequestNoContent(this, {
		method: 'DELETE',
		path,
		itemIndex,
		traceId: asTraceId(this, options.traceId, itemIndex),
	});
	return [{ deleted: true }];
}
