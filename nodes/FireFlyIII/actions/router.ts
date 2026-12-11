import type {
	IBinaryKeyData,
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';

import { RecordWithFiles } from '../helpers/files';
import { readString } from '../helpers/params';
import * as account from './account';
import * as attachment from './attachment';
import * as availableBudget from './availableBudget';
import * as bill from './bill';
import * as budget from './budget';
import * as budgetLimit from './budgetLimit';
import * as category from './category';
import * as currency from './currency';
import * as exchangeRate from './exchangeRate';
import * as objectGroup from './objectGroup';
import * as piggyBank from './piggyBank';
import * as recurrence from './recurrence';
import * as report from './report';
import * as rule from './rule';
import * as ruleGroup from './ruleGroup';
import * as system from './system';
import * as tag from './tag';
import * as transaction from './transaction';
import * as transactionLink from './transactionLink';

/**
 * What an operation returns for one output item: a plain record, or a record
 * with files (see `helpers/files.ts`) when the item carries binary data.
 */
export type OperationRecord = IDataObject | RecordWithFiles;

/**
 * One operation of one resource. It reads its parameters for the given item,
 * talks to Firefly III and returns plain records. Turning records into n8n
 * items is the router's job.
 */
export type OperationHandler = (
	this: IExecuteFunctions,
	itemIndex: number,
) => Promise<OperationRecord[]>;

export type ResourceHandlers = Record<string, OperationHandler>;

export const resources: Record<string, ResourceHandlers> = {
	account: account.operations,
	attachment: attachment.operations,
	availableBudget: availableBudget.operations,
	bill: bill.operations,
	budget: budget.operations,
	budgetLimit: budgetLimit.operations,
	category: category.operations,
	currency: currency.operations,
	exchangeRate: exchangeRate.operations,
	objectGroup: objectGroup.operations,
	piggyBank: piggyBank.operations,
	recurrence: recurrence.operations,
	report: report.operations,
	rule: rule.operations,
	ruleGroup: ruleGroup.operations,
	system: system.operations,
	tag: tag.operations,
	transaction: transaction.operations,
	transactionLink: transactionLink.operations,
};

type NodeError = NodeApiError | NodeOperationError;

/**
 * A node placed by version 1 of this package is handed to this code as well,
 * because a single-version node answers for every saved version. Its
 * parameters mean something else, so it must stop instead of guessing.
 */
function unsupportedVersionError(context: IExecuteFunctions): NodeOperationError | undefined {
	if (context.getNode().typeVersion >= 2) return undefined;
	return new NodeOperationError(
		context.getNode(),
		'This node was created with n8n-nodes-fireflyiii 1.x and cannot run on version 2',
		{
			description:
				'Replace it with a new Firefly III node, or reinstall n8n-nodes-fireflyiii@1.1.1. See MIGRATION.md in the package repository for the new name of each action.',
		},
	);
}

function findHandler(
	context: IExecuteFunctions,
	resource: string,
	operation: string,
	itemIndex: number,
): OperationHandler {
	const handler = resources[resource]?.[operation];
	if (handler !== undefined) return handler;
	throw new NodeOperationError(
		context.getNode(),
		`The operation "${operation}" is not supported for the resource "${resource}"`,
		{ itemIndex },
	);
}

/** Makes sure whatever was thrown carries the node and the item it belongs to. */
function toNodeError(context: IExecuteFunctions, error: unknown, itemIndex: number): NodeError {
	if (error instanceof NodeApiError || error instanceof NodeOperationError) {
		error.context.itemIndex ??= itemIndex;
		return error;
	}
	const cause = error instanceof Error ? error : new Error(String(error));
	return new NodeOperationError(context.getNode(), cause, { itemIndex });
}

/**
 * The item a failure leaves behind when the node is set to continue. JSON with
 * `error` as its only key is what every supported n8n version sends to the
 * error output and merges with the input item. Other keys are not recognised
 * by older versions, and setting `error` on the item itself makes newer ones
 * replace the JSON.
 */
function toErrorItem(error: Error, itemIndex: number): INodeExecutionData {
	return { json: { error: error.message }, pairedItem: { item: itemIndex } };
}

/** The item for a record with files. n8n's helper stores each file and describes it. */
async function toFileItem(
	context: IExecuteFunctions,
	record: RecordWithFiles,
	itemIndex: number,
): Promise<INodeExecutionData> {
	const binary: IBinaryKeyData = {};
	for (const [property, file] of Object.entries(record.files)) {
		binary[property] = await context.helpers.prepareBinaryData(
			file.data,
			file.fileName,
			file.mimeType,
		);
	}
	return { json: record.json, binary, pairedItem: { item: itemIndex } };
}

/** The node's only item loop. Every operation of every resource runs through it. */
export async function router(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
	const items = this.getInputData();

	const unsupported = unsupportedVersionError(this);
	if (unsupported !== undefined) {
		if (!this.continueOnFail()) throw unsupported;
		// If the node threw while set to continue, n8n would hand the input items
		// on unchanged and the workflow would go on as if Firefly III had been
		// called. Every item becomes an error item instead.
		return [items.map((_item, itemIndex) => toErrorItem(unsupported, itemIndex))];
	}

	const returnData: INodeExecutionData[] = [];

	for (let itemIndex = 0; itemIndex < items.length; itemIndex++) {
		try {
			const resource = readString(this, 'resource', itemIndex, 'Resource');
			const operation = readString(this, 'operation', itemIndex, 'Operation');
			const handler = findHandler(this, resource, operation, itemIndex);

			const records = await handler.call(this, itemIndex);
			// All items of this input item before any is returned: if a file cannot
			// be stored, the input item fails as a whole.
			const outputs: INodeExecutionData[] = [];
			for (const record of records) {
				outputs.push(
					record instanceof RecordWithFiles
						? await toFileItem(this, record, itemIndex)
						: { json: record, pairedItem: { item: itemIndex } },
				);
			}
			for (const output of outputs) returnData.push(output);
		} catch (error) {
			const nodeError = toNodeError(this, error, itemIndex);
			if (this.continueOnFail()) {
				returnData.push(toErrorItem(nodeError, itemIndex));
				continue;
			}
			throw nodeError;
		}
	}

	return [returnData];
}
