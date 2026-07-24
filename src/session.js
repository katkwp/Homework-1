export const MAX_FRAMES = 20

export function buildCaptureTargets(durationSeconds) {
  const duration = Number(durationSeconds) || 0
  if (duration <= 0) return []
  const count = Math.max(1, Math.min(MAX_FRAMES, Math.round(duration)))
  const step = duration / count
  return Array.from({ length: count }, (_, index) => Number((step * (index + 0.5)).toFixed(2)))
}

export function captionAt(segments, seconds) {
  if (!segments?.length) return null
  let current = null
  for (const segment of segments) {
    if (segment.start <= seconds) current = segment
    else break
  }
  if (!current) return null
  return seconds <= current.start + current.duration + 2 ? current.text : null
}

export function formatTime(value) {
  const seconds = Math.max(0, Math.floor(Number(value) || 0))
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}
