#!/usr/bin/env node
// Fase 42 — E2E AI Test Battery runner
import { SCENARIOS } from './scenarios.mjs';
import { env, pgClient, sleep, login, uazapiSend, attendantSend, collectEvidence, validateScenario } from './lib.mjs';
import { writeFileSync } from 'node:fs';

const CONVERSATION_ID = '1ecd2812-fa44-4675-a71d-181fe8ff307a';

async function main() {
  console.log('=== Fase 42 E2E AI Test Battery ===');
  console.log(`conversation: ${CONVERSATION_ID}`);
  console.log(`receiver: ${env.RECEIVER_PHONE}`);
  console.log(`sender (uazapi): ${env.SENDER_PHONE}\n`);

  const pg = await pgClient();
  const jwt = await login();
  console.log('✓ logged in\n');

  // pre-flight: confirma estado inicial
  const pre = await pg.query(
    `SELECT is_ai_enabled, assignee_id, handover_reason FROM conversations_crmecoup WHERE id=$1`,
    [CONVERSATION_ID]
  );
  console.log('estado inicial:', pre.rows[0]);
  if (!pre.rows[0].is_ai_enabled || pre.rows[0].assignee_id) {
    console.log('⚠ resetando estado...');
    await pg.query(
      `UPDATE conversations_crmecoup SET is_ai_enabled=true, assignee_id=NULL, handover_reason=NULL, handed_over_at=NULL WHERE id=$1`,
      [CONVERSATION_ID]
    );
  }

  const runStart = new Date();
  const results = [];

  for (const s of SCENARIOS) {
    const t0 = new Date();
    console.log(`\n--- ${s.id}: ${s.title} ---`);
    console.log(`  >> ${s.message?.slice(0, 80) ?? '(no msg)'}`);

    // ensure AI is enabled before scenarios that expect a reply
    if (s.expect?.ai_reply === true && s.action === 'uazapi_send') {
      const st = await pg.query(`SELECT is_ai_enabled FROM conversations_crmecoup WHERE id=$1`, [CONVERSATION_ID]);
      if (!st.rows[0].is_ai_enabled) {
        console.log('  (resetting AI state)');
        await pg.query(
          `UPDATE conversations_crmecoup SET is_ai_enabled=true, assignee_id=NULL, handover_reason=NULL, handed_over_at=NULL WHERE id=$1`,
          [CONVERSATION_ID]
        );
        await sleep(1000);
      }
    }

    try {
      if (s.action === 'uazapi_send') {
        await uazapiSend(s.message);
      } else if (s.action === 'attendant_send_via_edge') {
        await attendantSend(jwt, CONVERSATION_ID, s.message);
      } else if (s.action === 'admin_sql') {
        await pg.query(s.sql, [CONVERSATION_ID]);
      } else if (s.action === 'noop') {
        // só esperar
      }
    } catch (e) {
      console.log(`  ✗ action threw: ${e.message}`);
      results.push({ ...s, pass: false, reasons: [`action error: ${e.message}`], evidence: null });
      continue;
    }

    await sleep(s.latency_ms ?? 15000);

    const ev = await collectEvidence(pg, CONVERSATION_ID, t0);
    const res = validateScenario(s, ev);
    results.push({ ...s, ...res, evidence: ev });

    console.log(`  ${res.pass ? '✅ PASS' : '❌ FAIL'}`);
    console.log(`  msgs in=${res.summary.msgs_in} out=${res.summary.msgs_out} ai=${res.summary.ai_msgs} tools=[${res.summary.tools.join(',')}]`);
    if (!res.pass) console.log(`  reasons: ${res.reasons.join(' | ')}`);
  }

  // final reset to clean state
  const passed = results.filter(r => r.pass).length;
  console.log('\n=== final reset ===');
  await pg.query(
    `UPDATE conversations_crmecoup SET is_ai_enabled=true, assignee_id=NULL, handover_reason=NULL, handed_over_at=NULL WHERE id=$1`,
    [CONVERSATION_ID]
  );

  // write report JSON for next step
  const reportData = {
    run_started_at: runStart.toISOString(),
    run_finished_at: new Date().toISOString(),
    conversation_id: CONVERSATION_ID,
    sender: env.SENDER_PHONE,
    receiver: env.RECEIVER_PHONE,
    total: results.length,
    passed,
    results: results.map(r => ({
      id: r.id,
      title: r.title,
      message: r.message,
      pass: r.pass,
      reasons: r.reasons,
      summary: r.summary,
      evidence: r.evidence ? {
        msgs: r.evidence.msgs.map(m => ({ id: m.id, dir: m.direction, body: m.body?.slice(0, 200), created_at: m.created_at })),
        tools: r.evidence.toolCalls.map(t => ({ fn: t.function_name, status: t.status, args: t.arguments, error: t.error_message, duration_ms: t.duration_ms })),
        execs: r.evidence.execs.map(e => ({ id: e.id, status: e.status, error: e.error_message })),
        convo: r.evidence.convoState,
      } : null,
    }))
  };

  writeFileSync(new URL('./report-data.json', import.meta.url), JSON.stringify(reportData, null, 2));

  console.log(`\n=== RESULT: ${passed}/${results.length} PASS ===`);
  await pg.end();
  process.exit(passed === results.length ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(2); });
