import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { youtubeApiPlugin } from './server/youtubeApi.js'
import { gradingApiPlugin } from './server/gradingApi.js'
export default defineConfig({
  plugins: [react(), youtubeApiPlugin(), gradingApiPlugin()],
  envPrefix: ['VITE_', 'OPENAI_'],
})
