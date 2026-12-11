import type { LiveServer } from './servers.mjs';

declare module 'vitest' {
	export interface ProvidedContext {
		/** The Firefly III servers the global setup started. */
		fireflyServers: LiveServer[];
	}
}
