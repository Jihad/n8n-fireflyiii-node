import { createRequire } from 'node:module';

// Luxon is not a dependency of this package. Tests borrow the copy n8n-workflow
// ships, which is the one that produces the `DateTime` a node receives.
const require = createRequire(createRequire(import.meta.url).resolve('n8n-workflow'));

/** @type {typeof import('luxon').DateTime} */
export const DateTime = require('luxon').DateTime;
