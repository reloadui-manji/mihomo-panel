import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// base: './' keeps every asset path relative, so the build works when served
// from mihomo's external-ui folder (e.g. http://127.0.0.1:9090/ui/) or GitHub Pages.
export default defineConfig({
  base: './',
  plugins: [vue()],
})
