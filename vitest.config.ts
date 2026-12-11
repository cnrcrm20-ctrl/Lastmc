import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

const pkg = (p: string) => resolve(__dirname, p);

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@lastmc\/shared\/node$/, replacement: pkg('packages/shared/src/node.ts') },
      { find: /^@lastmc\/shared$/, replacement: pkg('packages/shared/src/index.ts') },
      { find: /^@lastmc\/contracts$/, replacement: pkg('packages/contracts/src/index.ts') },
      { find: /^@lastmc\/config-client$/, replacement: pkg('packages/config-client/src/index.ts') },
      { find: /^@lastmc\/update-client$/, replacement: pkg('packages/update-client/src/index.ts') },
      { find: /^@lastmc\/mc-engine$/, replacement: pkg('packages/mc-engine/src/index.ts') },
    ],
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20000,
  } as never,
});
