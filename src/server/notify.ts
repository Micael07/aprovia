import nodemailer from "nodemailer";
import { normalizePhoneBR } from "@/lib/phone";
import { emailConfigured, whatsappProvider } from "./config";

export interface SendResult {
  ok: boolean;
  error?: string;
  id?: string;
  skipped?: boolean; // canal não configurado
}

export interface MailAttachment {
  filename: string;
  content: Buffer;
  contentType?: string;
}

let transport: ReturnType<typeof nodemailer.createTransport> | null = null;
function getTransport() {
  if (!transport) {
    const port = Number(process.env.SMTP_PORT || 587);
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || "" } : undefined,
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 30000,
      tls: process.env.SMTP_INSECURE_TLS === "true" ? { rejectUnauthorized: false } : undefined,
    });
  }
  return transport;
}

export async function sendEmail(args: {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
  attachments?: MailAttachment[];
}): Promise<SendResult> {
  if (!emailConfigured()) return { ok: false, skipped: true, error: "E-mail não configurado" };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(args.to)) return { ok: false, error: "E-mail do fornecedor inválido" };
  try {
    const info = await getTransport().sendMail({
      from: process.env.SMTP_FROM,
      to: args.to,
      replyTo: args.replyTo || undefined,
      subject: args.subject,
      text: args.text,
      html: args.html,
      attachments: args.attachments,
    });
    return { ok: true, id: info.messageId };
  } catch (e) {
    return { ok: false, error: errMsg(e) };
  }
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

async function postJson(url: string, headers: Record<string, string>, body: unknown): Promise<{ status: number; json: unknown }> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      /* corpo vazio */
    }
    return { status: res.status, json };
  } finally {
    clearTimeout(t);
  }
}

const apiError = (status: number, json: unknown) => {
  const j = json as { error?: unknown; message?: unknown } | null;
  const detail = typeof j?.message === "string" ? j.message : typeof j?.error === "string" ? j.error : JSON.stringify(j?.error ?? j ?? "").slice(0, 200);
  return `HTTP ${status}${detail ? ` — ${detail}` : ""}`;
};

export async function sendWhatsapp(args: { to: string; text: string; templateParams?: string[] }): Promise<SendResult> {
  const provider = whatsappProvider();
  if (!provider) return { ok: false, skipped: true, error: "WhatsApp não configurado" };
  const phone = normalizePhoneBR(args.to);
  if (phone.length < 12) return { ok: false, error: "WhatsApp do fornecedor inválido" };
  try {
    if (provider === "zapi") {
      const base = (process.env.ZAPI_BASE || "https://api.z-api.io").replace(/\/+$/, "");
      const url = `${base}/instances/${process.env.ZAPI_INSTANCE}/token/${process.env.ZAPI_TOKEN}/send-text`;
      const headers: Record<string, string> = {};
      if (process.env.ZAPI_CLIENT_TOKEN) headers["Client-Token"] = process.env.ZAPI_CLIENT_TOKEN;
      const r = await postJson(url, headers, { phone, message: args.text });
      const j = r.json as { messageId?: string; id?: string; zaapId?: string } | null;
      if (r.status >= 200 && r.status < 300 && (j?.messageId || j?.id || j?.zaapId)) return { ok: true, id: j.messageId || j.id || j.zaapId };
      return { ok: false, error: apiError(r.status, r.json) };
    }
    if (provider === "evolution") {
      const base = process.env.EVOLUTION_URL!.replace(/\/+$/, "");
      const url = `${base}/message/sendText/${encodeURIComponent(process.env.EVOLUTION_INSTANCE!)}`;
      const r = await postJson(url, { apikey: process.env.EVOLUTION_APIKEY! }, { number: phone, text: args.text });
      const j = r.json as { key?: { id?: string } } | null;
      if (r.status >= 200 && r.status < 300) return { ok: true, id: j?.key?.id };
      return { ok: false, error: apiError(r.status, r.json) };
    }
    // Cloud API (Meta): mensagem iniciada pela empresa exige modelo aprovado
    const version = process.env.WA_CLOUD_VERSION || "v21.0";
    const url = `https://graph.facebook.com/${version}/${process.env.WA_CLOUD_PHONE_ID}/messages`;
    const params = (args.templateParams ?? [args.text]).map((t) => ({
      type: "text",
      text: t.replace(/[\n\t]+/g, " ").replace(/ {4,}/g, "   ").trim() || "-",
    }));
    const r = await postJson(
      url,
      { Authorization: `Bearer ${process.env.WA_CLOUD_TOKEN}` },
      {
        messaging_product: "whatsapp",
        to: phone,
        type: "template",
        template: {
          name: process.env.WA_CLOUD_TEMPLATE,
          language: { code: process.env.WA_CLOUD_LANG || "pt_BR" },
          components: [{ type: "body", parameters: params }],
        },
      }
    );
    const j = r.json as { messages?: { id: string }[] } | null;
    if (r.status >= 200 && r.status < 300 && j?.messages?.[0]?.id) return { ok: true, id: j.messages[0].id };
    return { ok: false, error: apiError(r.status, r.json) };
  } catch (e) {
    return { ok: false, error: errMsg(e) };
  }
}
