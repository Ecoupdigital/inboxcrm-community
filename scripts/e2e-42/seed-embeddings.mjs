#!/usr/bin/env node
// Fase 42-00 wave A finalizer: gera embeddings pros 3 KB docs criados
import { readFileSync } from 'node:fs';
import { Client } from 'pg';

const env = Object.fromEntries(
  readFileSync(new URL('./.env', import.meta.url), 'utf8')
    .split('\n')
    .filter(l => l.includes('='))
    .map(l => l.split('='))
    .map(([k, ...v]) => [k.trim(), v.join('=').trim()])
);

async function login() {
  const r = await fetch(`${env.SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { 'apikey': env.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: env.JONATHAN_EMAIL, password: env.JONATHAN_PASSWORD })
  });
  const j = await r.json();
  if (!j.access_token) throw new Error('Login failed: ' + JSON.stringify(j));
  return j.access_token;
}

async function embed(jwt, text, orgId) {
  const r = await fetch(`${env.SUPABASE_URL}/functions/v1/ai-embeddings`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${jwt}`,
      'apikey': env.SUPABASE_ANON_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ org_id: orgId, text })
  });
  if (!r.ok) {
    const txt = await r.text();
    throw new Error(`Embed failed ${r.status}: ${txt}`);
  }
  return (await r.json()).embedding;
}

async function main() {
  const jwt = await login();
  console.log('✓ logged in');

  const pg = new Client({ connectionString: env.SUPABASE_DB_URL });
  await pg.connect();

  const docs = await pg.query(
    `SELECT id, title, content FROM knowledge_base_crmecoup WHERE org_id=$1 AND embedding IS NULL`,
    [env.ORG_ID]
  );
  console.log(`Found ${docs.rows.length} docs sem embedding`);

  for (const d of docs.rows) {
    process.stdout.write(`  ${d.title}... `);
    const emb = await embed(jwt, d.content, env.ORG_ID);
    const vec = `[${emb.join(',')}]`;
    await pg.query(`UPDATE knowledge_base_crmecoup SET embedding=$1::vector WHERE id=$2`, [vec, d.id]);
    console.log(`✓ (${emb.length}d)`);
  }

  const after = await pg.query(
    `SELECT count(*) FROM knowledge_base_crmecoup WHERE org_id=$1 AND embedding IS NOT NULL`,
    [env.ORG_ID]
  );
  console.log(`\nKB com embedding: ${after.rows[0].count}`);
  await pg.end();
}

main().catch(e => { console.error(e); process.exit(1); });
