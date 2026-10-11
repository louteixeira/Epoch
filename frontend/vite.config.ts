import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from "path"

// https://vite.dev/config/
export default defineConfig(({ command }) => ({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    // Same-origin /api and /media (uploaded and imported pictures) in the
    // browser; Vite forwards them to Django in dev.
    proxy: {
      "/api": "http://127.0.0.1:8000",
      "/media": "http://127.0.0.1:8000",
    },
  },
  // In the Docker build, Django's collectstatic serves this build's assets
  // under /static/ (via WhiteNoise), so asset URLs need that prefix. Left
  // as "/" for the dev server, which serves them itself.
  base: command === "build" ? "/static/" : "/",
}))
