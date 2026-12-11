import { createRequire } from 'node:module';
import { defineConfig } from 'vitest/config';

const require = createRequire(import.meta.url);

// The live tests: the built node against real Firefly III servers in Docker.
// Run with `pnpm test:live`. They are not part of `pnpm test`.
export default defineConfig({
	test: {
		include: ['test/live/**/*.test.ts'],
		environment: 'node',
		globalSetup: ['test/live/servers.mjs'],
		// One file after the other: they share the servers.
		fileParallelism: false,
		testTimeout: 60_000,
		hookTimeout: 120_000,
		alias: {
			'n8n-workflow': require.resolve('n8n-workflow'),
		},
	},
});
