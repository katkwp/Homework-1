import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { buildCaptureTargets, captionAt, formatTime, MAX_FRAMES } from './session'
import './styles.css'
import './observe.css'

const MODEL = import.meta.env.OPENAI_MODEL || import.meta.env.VITE_OPENAI_MODEL || 'gpt-5.6-luna'
const API_KEY = import.meta.env.VITE_OPENAI_API_KEY || import.meta.env.OPENAI_API_KEY
const DEMO_URL = 'https://www.youtube.com/watch?v=Mzw2ttJD2qQ'
const getVideoId = value => {
  try {
    const parsed = new URL(value)
    return parsed.hostname.includes('youtu.be')
      ? parsed.pathname.slice(1).split('/')[0]
      : parsed.searchParams.get('v') || ''
  } catch { return '' }
}

function App() {
  const [url, setUrl] = useState(DEMO_URL)
  const [meta, setMeta] = useState(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [activeStep, setActiveStep] = useState(1)
  const [frames, setFrames] = useState([])
  const [visual, setVisual] = useState('')
  const [visualError, setVisualError] = useState('')
  const [frameInsights, setFrameInsights] = useState([])
  const [chat, setChat] = useState([])
  const [input, setInput] = useState('')
  const [report, setReport] = useState('')
  const [finalPrompt, setFinalPrompt] = useState('')
  const [saveState, setSaveState] = useState('')
  const [busy, setBusy] = useState('')
  const [observing, setObserving] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [interviewComplete, setInterviewComplete] = useState(false)

  const webcamRef = useRef(null)
  const canvasRef = useRef(null)
  const playerRef = useRef(null)
  const chatLogRef = useRef(null)
  const nextTargetRef = useRef(0)
  const captureTargets = useMemo(() => buildCaptureTargets(meta?.duration_seconds), [meta])
  const videoId = getVideoId(url)

  const fetchMeta = async () => {
    setLoading(true)
    setLoadError('')
    try {
      const response = await fetch(`/api/youtube?url=${encodeURIComponent(url)}`)
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not load YouTube data.')
      setMeta(data)
      setFrames([])
      setVisual('')
      setVisualError('')
      setFrameInsights([])
      setChat([])
      setReport('')
      nextTargetRef.current = 0
    } catch (error) {
      setMeta(null)
      setLoadError(error.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchMeta() }, [])

  useEffect(() => {
    if (activeStep !== 2 || !videoId) return undefined
    let cancelled = false
    const createPlayer = () => {
      if (cancelled || !window.YT?.Player || !document.getElementById('youtube-player')) return
      playerRef.current?.destroy?.()
      playerRef.current = new window.YT.Player('youtube-player', {
        videoId,
        playerVars: { rel: 0, modestbranding: 1 },
        events: {
          onStateChange: event => setPlaying(event.data === window.YT.PlayerState.PLAYING),
        },
      })
    }
    if (window.YT?.Player) createPlayer()
    else {
      const previous = window.onYouTubeIframeAPIReady
      window.onYouTubeIframeAPIReady = () => { previous?.(); createPlayer() }
      if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
        const script = document.createElement('script')
        script.src = 'https://www.youtube.com/iframe_api'
        document.head.appendChild(script)
      }
    }
    return () => {
      cancelled = true
      setPlaying(false)
      playerRef.current?.destroy?.()
      playerRef.current = null
    }
  }, [activeStep, videoId])

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: false,
      })
      webcamRef.current.srcObject = stream
      await webcamRef.current.play()
      setObserving(true)
    } catch {
      setLoadError('Camera permission was denied. Allow camera access and try again.')
    }
  }

  const capture = timeOverride => {
    if (!webcamRef.current?.videoWidth) return
    const currentTime = Number.isFinite(timeOverride)
      ? timeOverride
      : Number(playerRef.current?.getCurrentTime?.() || 0)
    const canvas = canvasRef.current
    const scale = Math.min(1, 512 / webcamRef.current.videoWidth)
    canvas.width = Math.round(webcamRef.current.videoWidth * scale)
    canvas.height = Math.round(webcamRef.current.videoHeight * scale)
    canvas.getContext('2d').drawImage(webcamRef.current, 0, 0, canvas.width, canvas.height)
    const frame = {
      image: canvas.toDataURL('image/jpeg', 0.65),
      time: Number(currentTime.toFixed(2)),
      caption: captionAt(meta?.transcript_segments, currentTime),
    }
    setFrames(previous => previous.length >= MAX_FRAMES ? previous : [...previous, frame])
  }

  useEffect(() => {
    if (!observing || !playing || frames.length >= MAX_FRAMES || !captureTargets.length) return undefined
    const timer = setInterval(() => {
      const currentTime = Number(playerRef.current?.getCurrentTime?.() || 0)
      while (
        nextTargetRef.current < captureTargets.length &&
        captureTargets[nextTargetRef.current] < currentTime - 1
      ) nextTargetRef.current += 1
      const target = captureTargets[nextTargetRef.current]
      if (Number.isFinite(target) && currentTime >= target) {
        capture(currentTime)
        nextTargetRef.current += 1
      }
    }, 250)
    return () => clearInterval(timer)
  }, [observing, playing, frames.length, captureTargets])

  useEffect(() => () => {
    webcamRef.current?.srcObject?.getTracks?.().forEach(track => track.stop())
  }, [])

  useEffect(() => {
    if (activeStep === 4) chatLogRef.current?.scrollTo({
      top: chatLogRef.current.scrollHeight,
      behavior: 'smooth',
    })
  }, [chat, busy, activeStep])

  const askOpenAI = async (messages, options = {}) => {
    if (!API_KEY) throw new Error('Add VITE_OPENAI_API_KEY to .env and restart the server.')
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}` },
      body: JSON.stringify({
        model: MODEL,
        messages: typeof messages === 'string' ? [{ role: 'user', content: messages }] : messages,
        ...options,
      }),
    })
    if (!response.ok) {
      const error = await response.json().catch(() => ({}))
      throw new Error(error.error?.message || 'OpenAI request failed.')
    }
    const data = await response.json()
    return data.choices?.[0]?.message?.content || ''
  }

  const askOpenAIWithImages = async messages => {
    if (!API_KEY) throw new Error('Add VITE_OPENAI_API_KEY to .env and restart the server.')
    const input = messages.map(message => ({
      role: message.role,
      content: Array.isArray(message.content)
        ? message.content.map(part => {
            if (part.type === 'text') return { type: 'input_text', text: part.text }
            if (part.type === 'image_url') {
              return {
                type: 'input_image',
                image_url: part.image_url.url,
                detail: part.image_url.detail || 'auto',
              }
            }
            throw new Error(`Unsupported multimodal input: ${part.type}`)
          })
        : message.content,
    }))
    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}` },
      body: JSON.stringify({ model: MODEL, input, store: false }),
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(data.error?.message || 'OpenAI image request failed.')
    const text = data.output
      ?.flatMap(item => item.content || [])
      .filter(item => item.type === 'output_text')
      .map(item => item.text || '')
      .join('')
      .trim()
    if (!text) throw new Error('OpenAI returned an empty image analysis.')
    return text
  }

  const evaluate = async () => {
    if (!frames.length) {
      setVisual('No webcam frames were captured. Return to Watching and play the video with the camera enabled.')
      return
    }
    setBusy('visual')
    setVisualError('')
    setVisual('Analyzing timestamped reaction frames…')
    setFrameInsights([])
    const allInsights = []
    const summaries = []
    let fatalError = false
    for (let start = 0; start < frames.length; start += 4) {
      const batch = frames.slice(start, start + 4)
      const content = [{
        type: 'text',
        text: `You are a careful audience-research analyst. Analyze the labeled webcam frames from "${meta.title}". Return JSON only: {"overall_summary":"brief evidence-based batch summary","frames":[{"frame":1,"timestamp_seconds":1,"observation":"visible facts only","interpretation":"cautious sentiment or engagement hypothesis","video_context":"caption or scene context supplied"}]}. Include exactly one item for every supplied frame. Never infer identity or claim emotion as fact.`,
      }]
      batch.forEach((frame, offset) => {
        const number = start + offset + 1
        content.push({
          type: 'text',
          text: `FRAME ${number} | [${formatTime(frame.time)}] | ${frame.caption ? `Caption: "${frame.caption}"` : 'No caption at this moment.'}`,
        })
        content.push({ type: 'image_url', image_url: { url: frame.image, detail: 'low' } })
      })
      try {
        const raw = await askOpenAIWithImages([{ role: 'user', content }])
        const jsonText = raw.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim()
        const parsed = JSON.parse(jsonText)
        summaries.push(parsed.overall_summary || '')
        batch.forEach((frame, offset) => {
          const number = start + offset + 1
          const item = parsed.frames?.find(entry => Number(entry.frame) === number)
          allInsights.push(item || {
            frame: number, timestamp_seconds: frame.time,
            observation: 'No observation returned.', interpretation: 'Evidence unavailable.',
            video_context: frame.caption || 'No caption.',
          })
        })
      } catch (error) {
        const permissionFailure =
          /insufficient permissions|missing scopes|model\.request/i.test(error.message)
        if (permissionFailure) {
          fatalError = true
          setFrameInsights([])
          setVisual('')
          setVisualError(
            'The API key is valid but cannot make model requests. In the OpenAI API Keys page, edit or replace this key with permission “All”, or use a Restricted key that allows model requests. Then update .env, restart the server, and choose Retry analysis.',
          )
          break
        }
        batch.forEach((frame, offset) => allInsights.push({
          frame: start + offset + 1,
          timestamp_seconds: frame.time,
          observation: `Analysis failed: ${error.message}`,
          interpretation: 'No interpretation available.',
          video_context: frame.caption || 'No caption.',
        }))
      }
      setFrameInsights([...allInsights])
    }
    if (!fatalError) {
      setVisual(summaries.filter(Boolean).join(' ') || 'Frame analysis completed.')
    }
    setBusy('')
  }

  useEffect(() => {
    if (activeStep === 3 && frames.length && !frameInsights.length && busy !== 'visual') evaluate()
  }, [activeStep])

  const evidenceGoals = chatText => {
    const lower = chatText.toLowerCase()
    return {
      first_impression: /first|initial|แรก/.test(lower),
      positive: /like|enjoy|positive|ชอบ|ประทับใจ/.test(lower),
      negative: /dislike|confus|bor|negative|ไม่ชอบ|สับสน/.test(lower),
      moment: /\[\d\d:\d\d\]|\d+\s*second|วินาที/.test(lower),
      takeaway: /overall|takeaway|remember|โดยรวม|จดจำ/.test(lower),
      correction: /face|expression|reaction|สีหน้า|ปฏิกิริยา/.test(lower),
    }
  }

  const interviewSystem = history => {
    const asked = history.filter(item => item.role === 'assistant').map(item => item.content)
    return `You are a warm qualitative audience researcher. Ask exactly ONE question, under 55 words.
This interview ends after at most 10 interviewer questions.

Rules:
- Use the video metadata, timestamped transcript, and visual evidence below.
- Reference a real timestamp or caption when relevant.
- Treat facial interpretation as a hypothesis and invite correction.
- Never repeat or paraphrase any question in QUESTIONS ALREADY ASKED.
- Select the most important uncovered evidence goal: first impression, strongest positive moment, negative/confusing moment, timestamped reaction, overall takeaway, or disagreement between face and self-report.
- Follow up on the participant's latest answer. Do not invent evidence.

VIDEO METADATA:
${JSON.stringify(meta, null, 2)}

VISUAL SUMMARY:
${visual}

FRAME EVIDENCE:
${JSON.stringify(frameInsights, null, 2)}

EVIDENCE STATUS:
${JSON.stringify(evidenceGoals(history.map(item => item.content).join(' ')))}

QUESTIONS ALREADY ASKED:
${asked.map((question, index) => `${index + 1}. ${question}`).join('\n') || '(none)'}`
  }

  const startInterview = async () => {
    setInterviewComplete(false)
    setBusy('chat')
    try {
      const opening = await askOpenAI([
        { role: 'system', content: interviewSystem([]) },
        { role: 'user', content: 'Begin the interview with the strongest evidence-based opening question.' },
      ])
      setChat([{ role: 'assistant', content: opening }])
    } catch {
      const strongest = frameInsights[0]
      setChat([{
        role: 'assistant',
        content: strongest
          ? `At [${formatTime(strongest.timestamp_seconds)}], I observed ${strongest.observation.toLowerCase()} What was going through your mind then?`
          : 'What was your first impression of the video, and what caused that reaction?',
      }])
    } finally { setBusy('') }
  }

  const send = async () => {
    const answer = input.trim()
    if (!answer || busy === 'chat') return
    const nextChat = [...chat, { role: 'user', content: answer }]
    setChat(nextChat)
    setInput('')
    const questionCount = nextChat.filter(item => item.role === 'assistant' && item.content.includes('?')).length
    if (questionCount >= 10) {
      setChat([...nextChat, { role: 'assistant', content: 'Thank you. We now have enough evidence for the final report.' }])
      setInterviewComplete(true)
      return
    }
    setBusy('chat')
    try {
      const reply = await askOpenAI([{ role: 'system', content: interviewSystem(nextChat) }, ...nextChat])
      setChat(current => [...current, { role: 'assistant', content: reply }])
    } catch (error) {
      setChat(current => [...current, {
        role: 'assistant',
        content: `I could not reach the AI service (${error.message}). What specific moment best explains your overall reaction?`,
      }])
    } finally { setBusy('') }
  }

  const saveGrading = async (generatedReport, prompt) => {
    const response = await fetch('/api/ai-grading', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        video_metadata: JSON.stringify(meta, null, 2),
        visual_evaluation: `${visual}\n\n${JSON.stringify(frameInsights, null, 2)}`,
        final_prompt: prompt,
        final_report: generatedReport,
      }),
    })
    const data = await response.json()
    if (!response.ok) throw new Error(data.error || 'Could not save grading files.')
    return data
  }

  const endChat = async () => {
    setBusy('report')
    setSaveState('')
    const transcript = chat.map(item => `${item.role === 'assistant' ? 'INTERVIEWER' : 'PARTICIPANT'}: ${item.content}`).join('\n\n')
    const prompt = `Create a professional, concise final sentiment report using only the evidence supplied below.
Every substantive insight must cite at least one real source: a [mm:ss] timestamp, a visible observation, a caption/video fact, or a participant statement. Distinguish observation from interpretation. Never invent quotes or reactions.

Use exactly this structure:

# FINAL SENTIMENT REPORT
**Video:** title | duration seconds
**Overall sentiment:** Positive / Mostly positive / Mixed / Mostly negative / Negative — one-sentence evidence-based rationale
**Engagement:** High / Medium / Low
**Confidence:** High / Medium / Low — limitation

## Executive summary
Three concise sentences integrating video, visual, and interview evidence.

## Evidence highlights
| Timestamp | Video context | Visible observation | Participant explanation |
Include only moments supported by supplied evidence.

## What resonated
2-3 evidence-cited bullets.

## Concerns or disengagement
1-3 evidence-cited bullets, or state that none was clearly expressed.

## Alignment of face and words
Explain agreement or disagreement between visual hypotheses and self-report.

## Final takeaway
One concise paragraph.

## Evidence limitations
Mention frame count, image quality, one participant, and interview limitations.

VIDEO METADATA:
${JSON.stringify(meta, null, 2)}

VISUAL SUMMARY:
${visual}

FRAME-BY-FRAME EVIDENCE:
${JSON.stringify(frameInsights, null, 2)}

COMPLETE INTERVIEW:
${transcript || '(No participant answers.)'}`
    setFinalPrompt(prompt)
    try {
      const generated = await askOpenAI(prompt)
      setReport(generated)
      await saveGrading(generated, prompt)
      setSaveState('✓ Four current-session files saved to ai_grading/')
    } catch (error) {
      setReport(`Report generation failed: ${error.message}`)
      setSaveState('Grading files were not saved because the report was incomplete.')
    } finally {
      setBusy('')
      setActiveStep(5)
    }
  }

  const steps = ['SETUP', 'WATCHING', 'VISUAL', 'INTERVIEW', 'REPORT']
  return <div className="app">
    <header>
      <div className="eyebrow">INSIGHT OBSERVER <span>● LIVE SESSION</span></div>
      <div className="hero-copy"><div><h1>See the story<br/><em>behind the reaction.</em></h1><p>Watch a video. Let the observer capture the small moments.<br/>Then talk through what moved you.</p></div><div className="frame-badge">♡<strong>20</strong><small>MAX<br/>FRAMES</small></div></div>
      <nav>{steps.map((label, index) => <button key={label} className={activeStep === index + 1 ? 'active-tab' : ''} onClick={() => setActiveStep(index + 1)}>{String(index + 1).padStart(2, '0')}&nbsp; {label}</button>)}</nav>
    </header>
    <main>
      {activeStep === 1 && <section className="step active"><div className="stepno">01</div><div className="content">
        <div className="section-head"><div><h2>Video source</h2><p>Load a YouTube video to begin the observation.</p></div><span className="status">{meta ? '● READY' : '○ WAITING'}</span></div>
        <div className="urlrow"><input value={url} onChange={event => setUrl(event.target.value)} placeholder="Paste a YouTube URL"/><button onClick={fetchMeta}>{loading ? 'Loading…' : 'Load video'}</button></div>
        {loadError && <div className="insight"><span>!</span><div><b>Could not continue</b><p>{loadError}</p></div></div>}
        {meta && <div className="video-card"><div className="play">▶</div><div><strong>{meta.title}</strong><small>{meta.channel} · {meta.description}</small><span>{formatTime(meta.duration_seconds)} · {meta.transcript_segments.length} timestamped captions loaded</span></div></div>}
        <div className="step-actions"><button disabled={!meta} onClick={() => setActiveStep(2)}>Next: Watching <span>→</span></button></div>
      </div></section>}

      {activeStep === 2 && <section className="step"><div className="stepno">02</div><div className="content">
        <div className="section-head"><div><h2>Watch & observe</h2><p>Enable your camera first. Frames capture only while the YouTube video is playing.</p></div></div>
        <div className="observe"><div><div className="video-frame"><div id="youtube-player"/><div className="camera-label">VIDEO PLAYBACK · {playing ? 'PLAYING' : 'PAUSED'}</div></div></div><div>
          <div className="camera-primer"><span className="counter">{String(frames.length).padStart(2, '0')} / 20 frames</span><button className={observing ? 'camera-on' : 'camera-start'} onClick={startCamera} disabled={observing}>{observing ? '● Camera active' : 'Enable camera first'}</button></div>
          <div className="camera"><video ref={webcamRef} muted playsInline/><div className="camera-label">WEBCAM PREVIEW</div></div>
          <div className="actions"><button className="secondary capture-only" onClick={() => capture()} disabled={!observing}>Capture now</button></div>
        </div></div>
        <canvas ref={canvasRef} hidden/>
        <div className="step-actions"><button className="back" onClick={() => setActiveStep(1)}>← Back</button><button disabled={!frames.length} onClick={() => setActiveStep(3)}>Next: Visual <span>→</span></button></div>
      </div></section>}

      {activeStep === 3 && <section className="step"><div className="stepno">03</div><div className="content">
        <div className="section-head"><div><h2>Visual evaluation</h2><p>Every observation is linked to the real player timestamp and caption.</p></div><span className="counter">{busy === 'visual' ? `ANALYZING ${frameInsights.length} / ${frames.length}` : `${frames.length} FRAMES`}</span></div>
        {visual && <div className="insight"><span>✦</span><div><b>{busy === 'visual' ? 'Automatic analysis in progress' : 'Overall visual summary'}</b><p>{visual}</p></div></div>}
        {visualError && <div className="insight"><span>!</span><div><b>API permission required</b><p>{visualError}</p><button className="secondary" onClick={evaluate} disabled={busy === 'visual'}>Retry analysis</button></div></div>}
        <div className="frame-gallery">{frames.map((frame, index) => {
          const item = frameInsights.find(entry => Number(entry.frame) === index + 1)
          return <article className="frame-result" key={`${frame.time}-${index}`}><div className="frame-image"><img src={frame.image} alt={`Captured reaction frame ${index + 1}`}/><span>FRAME {String(index + 1).padStart(2, '0')} · {formatTime(frame.time)}</span></div><div className="frame-copy"><small>VIDEO CONTEXT</small><p>{frame.caption || 'No caption at this moment.'}</p><small>OBSERVATION</small><p>{item?.observation || (visualError ? 'Analysis is waiting for API model-request permission.' : 'Automatic analysis in progress…')}</p><small>CAUTIOUS INTERPRETATION</small><p>{item?.interpretation || (visualError ? 'No interpretation generated.' : 'Generating interpretation…')}</p></div></article>
        })}</div>
        <div className="step-actions"><button className="back" onClick={() => setActiveStep(2)}>← Back</button><button disabled={busy === 'visual' || !frameInsights.length} onClick={() => setActiveStep(4)}>Next: Interview <span>→</span></button></div>
      </div></section>}

      {activeStep === 4 && <section className="step"><div className="stepno">04</div><div className="content">
        <div className="section-head"><div><h2>Interview the viewer</h2><p>Questions use video metadata and visual evidence without repeating earlier questions.</p></div><span className="counter">{chat.length ? `${Math.min(10, chat.filter(item => item.role === 'assistant' && item.content.includes('?')).length)} / 10 QUESTIONS` : '○ NOT STARTED'}</span></div>
        <div className="interview-context"><div><small>VIDEO CONTEXT</small><strong>{meta?.title}</strong><span>{meta?.duration_seconds} seconds · {meta?.transcript_segments?.length || 0} captions</span></div><div><small>VISUAL CONTEXT</small><strong>{frameInsights.length} frames analyzed</strong><span>{visual || 'Complete Step 03 to add visual evidence.'}</span></div></div>
        {!chat.length ? <button className="primary wide" disabled={busy === 'chat'} onClick={startInterview}>{busy === 'chat' ? 'Preparing evidence-based question…' : 'Start interview →'}</button> : <div className="chat">
          <div className="chatlog" ref={chatLogRef}>{chat.map((message, index) => <div key={index} className={message.role}><span>{message.role === 'assistant' ? 'AI' : 'YOU'}</span>{message.content}</div>)}{busy === 'chat' && <div className="assistant"><span>AI</span>Reviewing evidence…</div>}</div>
          <div className="chatrow"><input value={input} disabled={busy === 'chat' || interviewComplete} onChange={event => setInput(event.target.value)} onKeyDown={event => event.key === 'Enter' && send()} placeholder={interviewComplete ? 'Interview complete — create your report' : 'Share your reaction…'}/><button disabled={busy === 'chat' || interviewComplete} onClick={send}>Send</button></div>
          <button className="end" onClick={endChat} disabled={busy === 'report'}>{busy === 'report' ? 'Writing evidence-based report…' : 'End chat & create report'} <span>✦</span></button>
        </div>}
        <div className="step-actions"><button className="back" onClick={() => setActiveStep(3)}>← Back</button></div>
      </div></section>}

      {activeStep === 5 && <section className="report"><div className="report-top"><div><span className="kicker">{report ? 'SESSION COMPLETE' : 'REPORT PENDING'}</span><h2>Final sentiment report</h2><small>{saveState}</small></div>{report && <button className="secondary" onClick={() => navigator.clipboard?.writeText(report)}>Copy report</button>}</div><pre>{report || 'Complete the interview and choose “End chat & create report”.'}</pre><div className="step-actions"><button className="back" onClick={() => setActiveStep(4)}>← Back to interview</button></div></section>}
      <footer><span>MODEL <b>{MODEL}</b></span><span>Player-clock sampling · {finalPrompt ? 'Current-session grading prompt prepared' : 'Frames stay in your browser'}</span></footer>
    </main>
  </div>
}

const root = globalThis.__insightObserverRoot || createRoot(document.getElementById('root'))
globalThis.__insightObserverRoot = root
root.render(<App />)
