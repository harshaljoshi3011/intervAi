# IntervAI

Live coding + voice interview practice with an AI interviewer, authentication, and scorecard.

Stack: HTML, CSS, JavaScript, Vercel functions, Neon Postgres, Gemini / Groq API.

## Deploy
1. Neon: create a project, run `schema.sql` in the SQL Editor, copy the connection string.
2. API key: create a Gemini or Groq API key.
3. Push this repository to GitHub and import it in Vercel (Framework preset: Other; works from repo root or with Root Directory set to `skilltwin`).
4. Add `GROQ_API_KEY` (or `GEMINI_API_KEY`), `DATABASE_URL`, `AUTH_SECRET`, and optionally `GROQ_MODEL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, then deploy.

## Run locally
`npm install`, copy `.env.example` to `.env` (and add your API key), then `npm run dev` (or `npx vercel dev`).

## Limits
- JavaScript questions only. Add more in `public/questions.js`.
- Tests run in the browser and the API has no rate limit, so it is for practice.
- The verdict is an AI estimate, not a real hiring decision.

## Features
Email/password + Google OAuth sign-in, Why this line, Sabotage round, Ghost race, Skill DNA with question suggestion, paste and tab-switch detection.
