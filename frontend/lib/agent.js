// SafeEats "Ask" agent: Claude + two read-only tools over our inspection JSON.
// Used by the API route (pages/api/ask.js) and the eval script (scripts/run-evals.mjs).

import Anthropic from '@anthropic-ai/sdk';
import fs from 'fs';
import path from 'path';
import { getRestaurantSlug } from '../utils/slugify.js';

export const MODEL = 'claude-haiku-5-5';
const MAX_STEPS = 5; // max model calls per question
const SITE_URL = 'https://safeeats.io';

const NEIGHBORHOODS = {
  '21201': 'Downtown', '21202': 'Inner Harbor', '21205': 'East Baltimore',
  '21206': 'Northeast', '21209': 'Mt. Washington', '21210': 'Hampden',
  '21211': 'Remington', '21212': 'Govans', '21213': 'Clifton Park',
  '21214': 'Hamilton', '21215': 'Park Heights', '21216': 'Mondawmin',
  '21217': 'Druid Heights', '21218': 'Charles Village', '21223': 'Pigtown',
  '21224': 'Canton', '21225': 'Brooklyn', '21226': 'Curtis Bay',
  '21227': 'Halethorpe', '21229': 'Westgate', '21230': 'Federal Hill',
  '21231': 'Fells Point', '21234': 'Parkville', '21236': 'Dundalk',
};

let cachedRestaurants = null;
function loadRestaurants() {
  if (!cachedRestaurants) {
    const filePath = path.join(process.cwd(), 'public/data/baltimore_restaurants.json');
    // The JSON is scraped and then hand/AI-trimmed, so don't assume optional fields exist.
    cachedRestaurants = JSON.parse(fs.readFileSync(filePath, 'utf8'))
      .filter((r) => r && r.name)
      .map((r, i) => ({ ...r, id: r.id ?? i + 1, violations: Array.isArray(r.violations) ? r.violations : [] }));
  }
  return cachedRestaurants;
}

// "AMICCI'S, INC." -> "amiccisinc", so "amiccis" or "Amicci's" both match
const normalize = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');

// ---------- Tools ----------

