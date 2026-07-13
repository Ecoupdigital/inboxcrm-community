/**
 * tests/utils/uazapi.mjs
 *
 * Cliente UazAPI para testes E2E reais.
 * Envia mensagens REAIS através da instância conectada ao CRM.
 *
 * Uso standalone:
 *   node tests/utils/uazapi.mjs send 5551997129135 "Oi, teste E2E"
 *   node tests/utils/uazapi.mjs find 5551997129135
 *   node tests/utils/uazapi.mjs presence 5551997129135 typing
 */
// Carrega tests/.env.test se existir (sem depender de pacote dotenv)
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
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      process.env[m[1]] = v;
    }
  }
}

const SERVER = process.env.UAZAPI_SERVER_URL || "https://ecoup.uazapi.com";
const TOKEN = process.env.UAZAPI_INSTANCE_TOKEN;

if (!TOKEN) {
  console.error("❌ UAZAPI_INSTANCE_TOKEN faltando em tests/.env.test");
  process.exit(1);
}

const H = { "token": TOKEN, "Content-Type": "application/json" };

async function call(path, body, method = "POST") {
  const res = await fetch(`${SERVER}${path}`, {
    method,
    headers: H,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { _raw: text }; }
  if (!res.ok) {
    throw new Error(`${method} ${path} → ${res.status}: ${JSON.stringify(json)}`);
  }
  return json;
}

// ─── Envio ──────────────────────────────────────────────────────────────────
export async function sendText(to, text) {
  return call("/send/text", { number: to, text });
}

export async function sendMedia(to, { type, file, caption, fileName }) {
  // type: image | video | document | audio
  return call("/send/media", { number: to, type, file, text: caption, docName: fileName });
}

export async function sendLocation(to, { lat, lng, name, address }) {
  return call("/send/location", { number: to, latitude: lat, longitude: lng, name, address });
}

export async function sendReaction(to, messageId, emoji) {
  return call("/message/reaction", { number: to, messageid: messageId, text: emoji });
}

export async function editMessage(to, messageId, newText) {
  return call("/message/edit", { number: to, messageid: messageId, text: newText });
}

export async function deleteMessage(to, messageId) {
  return call("/message/delete", { number: to, messageid: messageId });
}

export async function setPresence(to, presence) {
  // presence: typing | recording | online | paused
  return call("/message/presence", { number: to, presence });
}

// ─── Consulta ──────────────────────────────────────────────────────────────
export async function findMessages({ chatid, limit = 20 }) {
  return call("/message/find", { chatid, limit });
}

export async function findChats({ limit = 20 }) {
  return call("/chat/find", { limit });
}

export async function getInstanceStatus() {
  return call("/instance/status", null, "GET");
}

// ─── Utilidades de teste ───────────────────────────────────────────────────
/**
 * Envia mensagem e aguarda que ela apareça no /message/find
 * (confirma round-trip). Usa o chatid retornado pela própria API
 * pra evitar problema de normalização (9° dígito brasileiro).
 */
export async function sendAndConfirm(to, text, { timeout = 15000 } = {}) {
  const sent = await sendText(to, text);
  const chatid = sent.chatid || `${to}@s.whatsapp.net`;
  const messageid = sent.messageid || sent.id;
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const found = await findMessages({ chatid, limit: 5 });
    const list = Array.isArray(found) ? found : (found.messages || found.data || []);
    if (list.some((m) =>
      (m.messageid === messageid) ||
      ((m.text || m.content?.text || m.message?.conversation || "").includes(text))
    )) {
      return { sent, chatid, messageid, confirmed: true, ms: Date.now() - start };
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return { sent, chatid, messageid, confirmed: false, ms: timeout };
}

/**
 * Resolve o chatid real para um número.
 * Primeiro tenta /chat/find; se não achar, manda um ping e lê o chatid retornado.
 * Usa cache interno.
 */
const chatidCache = new Map();
export async function resolveChatid(number) {
  if (chatidCache.has(number)) return chatidCache.get(number);
  // Heurística BR: tenta remover 9° dígito
  const noNine = number.replace(/^(\d{2})(\d{2})9(\d{8})$/, "$1$2$3");
  const candidates = [`${number}@s.whatsapp.net`, `${noNine}@s.whatsapp.net`];
  for (const c of candidates) {
    const found = await findMessages({ chatid: c, limit: 1 }).catch(() => null);
    const list = found ? (Array.isArray(found) ? found : (found.messages || found.data || [])) : [];
    if (list.length > 0) {
      chatidCache.set(number, c);
      return c;
    }
  }
  // Último recurso: retorna o mais provável (sem 9)
  const fallback = `${noNine}@s.whatsapp.net`;
  chatidCache.set(number, fallback);
  return fallback;
}

/**
 * Aguarda uma nova mensagem CHEGAR (from a specific number → número conectado).
 * Útil pra pedir "envie do celular agora" e esperar.
 */
export async function waitForIncoming(fromNumber, { timeout = 60000, contains } = {}) {
  const chatid = await resolveChatid(fromNumber);
  const start = Date.now();
  let lastCount = 0;
  while (Date.now() - start < timeout) {
    const found = await findMessages({ chatid, limit: 5 });
    const list = Array.isArray(found) ? found : (found.messages || found.data || []);
    const incoming = list.filter((m) => m.fromMe === false || m.key?.fromMe === false);
    if (incoming.length > lastCount) {
      const latest = incoming[0];
      const text = latest.text || latest.content?.text || latest.message?.conversation || "";
      if (!contains || text.includes(contains)) {
        return { received: true, message: latest, text, ms: Date.now() - start };
      }
    }
    lastCount = incoming.length;
    await new Promise((r) => setTimeout(r, 2000));
  }
  return { received: false, ms: timeout };
}

// ─── CLI ────────────────────────────────────────────────────────────────────
if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, ...args] = process.argv.slice(2);
  const run = async () => {
    switch (cmd) {
      case "send":   return sendText(args[0], args.slice(1).join(" "));
      case "find":   return findMessages({ chatid: `${args[0]}@s.whatsapp.net`, limit: 10 });
      case "chats":  return findChats({ limit: 20 });
      case "status": return getInstanceStatus();
      case "presence": return setPresence(args[0], args[1] || "typing");
      case "wait":   return waitForIncoming(args[0], { timeout: Number(args[1] || 60) * 1000 });
      default:
        console.log("Uso: node uazapi.mjs {send|find|chats|status|presence|wait} <args>");
        process.exit(1);
    }
  };
  run().then((r) => console.log(JSON.stringify(r, null, 2)));
}
