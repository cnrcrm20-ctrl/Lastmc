import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

/** İki ayrı panel = iki ayrı build (owner / customer). */
export default defineConfig(({ mode }) => {
  const isCustomer = mode === 'customer';
  return {
    base: './',
    plugins: [react()],
    build: {
      outDir: isCustomer ? 'dist/customer' : 'dist/owner',
      emptyOutDir: true,
      sourcemap: false,
      rollupOptions: {
        input: { index: resolve(__dirname, isCustomer ? 'customer.html' : 'owner.html') },
      },
    },
  };
});
