import vm from 'node:vm';

/**
 * Evaluates code in a separate JavaScript realm. A value made there fails
 * `instanceof` checks against this realm's classes, as some values produced by
 * n8n's expression sandbox do.
 *
 * @param {string} code
 * @returns {unknown}
 */
export function fromOtherRealm(code) {
	return vm.runInNewContext(code);
}
