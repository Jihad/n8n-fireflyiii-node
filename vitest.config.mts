import { createRequire } from 'node:module';
import { defineConfig } from 'vitest/config';

const require = createRequire(import.meta.url);

export default defineConfig({
	test: {
		include: ['test/**/*.test.ts'],
		// The live tests need Docker and have a configuration of their own.
		exclude: ['test/live/**'],
		environment: 'node',
		testTimeout: 20_000,
		// n8n loads community nodes as CommonJS. Resolving n8n-workflow to the same
		// build keeps one copy of its classes in every test, as in a real instance.
		alias: {
			'n8n-workflow': require.resolve('n8n-workflow'),
		},
	},
});
