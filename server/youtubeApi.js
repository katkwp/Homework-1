import { fetchTranscript } from 'youtube-transcript-plus'

const PAGE_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
  Cookie: 'SOCS=CAI;',
}

function videoIdFrom(input) {
  const raw = String(input || '').trim()
  if (/^[\w-]{11}$/.test(raw)) return raw
  try {
    const url = new URL(raw)
    if (url.hostname.replace(/^www\./, '') === 'youtu.be') return url.pathname.slice(1).split('/')[0]
    return url.searchParams.get('v') || url.pathname.split('/').filter(Boolean).at(-1)
  } catch {
    return null
  }
}

function jsonAfter(source, marker) {
  const markerAt = source.indexOf(marker)
  const start = source.indexOf('{', markerAt)
  if (markerAt < 0 || start < 0) return null
  let depth = 0
  let inString = false
  let escaped = false
  for (let index = start; index < source.length; index += 1) {
    const char = source[index]
    if (inString) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
    } else if (char === '"') inString = true
    else if (char === '{') depth += 1
    else if (char === '}' && --depth === 0) {
      try { return JSON.parse(source.slice(start, index + 1)) } catch { return null }
    }
  }
  return null
}

const clean = value => String(value || '')
  .replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'")
  .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/\s*\n\s*/g, ' ').trim()

const stamp = total => {
  const seconds = Math.max(0, Math.floor(total))
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

async function payload(videoId) {
  const page = await fetch(`https://www.youtube.com/watch?v=${videoId}`, { headers: PAGE_HEADERS })
  if (!page.ok) throw new Error(`YouTube returned HTTP ${page.status}`)
  const player = jsonAfter(await page.text(), 'ytInitialPlayerResponse')
  const details = player?.videoDetails
  if (!details?.title) throw new Error('YouTube metadata was not available.')

  let segments = []
  let transcript_error = null
  try {
    const raw = await fetchTranscript(videoId, { lang: 'en' }).catch(() => fetchTranscript(videoId))
    segments = raw.map(item => ({
      start: Number(item.offset) || 0,
      duration: Number(item.duration) || 0,
      text: clean(item.text),
    })).filter(item => item.text)
  } catch (error) {
    transcript_error = error.message
  }

  return {
    video_id: videoId,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    title: details.title,
    channel: details.author || '',
    duration_seconds: Number(details.lengthSeconds) || 0,
    description: details.shortDescription || '',
    transcript: segments.length
      ? segments.map(item => `[${stamp(item.start)}] ${item.text}`).join('\n')
      : '(No transcript or captions are available for this video.)',
    transcript_segments: segments,
    transcript_error,
    fetched_at: new Date().toISOString(),
  }
}

export function youtubeApiPlugin() {
  return {
    name: 'insight-observer-youtube-api',
    configureServer(server) {
      server.middlewares.use('/api/youtube', async (req, res) => {
        res.setHeader('Content-Type', 'application/json')
        const query = new URL(req.url || '', 'http://localhost').searchParams
        const videoId = videoIdFrom(query.get('url') || query.get('id'))
        if (!videoId || !/^[\w-]{11}$/.test(videoId)) {
          res.statusCode = 400
          res.end(JSON.stringify({ error: 'Enter a valid YouTube URL.' }))
          return
        }
        try {
          res.end(JSON.stringify(await payload(videoId)))
        } catch (error) {
          res.statusCode = 502
          res.end(JSON.stringify({ error: error.message || 'YouTube lookup failed.' }))
        }
      })
    },
  }
}
