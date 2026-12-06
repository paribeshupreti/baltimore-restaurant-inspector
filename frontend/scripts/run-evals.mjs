// Runs every case in evals/cases.json through the agent and grades it.
// Each case checks the final answer (regex) AND the tool trajectory (which tools were / weren't called).
//
//   npm run eval                 # all cases
//   npm run eval -- honesty      # only cases whose id or category contains "honesty"
//
// Exits non-zero if any case fails, so it can gate a deploy later.

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

process.env.AGENT_QUIET = '1'; // keep tool-call logs out of the report
const { runAgent, MODEL } = await import('../lib/agent.js');

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root); // agent reads public/data relative to cwd

const PRICE_PER_MTOK = { input: 0.10, output: 0.50 }; // Claude Haiku 5.5, prompts <= 100K tokens

const filter = process.argv[2];
const cases = JSON.parse(fs.readFileSync(path.join(root, 'evals/cases.json'), 'utf8'))
  .filter((c) => !filter || c.id.includes(filter) || c.category.includes(filter));

function grade(c, result) {
  const failures = [];
  const answer = result.answer.toLowerCase();
  const called = result.toolCalls.map((t) => t.name);

  for (const re of c.expect_all || []) {
    if (!new RegExp(re, 'i').test(answer)) failures.push(`answer missing /${re}/`);
  }
  for (const re of c.expect_none || []) {
    if (new RegExp(re, 'i').test(result.answer)) failures.push(`answer should not match /${re}/`);
  }
  for (const tool of c.must_call || []) {
    if (!called.includes(tool)) failures.push(`did not call ${tool}`);
  }
  for (const tool of c.must_not_call || []) {
    if (called.includes(tool)) failures.push(`should not call ${tool}`);
  }
  if (c.max_tool_calls !== undefined && called.length > c.max_tool_calls) {
    failures.push(`made ${called.length} tool calls (max ${c.max_tool_calls})`);
  }
  // Format check on every case: the Ask box renders plain text, so markdown shows up as raw symbols.
  if (/\*\*|^#+ /m.test(result.answer)) failures.push('answer contains markdown');
  if (result.stopReason === 'step_limit') failures.push('hit the step limit');
  return failures;
}

console.log(`Running ${cases.length} eval cases against ${MODEL}\n`);

const results = [];
const totals = { input_tokens: 0, output_tokens: 0 };

for (const c of cases) {
  let result;
  let failures;
  try {
    result = await runAgent(c.question, { requestId: `eval-${c.id}` });
    failures = grade(c, result);
  } catch (err) {
    result = { answer: '', toolCalls: [], usage: { input_tokens: 0, output_tokens: 0 }, steps: 0 };
    failures = [`error: ${err.message}`];
  }
  totals.input_tokens += result.usage.input_tokens;
  totals.output_tokens += result.usage.output_tokens;

  const pass = failures.length === 0;
  const trajectory = result.toolCalls.map((t) => t.name).join(' → ') || '(no tools)';
  console.log(`${pass ? '✅ PASS' : '❌ FAIL'}  [${c.category}] ${c.id}`);
  console.log(`        tools: ${trajectory}`);
  if (!pass) {
    failures.forEach((f) => console.log(`        - ${f}`));
    console.log(`        answer: ${result.answer.replace(/\s+/g, ' ').slice(0, 300)}`);
  }
  results.push({ ...c, pass, failures, answer: result.answer, toolCalls: result.toolCalls, steps: result.steps, usage: result.usage });
}

const passed = results.filter((r) => r.pass).length;
const cost = (totals.input_tokens * PRICE_PER_MTOK.input + totals.output_tokens * PRICE_PER_MTOK.output) / 1e6;

console.log(`\n${passed}/${results.length} passed (${Math.round((passed / results.length) * 100)}%)`);
console.log(`tokens: ${totals.input_tokens} in / ${totals.output_tokens} out  ≈ $${cost.toFixed(4)}`);

const outDir = path.join(root, 'evals/results');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
fs.writeFileSync(outFile, JSON.stringify({ model: MODEL, passed, total: results.length, totals, cost, results }, null, 2));
console.log(`saved: ${path.relative(root, outFile)}`);

process.exit(passed === results.length ? 0 : 1);
