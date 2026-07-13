#!/usr/bin/env node
// Fase 75-02 — Prova das edge functions: process-document (OFF=nao-regressao + ON=chunks),
// kb-import-url, reindex dry-run. Org EcoUp (de03a6c8, tem OpenAI key). Custo API minimo.
import { createClient } from '@supabase/supabase-js';

const URL = 'https://YOUR_PROJECT_REF.supabase.co';
const ANON = process.env.ANON_KEY;
const SR = process.env.SR_KEY;
const ORG = process.env.E2E_ORG_ID || '';
const EMAIL = process.env.E2E_EMAIL || 'e2e@example.com';
const PASS = process.env.E2E_PASSWORD;
if (!PASS) { console.error('Set E2E_PASSWORD'); process.exit(1); }
const TAG = '[E2E-75-02]';
const BUCKET = 'knowledge-base-files';

const sr = createClient(URL, SR, { auth: { persistSession: false } });
let pass = true;
const check = (n, ok, e = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${e ? ' :: ' + e : ''}`); if (!ok) pass = false; };

async function setFlag(on) {
  const { data } = await sr.from('organizations_crmecoup').select('feature_flags').eq('id', ORG).single();
  const ff = { ...(data?.feature_flags || {}), kb_chunking: on };
  await sr.from('organizations_crmecoup').update({ feature_flags: ff }).eq('id', ORG);
  return data?.feature_flags || {};
}

const createdIds = [];
let origFlags;
const storagePath = `e2e/e2e-7502-${Date.now()}.txt`;

try {
  // login como owner da org
  const userClient = createClient(URL, ANON, { auth: { persistSession: false } });
  const { data: auth, error: authErr } = await userClient.auth.signInWithPassword({ email: EMAIL, password: PASS });
  if (authErr) throw new Error('login: ' + authErr.message);
  const jwt = auth.session.access_token;
  const invoke = (fn, body) => fetch(`${URL}/functions/v1/${fn}`, {
    method: 'POST', headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).then((r) => r.json());

  // upload de um txt (~3500 chars para forcar chunking)
  const content = (`${TAG} Documento de teste sobre automacoes do InboxCRM. `.repeat(80)).slice(0, 3500);
  const up = await sr.storage.from(BUCKET).upload(storagePath, new Blob([content], { type: 'text/plain' }), { upsert: true });
  if (up.error) throw new Error('upload: ' + up.error.message);
  const realPath = up.data.path;
  const { data: signed, error: signErr } = await sr.storage.from(BUCKET).createSignedUrl(realPath, 600);
  if (signErr || !signed) throw new Error('signedUrl: ' + (signErr?.message || 'null'));
  const fileUrl = signed.signedUrl;

  origFlags = await setFlag(false);

  // 1) process-document FLAG OFF (nao-regressao de producao): 1 row
  const r1 = await invoke('process-document', { fileUrl, fileName: `${TAG}.txt`, orgId: ORG, sourceType: 'file' });
  check('process-document FLAG OFF: success', r1.success === true, JSON.stringify(r1).slice(0, 160));
  if (r1.data?.id) createdIds.push(r1.data.document_group_id || r1.data.id);
  const grp1 = r1.data?.document_group_id;
  const { count: c1 } = await sr.from('knowledge_base_crmecoup').select('id', { count: 'exact', head: true }).eq('document_group_id', grp1);
  check('FLAG OFF gerou 1 row (1 chunk implicito)', c1 === 1, `count=${c1}`);

  // 2) process-document FLAG ON: N chunks (texto 3500 -> ~3 chunks)
  await setFlag(true);
  const r2 = await invoke('process-document', { fileUrl, fileName: `${TAG}-chunk.txt`, orgId: ORG, sourceType: 'file' });
  check('process-document FLAG ON: success', r2.success === true, JSON.stringify(r2).slice(0, 160));
  const grp2 = r2.data?.document_group_id;
  if (grp2) createdIds.push(grp2);
  const { count: c2 } = await sr.from('knowledge_base_crmecoup').select('id', { count: 'exact', head: true }).eq('document_group_id', grp2);
  check('FLAG ON gerou N chunks (>1)', (c2 ?? 0) > 1, `chunks=${c2}`);
  await setFlag(false);

  // 3) kb-import-url (URL publica simples)
  const r3 = await invoke('kb-import-url', { url: 'https://example.com', title: `${TAG}-url`, orgId: ORG });
  check('kb-import-url: success', r3.success === true, JSON.stringify(r3).slice(0, 160));
  if (r3.data?.document_group_id) createdIds.push(r3.data.document_group_id);

  // 4) reindex dry-run (custo zero)
  const r4 = await invoke('reindex-knowledge-base', { orgId: ORG, dry_run: true });
  check('reindex dry-run: success + shape', r4.success === true && typeof r4.pending === 'number', JSON.stringify(r4).slice(0, 160));
} catch (e) {
  check('sem excecao', false, e.message);
} finally {
  if (origFlags !== undefined) {
    await sr.from('organizations_crmecoup').update({ feature_flags: origFlags }).eq('id', ORG);
  }
  // cleanup: docs [E2E] criados + arquivo storage
  for (const grp of createdIds) {
    await sr.from('knowledge_base_crmecoup').delete().eq('document_group_id', grp).eq('org_id', ORG);
  }
  await sr.from('knowledge_base_crmecoup').delete().eq('org_id', ORG).like('title', `%${TAG}%`);
  await sr.storage.from(BUCKET).remove([storagePath]);
  console.log('cleanup ok (flag restaurada)');
  console.log(pass ? '\n=== RESULT: PASS ===' : '\n=== RESULT: FAIL ===');
  process.exit(pass ? 0 : 1);
}
