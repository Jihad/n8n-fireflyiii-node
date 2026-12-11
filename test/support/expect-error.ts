import { NodeApiError, NodeOperationError } from 'n8n-workflow';

type NodeError = NodeApiError | NodeOperationError;

function asNodeError(outcome: { error: unknown } | undefined): NodeError {
	if (outcome === undefined) throw new Error('Expected the call to fail');
	const { error } = outcome;
	if (error instanceof NodeApiError || error instanceof NodeOperationError) return error;
	throw new Error(`Expected a node error, got ${String(error)}`, { cause: error });
}

/** The node error a rejected promise carries. Anything else fails the test. */
export async function failure(promise: Promise<unknown>): Promise<NodeError> {
	return asNodeError(
		await promise.then(
			() => undefined,
			(error: unknown) => ({ error }),
		),
	);
}

/** The node error a function throws. Anything else fails the test. */
export function thrown(run: () => unknown): NodeError {
	let outcome: { error: unknown } | undefined;
	try {
		run();
	} catch (error) {
		outcome = { error };
	}
	return asNodeError(outcome);
}
