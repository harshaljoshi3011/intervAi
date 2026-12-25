# SkillTwin AI

Live coding + voice interview practice with an AI interviewer and scorecard.

Stack: HTML, CSS, JavaScript, Vercel functions, Neon Postgres, Groq API.

## Deploy
1. Neon: create a project, run `schema.sql` in the SQL Editor, copy the connection string.
2. Groq: create an API key at console.groq.com.
3. Push this folder to GitHub and import it in Vercel (Framework preset: Other).
4. Add `GROQ_API_KEY`, `DATABASE_URL` and optionally `GROQ_MODEL`, then deploy.

## Run locally
`npm install`, copy `.env.example` to `.env`, then `npx vercel dev`.

## Limits
- JavaScript questions only. Add more in `public/questions.js`.
- No login; history is tied to the browser.
- Tests run in the browser and the API has no rate limit, so it is for practice.
- The verdict is an AI estimate, not a real hiring decision.

## Twin features
Why this line, Sabotage round, Ghost race, Skill DNA with question suggestion, paste and tab-switch detection.
