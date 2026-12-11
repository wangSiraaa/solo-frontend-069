import { defineConfig } from 'vite';

// Vanilla TypeScript deliberately: no framework runtime in the first-screen
// bundle. The style editor and approval station are dynamic imports, so Vite
// emits them as separate chunks that are only fetched on demand.
export default defineConfig({
  build: {
    target: 'es2020',
    cssCodeSplit: true,
    assetsInlineLimit: 0,
    reportCompressedSize: true,
    rollupOptions: {
      output: {
        chunkFileNames: (chunkInfo) => {
          // Stable, readable chunk names make the budget check meaningful.
          if (chunkInfo.name.includes('editor')) return 'chunks/editor-[hash].js';
          if (chunkInfo.name.includes('approval')) return 'chunks/approval-[hash].js';
          return 'assets/[name]-[hash].js';
        }
      }
    }
  },
  server: {
    host: '127.0.0.1',
    port: 5173
  }
});
