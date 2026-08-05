import { defineConfig } from 'vite'

/**
 * There is no WebAssembly here any more, and that is worth a note because the
 * cross-origin isolation headers this project used to carry have gone with it.
 *
 * The flight model was JSBSim compiled to WASM, which wanted SharedArrayBuffer,
 * which browsers only hand to a cross-origin-isolated document. That meant
 * COOP: same-origin and COEP: require-corp on every response — and COEP is
 * infectious: every cross-origin subresource has to opt in or it is blocked
 * outright. Now that the aeroplane is flown from arithmetic rather than from a
 * 5 MB binary, none of that is needed, and dropping it means a CDN font or a
 * texture from elsewhere will simply work instead of failing with a message
 * nobody can interpret.
 */
export default defineConfig({
  base: './',

  build: {
    target: 'es2022',
    sourcemap: true,
    chunkSizeWarningLimit: 2048,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three'
        },
      },
    },
  },

  server: {
    host: true,
    port: 5173,
  },
})
