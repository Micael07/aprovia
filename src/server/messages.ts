import { dateBR } from "@/lib/format";
import type { SettingsDTO } from "@/lib/types";

export interface MessageCtx {
  sc: string;
  titulo: string;
  contato: string;
  fornecedor: string;
  prazo: string | null;
  link: string;
  observacao?: string;
  items: { description: string; qty: number; unit: string; notes?: string }[];
  settings: SettingsDTO;
}

function fill(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(/\{(\w+)\}/g, (_m, k) => (k in vars ? vars[k] : `{${k}}`));
}

function vars(ctx: MessageCtx): Record<string, string> {
  const itens = ctx.items
    .map((it, i) => `${i + 1}. ${it.description} — ${fmtQty(it.qty)} ${it.unit}${it.notes ? ` (${it.notes})` : ""}`)
    .join("\n");
  return {
    sc: ctx.sc,
    titulo: ctx.titulo,
    contato: ctx.contato || ctx.fornecedor,
    fornecedor: ctx.fornecedor,
    prazo: ctx.prazo ? dateBR(ctx.prazo) : "—",
    link: ctx.link,
    itens,
    n_itens: String(ctx.items.length),
    comprador: ctx.settings.buyerName,
    empresa: ctx.settings.companyName,
    observacao: ctx.observacao ? `\nObservação: ${ctx.observacao}\n` : "",
  };
}

export const fmtQty = (n: number) => (Number.isInteger(n) ? String(n) : String(n).replace(".", ","));

export function buildEmail(ctx: MessageCtx) {
  const v = vars(ctx);
  const subject = fill(ctx.settings.templates.emailSubject, v);
  const text = fill(ctx.settings.templates.emailBody, v).replace(/\n{3,}/g, "\n\n");
  // versão HTML simples: parágrafos, lista de itens e botão
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#2B2B2B;max-width:560px">${esc(text)
    .replace(/(https?:\/\/[^\s<]+)/g, `<a href="$1" style="color:#2340B8">$1</a>`)
    .replace(/\n/g, "<br>")}<p style="margin:22px 0"><a href="${esc(ctx.link)}" style="background:#2340B8;color:#fff;text-decoration:none;padding:11px 20px;border-radius:8px;font-weight:600;display:inline-block">Responder cotação</a></p></div>`;
  return { subject, text, html };
}

export function buildWhatsapp(ctx: MessageCtx, reminder = false) {
  const tpl = reminder ? ctx.settings.templates.reminderWhatsapp : ctx.settings.templates.whatsapp;
  return fill(tpl, vars(ctx)).replace(/\n{3,}/g, "\n\n").trim();
}

/** Variáveis na ordem usada pelo modelo da Cloud API: {{1}} contato, {{2}} SC e título, {{3}} prazo, {{4}} link */
export function cloudTemplateParams(ctx: MessageCtx): string[] {
  const v = vars(ctx);
  return [v.contato, `${v.sc} — ${v.titulo}`, v.prazo, v.link];
}
