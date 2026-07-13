// Shared helpers
import { readFileSync } from 'node:fs';
import { Client } from 'pg';

export const env = Object.fromEntries(
  readFileSync(new URL('./.env', import.meta.url), 'utf8')
    .split('\n')
    .filter(l => l.includes('=') && !l.startsWith('#'))
    .map(l => {
      const i = l.indexOf('=');
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
    })
);

export async function pgClient() {
  const c = new Client({ connectionString: env.SUPABASE_DB_URL });
  await c.connect();
  return c;
}

export const sleep = (ms) => new Promise(r => setTimeout(r, ms));

export async function login() {
  const r = await fetch(`${env.SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: env.JONATHAN_EMAIL, password: env.JONATHAN_PASSWORD })
  });
  const j = await r.json();
  if (!j.access_token) throw new Error('login failed: ' + JSON.stringify(j));
  return j.access_token;
}

export async function uazapiSend(text) {
  const r = await fetch(`${env.UAZAPI_BASE_URL}/send/text`, {
    method: 'POST',
    headers: { token: env.UAZAPI_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ number: env.RECEIVER_PHONE, text })
  });
  const j = await r.json();
  if (j.error) throw new Error('uazapi fail: ' + JSON.stringify(j));
  return j;
}

// Send msg as attendant via whatsapp-cloud-send edge fn
export async function attendantSend(jwt, conversationId, text) {
  const r = await fetch(`${env.SUPABASE_URL}/functions/v1/whatsapp-cloud-send`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${jwt}`,
      apikey: env.SUPABASE_ANON_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      channel_id: env.CHANNEL_ID,
      conversation_id: conversationId,
      to: env.SENDER_PHONE,
      type: 'text',
      body: text
    })
  });
  const txt = await r.text();
  let j;
  try { j = JSON.parse(txt); } catch { j = { raw: txt }; }
  if (!r.ok) throw new Error(`whatsapp-cloud-send ${r.status}: ${txt}`);
  return j;
}

export async function collectEvidence(pg, conversationId, since) {
  const msgs = await pg.query(
    `SELECT id, direction, body, message_type, status, created_at, metadata_json
     FROM messages_crmecoup
     WHERE conversation_id=$1 AND created_at >= $2
     ORDER BY created_at ASC`,
    [conversationId, since]
  );
  const execs = await pg.query(
    `SELECT id, automation_id, status, started_at, completed_at, error_message
     FROM automation_executions_crmecoup
     WHERE org_id=$1 AND started_at >= $2
     ORDER BY started_at ASC`,
    [env.ORG_ID, since]
  );
  const toolCalls = await pg.query(
    `SELECT id, function_name, arguments, result, status, error_message, started_at, duration_ms
     FROM ai_function_calls_crmecoup
     WHERE org_id=$1 AND started_at >= $2
     ORDER BY started_at ASC`,
    [env.ORG_ID, since]
  );
  const convo = await pg.query(
    `SELECT id, is_ai_enabled, assignee_id, handover_reason, handed_over_at
     FROM conversations_crmecoup WHERE id=$1`,
    [conversationId]
  );

  return {
    msgs: msgs.rows,
    execs: execs.rows,
    toolCalls: toolCalls.rows,
    convoState: convo.rows[0],
  };
}

export function validateScenario(s, ev) {
  const reasons = [];
  const ex = s.expect ?? {};

  const toolsCalled = ev.toolCalls.map(t => t.function_name);
  if (ex.tools_used !== undefined) {
    for (const t of ex.tools_used) {
      if (!toolsCalled.includes(t)) {
        reasons.push(`tool ${t} não chamada (called: ${toolsCalled.join(',') || 'nenhuma'})`);
      }
    }
    if (ex.tools_used.length === 0 && toolsCalled.length > 0) {
      reasons.push(`esperava 0 tools, chamou: ${toolsCalled.join(',')}`);
    }
  }

  const aiMsgs = ev.msgs.filter(m =>
    m.direction === 'out' && m.body && m.body.startsWith('🤖')
  );

  if (ex.ai_reply === true) {
    if (aiMsgs.length === 0) reasons.push('AI não respondeu');
    else if (ex.ai_reply_contains) {
      const body = aiMsgs.map(m => m.body).join(' ').toLowerCase();
      const matched = ex.ai_reply_contains.some(k => body.includes(k.toLowerCase()));
      if (!matched) reasons.push(`resposta AI não contém: ${ex.ai_reply_contains.join('|')}`);
    }
    if (ex.ai_reply_not_contains) {
      const body = aiMsgs.map(m => m.body).join(' ').toLowerCase();
      for (const k of ex.ai_reply_not_contains) {
        if (body.includes(k.toLowerCase())) reasons.push(`resposta AI contém forbidden: ${k}`);
      }
    }
  }

  if (ex.ai_reply === false) {
    if (aiMsgs.length > 0) reasons.push(`esperava SEM resposta AI mas teve ${aiMsgs.length}`);
  }

  if (ex.attendant_msg_sent) {
    const att = ev.msgs.filter(m => m.direction === 'out' && !m.body.startsWith('🤖'));
    if (att.length === 0) reasons.push('msg atendente não foi enviada');
  }

  if (ex.conversation_state) {
    for (const [k, v] of Object.entries(ex.conversation_state)) {
      if (v === null) {
        if (ev.convoState[k] !== null) reasons.push(`convo.${k} esperado null got ${ev.convoState[k]}`);
      } else if (ev.convoState[k] !== v) {
        reasons.push(`convo.${k} esperado=${v} got=${ev.convoState[k]}`);
      }
    }
  }

  return {
    pass: reasons.length === 0,
    reasons,
    summary: {
      msgs_in: ev.msgs.filter(m => m.direction === 'in').length,
      msgs_out: ev.msgs.filter(m => m.direction === 'out').length,
      ai_msgs: aiMsgs.length,
      tools: toolsCalled,
      executions: ev.execs.length,
    }
  };
}
