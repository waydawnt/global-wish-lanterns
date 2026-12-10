import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The 3D engine is a separate chunk that the app only asks for once it is
// running. Tell the browser about it in the HTML so both download together.
const preloadScene = {
  name: 'preload-scene',
  transformIndexHtml: {
    order: 'post',
    handler(_, { bundle }) {
      const scene = Object.values(bundle || {}).find(c => c.type === 'chunk' && c.name === 'LakeScene')
      if (!scene) return []
      return [{ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: `/${scene.fileName}` }, injectTo: 'head' }]
    },
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), preloadScene],
  base: '/',
})
