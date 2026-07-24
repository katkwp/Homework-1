# Insight Observer

React + Vite multimodal audience-insight app.

## Run locally

1. Run `npm install`.
2. Copy `.env.example` to `.env`.
3. Set `VITE_OPENAI_API_KEY` in `.env`.
4. Run `npm run dev` and open `http://localhost:5173`.

Restart the Vite server after changing `.env`. Never commit `.env`, API keys,
or captured webcam images.

## Session workflow

- `/api/youtube` retrieves the live YouTube title, duration, description, and
  timestamped transcript.
- The YouTube IFrame player clock drives up to 20 evenly spaced webcam captures.
  Pausing the video pauses automatic capture.
- Every captured frame records its real playback timestamp and the caption that
  was active at that moment.
- Visual evaluation, the evidence-tracking interview, and the final report use
  the same timestamped evidence.
- A successful final synthesis writes the exact run to
  `ai_grading/video_metadata.json`, `visual_evaluation.txt`,
  `final_prompt.txt`, and `final_report.txt`.

The configured assignment model defaults to `gpt-5.6-luna`.
