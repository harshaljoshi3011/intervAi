import { neon } from '@neondatabase/serverless';

export default async function handler(req, res) {
  const { userId } = req.query;
  if (!userId || !process.env.DATABASE_URL) return res.json([]);

  try {
    const sql = neon(process.env.DATABASE_URL);
    const rows = await sql`select question, score, verdict, report, created_at from sessions
      where user_id = ${userId} order by created_at desc limit 10`;
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not load history' });
  }
}
