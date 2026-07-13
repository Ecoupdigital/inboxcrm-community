#!/usr/bin/env node
/**
 * Utilitário de inspeção — lê contacts e conversations do DB.
 * Uso: node tests/utils/inspect-contact.mjs
 */
import { createClient } from "@supabase/supabase-js";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const __dir = dirname(fileURLToPath(import.meta.url));
const envPath = join(__dir, "..", ".env.test");
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) {
      let v = m[2].trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      process.env[m[1]] = v;
    }
  }
}

const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

// 1. Contatos com "Jonathan" no nome
const { data: contacts } = await admin
  .from("contacts_crmecoup")
  .select("id, name, phone, whatsapp_id, instagram_id, org_id, created_at")
  .ilike("name", "%jonathan%")
  .limit(10);

console.log("\n🧑 Contatos com 'Jonathan' no nome:");
console.table(contacts?.map(c => ({
  id: c.id.slice(0, 8),
  name: c.name,
  phone: c.phone,
  whatsapp_id: c.whatsapp_id,
  created_at: c.created_at?.slice(0, 10),
})));

// 2. Contato com phone contendo o número pessoal
const { data: byPhone } = await admin
  .from("contacts_crmecoup")
  .select("id, name, phone, whatsapp_id")
  .or("phone.like.%997129135%,whatsapp_id.like.%997129135%,phone.like.%197129135%,whatsapp_id.like.%197129135%")
  .limit(10);

console.log("\n🔍 Contatos com número 997129135 ou 197129135:");
console.table(byPhone?.map(c => ({
  id: c.id.slice(0, 8),
  name: c.name,
  phone: c.phone,
  whatsapp_id: c.whatsapp_id,
})));

// 3. Conversations relacionadas
const { data: conversations } = await admin
  .from("conversations_crmecoup")
  .select("id, channel_id, contact_id, external_id, contacts_crmecoup(name, phone, whatsapp_id)")
  .or("external_id.like.%997129135%,external_id.like.%197129135%")
  .limit(10);

console.log("\n💬 Conversations com esses números:");
console.log(JSON.stringify(conversations, null, 2));

// 4. Channel config
const { data: channel } = await admin
  .from("channels_crmecoup")
  .select("id, name, type, provider, config_json, status, is_active")
  .eq("provider", "UazAPI")
  .eq("is_active", true)
  .limit(5);

console.log("\n📡 Channels UazAPI ativos:");
console.log(JSON.stringify(channel?.map(c => ({
  name: c.name,
  id: c.id,
  status: c.status,
  owner: c.config_json?.owner || c.config_json?.phone,
  instance_name: c.config_json?.instance_name,
})), null, 2));
