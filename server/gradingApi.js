import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const FILES = {
  video_metadata: 'video_metadata.json',
  visual_evaluation: 'visual_evaluation.txt',
  final_prompt: 'final_prompt.txt',
  final_report: 'final_report.txt',
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = ''
    req.on('data', chunk => {
      body += chunk
      if (body.length > 5_000_000) reject(new Error('Payload too large.'))
    })
    req.on('end', () => resolve(body))
    req.on('error', reject)
  })
}

export function gradingApiPlugin() {
  return {
    name: 'insight-observer-grading-api',
    configureServer(server) {
      server.middlewares.use('/api/ai-grading', async (req, res) => {
        res.setHeader('Content-Type', 'application/json')
        if (req.method !== 'POST') {
          res.statusCode = 405
          res.end(JSON.stringify({ error: 'POST only.' }))
          return
        }
        try {
          const input = JSON.parse(await readBody(req))
          const missing = Object.keys(FILES).filter(key => typeof input[key] !== 'string' || !input[key].trim())
          if (missing.length) {
            res.statusCode = 400
            res.end(JSON.stringify({ error: `Nothing saved. Missing: ${missing.join(', ')}` }))
            return
          }
          const directory = path.resolve(server.config.root, 'ai_grading')
          await mkdir(directory, { recursive: true })
          await Promise.all(Object.entries(FILES).map(([key, filename]) =>
            writeFile(path.join(directory, filename), input[key], 'utf8')))
          res.end(JSON.stringify({ ok: true, files: Object.values(FILES) }))
        } catch (error) {
          res.statusCode = 500
          res.end(JSON.stringify({ error: error.message || 'Could not save grading files.' }))
        }
      })
    },
  }
}
