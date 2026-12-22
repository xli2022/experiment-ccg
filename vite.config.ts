import { defineConfig } from 'vite'
import { createMatchmaker } from './server/matchmaking.ts'

export default defineConfig({
  plugins: [{
    name: 'squad-matching',
    configureServer(server) { server.middlewares.use(createMatchmaker()) },
    configurePreviewServer(server) { server.middlewares.use(createMatchmaker()) },
  }],
})