const TOOLS = [
  {
    name: 'find_restaurants',
    description:
      'Search the SafeEats database of Baltimore restaurants by name, neighborhood, or zip code. ' +
      'Returns matching restaurants with id, star rating (1-5), and violation count. ' +
      'Call with an empty query to list every restaurant (useful for "best"/"worst"/"which" questions).',
    input_schema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Restaurant name, neighborhood (e.g. "Canton"), or zip code. Empty string lists all.',
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: 'get_inspection_report',
    description:
      'Get the latest health inspection report for one restaurant by id (from find_restaurants): ' +
      'inspection date, star rating, and each violation with its severity and a plain-English summary.',
    input_schema: {
      type: 'object',
      properties: {
        restaurant_id: { type: 'integer', description: 'The id returned by find_restaurants.' },
      },
      required: ['restaurant_id'],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: 'suggest_restaurant_request',
    description:
      'Call this when the user asks about a specific restaurant by name and find_restaurants found no match. ' +
      'It shows the user a button to ask SafeEats to add that restaurant (the user confirms before anything is sent). ' +
      'Do not call it for neighborhoods, zip codes, cuisines, or general questions.',
    input_schema: {
      type: 'object',
      properties: {
        restaurant_name: { type: 'string', description: 'The restaurant name as the user wrote it, e.g. "Faidley\'s Seafood".' },
      },
      required: ['restaurant_name'],
      additionalProperties: false,
    },
    strict: true,
  },
];

function findRestaurants({ query }) {
  const q = normalize(query);
  const words = String(query || '').toLowerCase().split(/\s+/).map(normalize).filter(Boolean);
  const matches = loadRestaurants().filter((r) => {
    if (!q) return true;
    const neighborhood = normalize(NEIGHBORHOODS[r.zipcode]);
    const haystack = normalize(r.name) + ' ' + neighborhood + ' ' + r.zipcode;
    // whole query as one string, or every word present (handles "the helmand", "pizza federal hill")
    return haystack.includes(q) || (words.length > 1 && words.every((w) => haystack.includes(w)));
  });
  return {
    count: matches.length,
    restaurants: matches
      .sort((a, b) => b.star_rating - a.star_rating)
      .map((r) => ({
        id: r.id,
        name: r.name,
        neighborhood: NEIGHBORHOODS[r.zipcode] || 'Baltimore',
        zipcode: r.zipcode,
        star_rating: r.star_rating,
        violation_count: r.violations.length,
        last_inspection: r.last_inspection,
      })),
  };
}

function getInspectionReport({ restaurant_id }) {
  const r = loadRestaurants().find((x) => x.id === restaurant_id);
  if (!r) return { error: `No restaurant with id ${restaurant_id}. Use find_restaurants first.` };
  return {
    id: r.id,
    name: r.name,
    address: `${r.address ? `${r.address}, ` : ''}Baltimore, MD${r.zipcode ? ` ${r.zipcode}` : ''}`,
    neighborhood: NEIGHBORHOODS[r.zipcode] || 'Baltimore',
    star_rating: r.star_rating,
    last_inspection: r.last_inspection,
    page_url: `${SITE_URL}/restaurants/${getRestaurantSlug(r.name)}`,
    violations: r.violations.map((v) => ({
      code: v.code,
      severity: v.severity || 'UNCLASSIFIED',
      corrected_on_site: v.corrected_on_site,
      summary: v.summary_bullets?.length ? v.summary_bullets : [String(v.description ?? 'No details recorded').slice(0, 300)],
    })),
  };
}

// Sends nothing: the agent loop picks up the name and the UI shows a "Request to add" button.
function suggestRestaurantRequest({ restaurant_name }) {
  return { button_shown: true, restaurant_name };
}

export const TOOL_HANDLERS = {
  find_restaurants: findRestaurants,
  get_inspection_report: getInspectionReport,
  suggest_restaurant_request: suggestRestaurantRequest,
};

// ---------- Prompt ----------

const SYSTEM_PROMPT = `You are the SafeEats assistant. SafeEats (safeeats.io) turns Baltimore City Health Department inspection reports into 1-5 star safety ratings.

Answer questions about restaurant health inspections using only the data your tools return. Look restaurants up before answering about them; never rely on outside knowledge of a restaurant.

How the star ratings work (computed by SafeEats, not an official city grade):
- 5 stars: no violations, or a single minor one.
- Any SEVERE violation (food held at unsafe temperature, pest evidence, or a complaint investigation, code 43) makes it 1 star.
- Otherwise: 1-2 moderate/minor violations = 4 stars; 3 violations, or 1-2 that include a MAJOR one = 3 stars; 4-5 = 2 stars; 6+ = 1 star.
- Some 1-star ratings come only from a complaint investigation (code 43) where the inspector found no violations. When that is the case, say so plainly so the reader is not misled.

Rules:
- If the user asks about a specific restaurant that find_restaurants can't find, call suggest_restaurant_request with its name, then say "That restaurant isn't in the SafeEats database yet. You can request it below." Don't guess or invent anything about it.
- Only answer questions about Baltimore restaurant inspections and food safety. Politely decline anything else.
- Be brief: 2-5 sentences. Write plain text only: no markdown (no **bold**, headings, or tables). For lists, put each item on its own line starting with "- ". Mention the inspection date when describing a report. Don't include URLs; the site shows a link to the full report under your answer.
- Ratings come from the most recent inspection only; conditions may have changed since.`;

// ---------- Agent loop ----------

let client = null;
const getClient = () => (client ??= new Anthropic()); // reads ANTHROPIC_API_KEY

/**
 * Run the agent on one question.
 * Returns { answer, toolCalls, links, requestSuggestion, steps, usage, stopReason }.
 */
export async function runAgent(question, { requestId = Math.random().toString(36).slice(2, 10) } = {}) {
  const messages = [{ role: 'user', content: question }];
  const toolCalls = [];
  const links = new Map();
  let requestSuggestion = null; // restaurant name the UI should offer to request
  const usage = { input_tokens: 0, output_tokens: 0 };
  const started = Date.now();

  for (let step = 1; step <= MAX_STEPS; step++) {
    const response = await getClient().messages.create({
      model: MODEL,
      max_tokens: 4000,
      output_config: { effort: 'low' },
      system: SYSTEM_PROMPT,
      tools: TOOLS,
      messages,
    });
    usage.input_tokens += response.usage.input_tokens;
    usage.output_tokens += response.usage.output_tokens;

    if (response.stop_reason !== 'tool_use') {
      const answer =
        response.stop_reason === 'refusal'
          ? "Sorry, I can't help with that. Try asking about a Baltimore restaurant's inspection."
          : response.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
      log({ event: 'agent_done', requestId, question, steps: step, stopReason: response.stop_reason, ms: Date.now() - started, ...usage });
      return { answer, toolCalls, links: [...links.values()], requestSuggestion, steps: step, usage, stopReason: response.stop_reason };
    }

    // Run every tool the model asked for, then send all results back in one message.
    messages.push({ role: 'assistant', content: response.content });
    const results = [];
    for (const block of response.content.filter((b) => b.type === 'tool_use')) {
      const t0 = Date.now();
      let output;
      let isError = false;
      try {
        const handler = TOOL_HANDLERS[block.name];
        if (!handler) throw new Error(`Unknown tool ${block.name}`);
        output = handler(block.input);
        isError = Boolean(output?.error);
      } catch (err) {
        output = { error: err.message };
        isError = true;
      }
      if (block.name === 'get_inspection_report' && output?.page_url) {
        links.set(output.id, { name: output.name, url: output.page_url.replace(SITE_URL, '') });
      }
      if (block.name === 'suggest_restaurant_request' && !isError) {
        requestSuggestion = String(block.input.restaurant_name || '').trim().slice(0, 100) || null;
      }
      toolCalls.push({ name: block.name, input: block.input, isError });
      log({ event: 'tool_call', requestId, step, tool: block.name, input: block.input, isError, ms: Date.now() - t0 });
      results.push({ type: 'tool_result', tool_use_id: block.id, content: JSON.stringify(output), is_error: isError });
    }
    messages.push({ role: 'user', content: results });
  }

  log({ event: 'agent_step_limit', requestId, question, steps: MAX_STEPS, ms: Date.now() - started, ...usage });
  return {
    answer: "Sorry, I couldn't finish answering that one. Try asking a more specific question.",
    toolCalls, links: [...links.values()], requestSuggestion, steps: MAX_STEPS, usage, stopReason: 'step_limit',
  };
}

function log(obj) {
  if (process.env.AGENT_QUIET) return;
  console.log(JSON.stringify(obj));
}
