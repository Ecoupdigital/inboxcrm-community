#!/usr/bin/env node
/**
 * Backfill owner_phone nos canais UazAPI ativos.
 * Consulta /instance/status de cada canal e salva owner_phone + profile_name.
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

const { data: channels, error } = await admin
  .from("channels_crmecoup")
  .select("id, config_json")
  .eq("provider", "UazAPI")
  .eq("is_active", true);

if (error) { console.error("❌", error); process.exit(1); }

for (const ch of channels) {
  const cfg = ch.config_json || {};
  const { token, base_url } = cfg;
  if (!token || !base_url) {
    console.log(`⏭️  canal ${ch.id} sem token/base_url`);
    continue;
  }
  try {
    const res = await fetch(`${base_url}/instance/status`, { method: "GET", headers: { token } });
    const json = await res.json();
    const owner = json?.instance?.owner?.toString().replace(/\D/g, "");
    const profile = json?.instance?.profileName;
    const status = json?.status?.connected ? "connected" : "disconnected";

    if (!owner) { console.log(`⚠️  canal ${ch.id} (${cfg.instance_name}) — sem owner no status`); continue; }

    await admin.from("channels_crmecoup").update({
      config_json: { ...cfg, owner_phone: owner, profile_name: profile, connection_status: status },
    }).eq("id", ch.id);

    console.log(`✓ ${cfg.instance_name || ch.id.slice(0,8)}: owner=${owner}, status=${status}`);
  } catch (e) {
    console.log(`✗ ${cfg.instance_name || ch.id}: ${e.message}`);
  }
}
