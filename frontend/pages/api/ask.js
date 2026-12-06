import { runAgent } from '../../lib/agent.js';

const MAX_QUESTION_LENGTH = 300;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
  if (!question) {
    return res.status(400).json({ error: 'Please enter a question.' });
  }
  if (question.length > MAX_QUESTION_LENGTH) {
    return res.status(400).json({ error: `Please keep questions under ${MAX_QUESTION_LENGTH} characters.` });
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error('ANTHROPIC_API_KEY is not set');
    return res.status(500).json({ error: 'The assistant is not available right now.' });
  }

  try {
    const { answer, links, requestSuggestion } = await runAgent(question);
    return res.status(200).json({ answer, links, requestSuggestion });
  } catch (error) {
    console.error(JSON.stringify({ event: 'agent_error', question, message: error.message, status: error.status }));
    return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
}
