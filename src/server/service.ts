import { randomBytes } from "crypto";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  documents,
  events,
  items,
  orders,
  purchaseHistory,
  quotationItems,
  quotations,
  requests,
  suppliers,
} from "@/db/schema";
import { buildJustification } from "@/lib/compare";
import { addDaysISO, isPastDeadline, money2, parseNumberBR, slugify, todayISO } from "@/lib/format";
import { enrichItem } from "@/lib/intelligence";
import { STAGES, type RequestDTO } from "@/lib/types";
import { appUrl, emailConfigured, getSettings, whatsappProvider } from "./config";
import { loadRequests } from "./data";
import { buildComparativoXlsx, compareFor, proposalText, requestSummaryText } from "./dossier";
import { buildEmail, buildWhatsapp, cloudTemplateParams, type MessageCtx } from "./messages";
import { sendEmail, sendWhatsapp, type MailAttachment } from "./notify";
import { fetchSapRequests } from "./sap";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

const ME = "Você";
export const MAX_FILE = 12 * 1024 * 1024;

/* ───────────── utilidades ───────────── */

export async function logEvent(requestId: number, type: string, title: string, detail = "", actor = "Sistema") {
  await db.insert(events).values({ requestId, type, title, detail, actor });
}

export async function upsertDoc(args: {
  requestId: number;
  folder: string;
  fileName: string;
  content: string | Buffer;
  mimeType?: string;
  category: string;
  quotationId?: number | null;
  supplierId?: number | null;
  origin?: string;
  createdBy?: string;
}) {
  const data = typeof args.content === "string" ? Buffer.from(args.content, "utf-8") : args.content;
  const [ex] = await db
    .select({ id: documents.id })
    .from(documents)
    .where(and(eq(documents.requestId, args.requestId), eq(documents.folder, args.folder), eq(documents.fileName, args.fileName)));
  const values = {
    scope: "REQUEST",
    folder: args.folder,
    requestId: args.requestId,
    quotationId: args.quotationId ?? null,
    supplierId: args.supplierId ?? null,
    category: args.category,
    fileName: args.fileName,
    mimeType: args.mimeType ?? (typeof args.content === "string" ? "text/plain; charset=utf-8" : "application/octet-stream"),
    size: data.length,
    data,
    origin: args.origin ?? "auto",
    createdBy: args.createdBy ?? "Sistema",
  };
  if (ex) {
    await db.update(documents).set({ ...values, createdAt: new Date() }).where(eq(documents.id, ex.id));
    return ex.id;
  }
  const [row] = await db.insert(documents).values(values).returning({ id: documents.id });
  return row.id;
}

export async function addUploadedFile(args: {
  file: File;
  scope: "REQUEST" | "COMPANY" | "TEMPLATE" | "SUPPLIER";
  folder?: string | null;
  requestId?: number | null;
  supplierId?: number | null;
  quotationId?: number | null;
  category: string;
  expiresAt?: string | null;
  origin?: string;
  createdBy?: string;
}) {
  if (args.file.size === 0) throw new HttpError(400, "Arquivo vazio");
  if (args.file.size > MAX_FILE) throw new HttpError(413, "Arquivo maior que 12 MB");
  const buf = Buffer.from(await args.file.arrayBuffer());
  const fileName = args.file.name.replace(/[\\/\r\n]+/g, "_").slice(0, 160) || "arquivo";
  const [row] = await db
    .insert(documents)
    .values({
      scope: args.scope,
      folder: args.folder ?? null,
      requestId: args.requestId ?? null,
      supplierId: args.supplierId ?? null,
      quotationId: args.quotationId ?? null,
      category: args.category,
      fileName,
      mimeType: args.file.type || "application/octet-stream",
      size: buf.length,
      data: buf,
      expiresAt: args.expiresAt || null,
      origin: args.origin ?? "upload",
      createdBy: args.createdBy ?? ME,
    })
    .returning({ id: documents.id });
  return row.id;
}

async function getRequest(id: number) {
  const [r] = await db.select().from(requests).where(eq(requests.id, id));
  if (!r) throw new HttpError(404, "Solicitação não encontrada");
  return r;
}

async function dto(id: number): Promise<RequestDTO> {
  const [r] = await loadRequests(id);
  if (!r) throw new HttpError(404, "Solicitação não encontrada");
  return r;
}

const touch = (id: number, set: Partial<typeof requests.$inferInsert> = {}) =>
  db.update(requests).set({ ...set, updatedAt: new Date() }).where(eq(requests.id, id));

/* ───────────── etapa automática ───────────── */

const isSent = (q: { emailStatus: string | null; whatsappStatus: string | null }) =>
  ["ok", "manual"].includes(q.emailStatus ?? "") || ["ok", "manual"].includes(q.whatsappStatus ?? "");

export async function syncStage(id: number, actor = "Sistema"): Promise<number> {
  const r = await getRequest(id);
  const [qs, itemCount] = await Promise.all([
    db.select().from(quotations).where(eq(quotations.requestId, id)),
    db.select({ n: sql<number>`count(*)::int` }).from(items).where(eq(items.requestId, id)),
  ]);
  const n = itemCount[0]?.n ?? 0;
  let stage = 0;
  if (r.archivedAt) stage = 7;
  else if (r.approvalStatus === "aprovada") stage = r.advanceRequired && r.advanceStatus !== "pago" ? 5 : 6;
  else if (r.submittedAt && r.approvalStatus === "pendente") stage = 4;
  else {
    const sent = qs.filter(isSent);
    const answered = qs.filter((q) => q.respondedAt && !q.declinedAt);
    const allDone = sent.length > 0 && sent.every((q) => q.respondedAt || q.declinedAt);
    const expired = r.deadline ? isPastDeadline(r.deadline) : false;
    if (answered.length > 0 && (allDone || expired || r.compareOpenedAt)) stage = 3;
    else if (sent.length > 0) stage = 2;
    else if (n > 0) stage = 1;
  }
  if (stage !== r.stage) {
    await touch(id, { stage });
    await logEvent(id, "etapa", `Etapa: ${STAGES[r.stage]} → ${STAGES[stage]}`, "", actor);
  }
  return stage;
}

/** Prazos vencidos mudam a etapa sozinhos: confere as solicitações em cotação. */
export async function refreshTimeBased() {
  const rows = await db.select({ id: requests.id, deadline: requests.deadline }).from(requests).where(eq(requests.stage, 2));
  for (const r of rows) if (r.deadline && isPastDeadline(r.deadline)) await syncStage(r.id);
}

/* ───────────── solicitações ───────────── */

export interface NewRequestInput {
  sapNumber: string;
  title?: string;
  type?: string;
  requester?: string;
  sector?: string;
  requestDate?: string;
  notes?: string;
  sapDocEntry?: number | null;
  items?: { code?: string; description: string; qty: number; unit: string; notes?: string }[];
}

async function historyRows() {
  const rows = await db.select().from(purchaseHistory);
  return rows.map((h) => ({
    itemCode: h.itemCode,
    description: h.description,
    unitPrice: h.unitPrice,
    supplierId: h.supplierId,
    supplierName: h.supplierName,
    purchasedAt: h.purchasedAt,
  }));
}

async function writeItems(requestId: number, list: NonNullable<NewRequestInput["items"]>) {
  const hist = await historyRows();
  await db.delete(items).where(eq(items.requestId, requestId));
  if (!list.length) return;
  await db.insert(items).values(
    list.map((it, i) => {
      const e = enrichItem({ code: it.code ?? "", description: it.description, qty: it.qty }, hist);
      return {
        requestId,
        line: i + 1,
        code: it.code ?? "",
        description: it.description.trim(),
        qty: it.qty > 0 ? it.qty : 1,
        unit: (it.unit || "un").trim(),
        notes: it.notes ?? "",
        category: e.category,
        estUnitPrice: e.estUnitPrice,
        lastPrice: e.lastPrice,
        lastSupplier: e.lastSupplier,
      };
    })
  );
}

export async function createRequests(list: NewRequestInput[]) {
  const created: { id: number; sapNumber: string }[] = [];
  const skipped: string[] = [];
  for (const input of list) {
    const sap = input.sapNumber.trim();
    if (!sap) continue;
    const [ex] = await db.select({ id: requests.id }).from(requests).where(eq(requests.sapNumber, sap));
    if (ex) {
      skipped.push(sap);
      continue;
    }
    const [row] = await db
      .insert(requests)
      .values({
        sapNumber: sap,
        sapDocEntry: input.sapDocEntry ?? null,
        title: input.title?.trim() || "",
        type: input.type || "Material",
        requester: input.requester || "",
        sector: input.sector || "",
        requestDate: input.requestDate || todayISO(),
        notes: input.notes || "",
      })
      .returning({ id: requests.id });
    if (input.items?.length) await writeItems(row.id, input.items);
    await logEvent(row.id, "recebida", "Recebida do SAP", input.items?.length ? `${input.items.length} itens importados` : "Aguardando itens", "SAP");
    await refreshSummaryDoc(row.id);
    await syncStage(row.id, "SAP");
    created.push({ id: row.id, sapNumber: sap });
  }
  return { created, skipped };
}

async function refreshSummaryDoc(id: number) {
  const r = await dto(id);
  await upsertDoc({
    requestId: id,
    folder: "01",
    fileName: `SC_${r.sapNumber}_resumo.txt`,
    content: requestSummaryText(r),
    category: "Solicitação",
  });
}

const EDITABLE = ["title", "type", "requester", "sector", "requestDate", "notes", "refBudget", "advanceRequired", "advanceAmount"] as const;

export async function updateRequest(id: number, patch: Record<string, unknown>) {
  const r = await getRequest(id);
  const set: Partial<typeof requests.$inferInsert> = {};
  for (const k of EDITABLE) {
    if (!(k in patch)) continue;
    const v = patch[k];
    if (k === "refBudget" || k === "advanceAmount") (set as Record<string, unknown>)[k] = Math.max(0, parseNumberBR(v));
    else if (k === "advanceRequired") set.advanceRequired = Boolean(v);
    else (set as Record<string, unknown>)[k] = String(v ?? "").slice(0, 500);
  }
  if (set.advanceRequired === true && r.approvalStatus === "aprovada" && !r.advanceStatus) set.advanceStatus = "pendente";
  if (set.advanceRequired === false && r.advanceStatus !== "pago") set.advanceStatus = null;
  await touch(id, set);
  if ("advanceRequired" in set && set.advanceRequired !== r.advanceRequired) {
    await logEvent(id, "adiantamento", set.advanceRequired ? "Marcado: precisa de adiantamento" : "Adiantamento removido", "", ME);
  }
  await refreshSummaryDoc(id);
  await syncStage(id, ME);
}

export async function replaceItems(id: number, list: NonNullable<NewRequestInput["items"]>) {
  const r = await getRequest(id);
  const answered = await db.select({ id: quotations.id }).from(quotations).where(and(eq(quotations.requestId, id), isNotNull(quotations.respondedAt)));
  if (r.quotationSentAt || answered.length || r.stage >= 4) {
    throw new HttpError(409, "Os itens não podem mais ser alterados depois que a cotação foi enviada.");
  }
  const clean = list
    .map((i) => ({ ...i, description: String(i.description || "").trim(), qty: Number(i.qty) || 1, unit: String(i.unit || "un") }))
    .filter((i) => i.description);
  await writeItems(id, clean);
  await logEvent(id, "itens", `Itens atualizados (${clean.length})`, "", ME);
  await refreshSummaryDoc(id);
  await syncStage(id, ME);
}

export async function importFromSap(id: number) {
  const r = await getRequest(id);
  const { found, missing } = await fetchSapRequests([r.sapNumber]);
  if (!found[0]) throw new HttpError(404, `A solicitação ${r.sapNumber} não foi encontrada no SAP (${missing.join(", ")}).`);
  const s = found[0];
  await touch(id, {
    sapDocEntry: s.docEntry,
    requester: s.requester || r.requester,
    sector: s.sector || r.sector,
    type: s.type,
    requestDate: s.requestDate || r.requestDate,
    notes: s.comments || r.notes,
  });
  if (s.lines.length) {
    await replaceItems(
      id,
      s.lines.map((l) => ({ code: l.code, description: l.description, qty: l.qty, unit: l.unit, notes: l.notes }))
    );
  }
  await logEvent(id, "sap", "Dados lidos do SAP", `${s.lines.length} itens · solicitante ${s.requester || "—"}`, "SAP");
  await syncStage(id, "SAP");
}

export async function deleteRequest(id: number) {
  await getRequest(id);
  await db.delete(requests).where(eq(requests.id, id));
}

/* ───────────── envio da cotação ───────────── */

export interface SendEntry {
  supplierId: number;
  email: boolean;
  whatsapp: boolean;
}

export interface ChannelOutcome {
  status: "ok" | "erro" | "manual" | "sem-contato" | "ja-enviado" | "desligado";
  error?: string;
}

export interface SendResultRow {
  quotationId: number;
  supplierId: number;
  name: string;
  link: string;
  email: ChannelOutcome;
  whatsapp: ChannelOutcome;
  emailSubject: string;
  emailBody: string;
  whatsappText: string;
}

const newToken = () => randomBytes(18).toString("base64url");

async function loadAttachments(ids: number[]): Promise<MailAttachment[]> {
  if (!ids.length) return [];
  const rows = await db.select().from(documents).where(inArray(documents.id, ids));
  const out: MailAttachment[] = [];
  let total = 0;
  for (const d of rows) {
    if (total + d.size > 15 * 1024 * 1024) break; // limite razoável de e-mail
    total += d.size;
    out.push({ filename: d.fileName, content: d.data, contentType: d.mimeType });
  }
  return out;
}

export async function sendQuotations(
  id: number,
  body: { suppliers: SendEntry[]; deadline?: string; note?: string; attachmentIds?: number[] },
  origin: string
): Promise<{ results: SendResultRow[]; stage: number }> {
  const req = await dto(id);
  if (!req.items.length) throw new HttpError(400, "Adicione os itens antes de pedir cotação.");
  if (req.stage >= 4) throw new HttpError(409, "A cotação desta solicitação já foi encerrada.");
  if (!body.suppliers?.length) throw new HttpError(400, "Selecione ao menos um fornecedor.");
  const settings = await getSettings();
  const deadline = body.deadline || addDaysISO(todayISO(), settings.defaultDeadlineDays);
  if (deadline < todayISO()) throw new HttpError(400, "O prazo de resposta não pode estar no passado.");
  const note = (body.note ?? "").trim().slice(0, 600);
  const attachmentIds = (body.attachmentIds ?? []).map(Number).filter(Boolean);
  const attachments = await loadAttachments(attachmentIds);

  const supRows = await db.select().from(suppliers).where(inArray(suppliers.id, body.suppliers.map((s) => s.supplierId)));
  const results: SendResultRow[] = [];
  const base = appUrl(origin);
  const wantsEmail = emailConfigured();
  const wantsWa = whatsappProvider() !== null;

  for (const entry of body.suppliers) {
    const sup = supRows.find((s) => s.id === entry.supplierId);
    if (!sup) continue;
    const ex = req.quotations.find((q) => q.supplierId === sup.id);
    const token = ex?.token ?? newToken();
    if (ex) {
      await db
        .update(quotations)
        .set({ sendEmail: entry.email, sendWhatsapp: entry.whatsapp, deadline, note, attachmentIds })
        .where(eq(quotations.id, ex.id));
    } else {
      await db.insert(quotations).values({
        requestId: id,
        supplierId: sup.id,
        token,
        sendEmail: entry.email,
        sendWhatsapp: entry.whatsapp,
        deadline,
        note,
        attachmentIds,
      });
    }
    const [q] = await db.select().from(quotations).where(and(eq(quotations.requestId, id), eq(quotations.supplierId, sup.id)));
    const link = `${base}/p/${token}`;
    const ctx: MessageCtx = {
      sc: req.sapNumber,
      titulo: req.title || "Solicitação de compra",
      contato: sup.contactName,
      fornecedor: sup.name,
      prazo: deadline,
      link,
      observacao: note,
      items: req.items,
      settings,
    };
    const mail = buildEmail(ctx);
    const wa = buildWhatsapp(ctx);

    const row: SendResultRow = {
      quotationId: q.id,
      supplierId: sup.id,
      name: sup.name,
      link,
      email: { status: "desligado" },
      whatsapp: { status: "desligado" },
      emailSubject: mail.subject,
      emailBody: mail.text,
      whatsappText: wa,
    };
    const upd: Partial<typeof quotations.$inferInsert> = {};

    if (entry.email) {
      if (["ok", "manual"].includes(q.emailStatus ?? "")) row.email = { status: "ja-enviado" };
      else if (!sup.email) {
        row.email = { status: "sem-contato", error: "Fornecedor sem e-mail cadastrado" };
        upd.emailStatus = "erro";
        upd.emailError = "Sem e-mail cadastrado";
      } else if (!wantsEmail) {
        row.email = { status: "manual" };
      } else {
        const r = await sendEmail({
          to: sup.email,
          subject: mail.subject,
          text: mail.text,
          html: mail.html,
          replyTo: settings.buyerEmail || undefined,
          attachments,
        });
        if (r.ok) {
          row.email = { status: "ok" };
          upd.emailStatus = "ok";
          upd.emailError = null;
          upd.emailSentAt = new Date();
        } else {
          row.email = { status: "erro", error: r.error };
          upd.emailStatus = "erro";
          upd.emailError = r.error ?? "Falha no envio";
        }
      }
    }
    if (entry.whatsapp) {
      if (["ok", "manual"].includes(q.whatsappStatus ?? "")) row.whatsapp = { status: "ja-enviado" };
      else if (!sup.whatsapp) {
        row.whatsapp = { status: "sem-contato", error: "Fornecedor sem WhatsApp cadastrado" };
        upd.whatsappStatus = "erro";
        upd.whatsappError = "Sem WhatsApp cadastrado";
      } else if (!wantsWa) {
        row.whatsapp = { status: "manual" };
      } else {
        const r = await sendWhatsapp({ to: sup.whatsapp, text: wa, templateParams: cloudTemplateParams(ctx) });
        if (r.ok) {
          row.whatsapp = { status: "ok" };
          upd.whatsappStatus = "ok";
          upd.whatsappError = null;
          upd.whatsappSentAt = new Date();
        } else {
          row.whatsapp = { status: "erro", error: r.error };
          upd.whatsappStatus = "erro";
          upd.whatsappError = r.error ?? "Falha no envio";
        }
      }
    }
    if (Object.keys(upd).length) await db.update(quotations).set(upd).where(eq(quotations.id, q.id));

    await upsertDoc({
      requestId: id,
      folder: "03",
      fileName: `Cotacao_${req.sapNumber}_${slugify(sup.name)}.txt`,
      content: `ASSUNTO: ${mail.subject}\n\n${mail.text}\n\n--- WHATSAPP ---\n${wa}\n\nLink do fornecedor: ${link}`,
      category: "Cotação enviada",
      quotationId: q.id,
      supplierId: sup.id,
      createdBy: ME,
    });
    results.push(row);
  }

  const anySent = results.some((r) => r.email.status === "ok" || r.whatsapp.status === "ok");
  await touch(id, { deadline, ...(anySent && !req.quotationSentAt ? { quotationSentAt: new Date() } : {}) });
  const okCount = results.filter((r) => r.email.status === "ok" || r.whatsapp.status === "ok").length;
  const manual = results.filter((r) => r.email.status === "manual" || r.whatsapp.status === "manual").length;
  const failed = results.filter((r) => r.email.status === "erro" || r.whatsapp.status === "erro").length;
  await logEvent(
    id,
    "cotacao",
    `Cotação preparada para ${results.length} fornecedor(es)`,
    [okCount && `${okCount} enviado(s) automaticamente`, manual && `${manual} para envio manual`, failed && `${failed} com falha`, `prazo ${deadline.split("-").reverse().join("/")}`]
      .filter(Boolean)
      .join(" · "),
    ME
  );
  const stage = await syncStage(id, ME);
  return { results, stage };
}

export async function markManualSent(quotationId: number, channel: "email" | "whatsapp") {
  const [q] = await db.select().from(quotations).where(eq(quotations.id, quotationId));
  if (!q) throw new HttpError(404, "Cotação não encontrada");
  const now = new Date();
  await db
    .update(quotations)
    .set(channel === "email" ? { emailStatus: "manual", emailSentAt: now, emailError: null } : { whatsappStatus: "manual", whatsappSentAt: now, whatsappError: null })
    .where(eq(quotations.id, quotationId));
  const r = await getRequest(q.requestId);
  if (!r.quotationSentAt) await touch(r.id, { quotationSentAt: now });
  const [sup] = await db.select({ name: suppliers.name }).from(suppliers).where(eq(suppliers.id, q.supplierId));
  await logEvent(r.id, "cotacao", `Cotação enviada a ${sup?.name} (${channel === "email" ? "e-mail" : "WhatsApp"}, manual)`, "", ME);
  return syncStage(r.id, ME);
}

export async function sendReminders(id: number, origin: string, onlyQuotationIds?: number[], actor = ME): Promise<SendResultRow[]> {
  const req = await dto(id);
  const settings = await getSettings();
  const base = appUrl(origin);
  const out: SendResultRow[] = [];
  const pending = req.quotations.filter(
    (q) => !q.respondedAt && !q.declinedAt && (q.emailStatus || q.whatsappStatus) && (!onlyQuotationIds || onlyQuotationIds.includes(q.id))
  );
  const supRows = await db.select().from(suppliers).where(inArray(suppliers.id, pending.map((p) => p.supplierId).concat([0])));
  for (const q of pending) {
    const sup = supRows.find((s) => s.id === q.supplierId);
    if (!sup) continue;
    const link = `${base}/p/${q.token}`;
    const ctx: MessageCtx = {
      sc: req.sapNumber,
      titulo: req.title || "Solicitação de compra",
      contato: sup.contactName,
      fornecedor: sup.name,
      prazo: q.deadline,
      link,
      observacao: q.note,
      items: req.items,
      settings,
    };
    const mail = buildEmail(ctx);
    const wa = buildWhatsapp(ctx, true);
    const row: SendResultRow = {
      quotationId: q.id,
      supplierId: sup.id,
      name: sup.name,
      link,
      email: { status: "desligado" },
      whatsapp: { status: "desligado" },
      emailSubject: `Lembrete: ${mail.subject}`,
      emailBody: mail.text,
      whatsappText: wa,
    };
    if (q.sendEmail && sup.email) {
      if (!emailConfigured()) row.email = { status: "manual" };
      else {
        const r = await sendEmail({ to: sup.email, subject: row.emailSubject, text: mail.text, html: mail.html, replyTo: settings.buyerEmail || undefined });
        row.email = r.ok ? { status: "ok" } : { status: "erro", error: r.error };
      }
    }
    if (q.sendWhatsapp && sup.whatsapp) {
      if (!whatsappProvider()) row.whatsapp = { status: "manual" };
      else {
        const r = await sendWhatsapp({ to: sup.whatsapp, text: wa, templateParams: cloudTemplateParams(ctx) });
        row.whatsapp = r.ok ? { status: "ok" } : { status: "erro", error: r.error };
      }
    }
    const anyOk = row.email.status === "ok" || row.whatsapp.status === "ok";
    if (anyOk) {
      await db.update(quotations).set({ remindedAt: new Date(), reminderCount: q.reminderCount + 1 }).where(eq(quotations.id, q.id));
    }
    out.push(row);
  }
  if (out.length) {
    await logEvent(id, "lembrete", `Lembrete enviado a ${out.length} fornecedor(es)`, out.map((o) => o.name).join(", "), actor);
  }
  return out;
}

/** Chamado por um agendador (cron): lembra quem ainda não respondeu quando o prazo está perto. */
export async function runAutoReminders(origin: string) {
  await refreshTimeBased();
  if (!emailConfigured() && !whatsappProvider()) return { reminded: 0, requests: 0 };
  const today = todayISO();
  const tomorrow = addDaysISO(today, 1);
  const rows = await db.select().from(requests).where(eq(requests.stage, 2));
  let reminded = 0;
  let touched = 0;
  const cutoff = Date.now() - 20 * 3600 * 1000;
  for (const r of rows) {
    if (!r.deadline || (r.deadline !== today && r.deadline !== tomorrow)) continue;
    const qs = await db.select().from(quotations).where(eq(quotations.requestId, r.id));
    const due = qs.filter((q) => !q.respondedAt && !q.declinedAt && isSent(q) && (!q.remindedAt || q.remindedAt.getTime() < cutoff));
    if (!due.length) continue;
    const res = await sendReminders(r.id, origin, due.map((q) => q.id), "Lembrete automático");
    reminded += res.filter((x) => x.email.status === "ok" || x.whatsapp.status === "ok").length;
    touched++;
  }
  return { reminded, requests: touched };
}

export async function extendDeadline(id: number, deadline: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline) || deadline < todayISO()) throw new HttpError(400, "Data inválida");
  await getRequest(id);
  await touch(id, { deadline, compareOpenedAt: null });
  await db.update(quotations).set({ deadline }).where(and(eq(quotations.requestId, id), sql`${quotations.respondedAt} is null`));
  await logEvent(id, "cotacao", `Prazo prorrogado para ${deadline.split("-").reverse().join("/")}`, "", ME);
  return syncStage(id, ME);
}

export async function closeQuotation(id: number) {
  const r = await dto(id);
  if (!r.quotations.some((q) => q.respondedAt && !q.declinedAt)) throw new HttpError(400, "Ainda não há nenhuma proposta recebida.");
  await touch(id, { compareOpenedAt: new Date() });
  await logEvent(id, "cotacao", "Cotação encerrada para comparar", "Propostas pendentes ficam de fora", ME);
  return syncStage(id, ME);
}

/* ───────────── resposta do fornecedor ───────────── */

export interface ResponsePayload {
  items: { itemId: number; attends: boolean; unitPrice: number | string; brand?: string; notes?: string }[];
  deliveryDays?: number | string | null;
  paymentDays?: number | string | null;
  paymentTerms?: string;
  freightType?: string;
  freightCost?: number | string;
  validityDays?: number | string | null;
  supplierNotes?: string;
}

const optInt = (v: unknown) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Math.round(parseNumberBR(v));
  return Number.isFinite(n) && n >= 0 ? n : null;
};

export async function saveResponse(quotationId: number, payload: ResponsePayload, files: File[], by: "portal" | "comprador", origin = "") {
  const [q] = await db.select().from(quotations).where(eq(quotations.id, quotationId));
  if (!q) throw new HttpError(404, "Cotação não encontrada");
  const req = await dto(q.requestId);
  if (req.stage >= 4) throw new HttpError(409, "Esta solicitação já foi enviada para aprovação. Fale com o comprador.");
  const [sup] = await db.select().from(suppliers).where(eq(suppliers.id, q.supplierId));
  const itemIds = new Set(req.items.map((i) => i.id));

  const rows: { itemId: number; attends: boolean; unitPrice: number; brand: string; notes: string }[] = [];
  for (const r of payload.items ?? []) {
    const itemId = Number(r.itemId);
    if (!itemIds.has(itemId)) continue;
    const attends = Boolean(r.attends);
    const unitPrice = attends ? Math.round(parseNumberBR(r.unitPrice) * 10000) / 10000 : 0;
    if (attends && unitPrice <= 0) {
      const it = req.items.find((i) => i.id === itemId)!;
      throw new HttpError(400, `Informe o preço de "${it.description}" ou desmarque o item.`);
    }
    rows.push({ itemId, attends, unitPrice, brand: (r.brand ?? "").trim().slice(0, 80), notes: (r.notes ?? "").trim().slice(0, 300) });
  }
  if (!rows.some((r) => r.attends)) throw new HttpError(400, "Informe o preço de pelo menos um item.");

  const deliveryDays = optInt(payload.deliveryDays);
  const paymentDays = optInt(payload.paymentDays);
  if (by === "portal" && (deliveryDays === null || paymentDays === null)) {
    throw new HttpError(400, "Informe o prazo de entrega e a condição de pagamento.");
  }
  const total = rows.filter((r) => r.attends).reduce((a, r) => a + r.unitPrice * (req.items.find((i) => i.id === r.itemId)?.qty ?? 0), 0);

  await db.transaction(async (tx) => {
    await tx.delete(quotationItems).where(eq(quotationItems.quotationId, quotationId));
    await tx.insert(quotationItems).values(rows.map((r) => ({ quotationId, ...r })));
    await tx
      .update(quotations)
      .set({
        respondedAt: new Date(),
        declinedAt: null,
        deliveryDays,
        paymentDays,
        paymentTerms: (payload.paymentTerms ?? "").trim().slice(0, 120) || (paymentDays === 0 ? "À vista" : paymentDays != null ? `${paymentDays} dias` : ""),
        freightType: payload.freightType === "FOB" ? "FOB" : "CIF",
        freightCost: Math.max(0, parseNumberBR(payload.freightCost)),
        validityDays: optInt(payload.validityDays),
        supplierNotes: (payload.supplierNotes ?? "").trim().slice(0, 1000),
        enteredBy: by,
      })
      .where(eq(quotations.id, quotationId));
  });

  for (const f of files) {
    if (f.size === 0) continue;
    await addUploadedFile({
      file: f,
      scope: "REQUEST",
      folder: "04",
      requestId: q.requestId,
      supplierId: q.supplierId,
      quotationId,
      category: "Proposta",
      origin: by === "portal" ? "portal" : "upload",
      createdBy: by === "portal" ? sup?.name ?? "Fornecedor" : ME,
    });
  }

  const fresh = await dto(q.requestId);
  await upsertDoc({
    requestId: q.requestId,
    folder: "04",
    fileName: `Proposta_${req.sapNumber}_${slugify(sup?.name ?? "fornecedor")}.txt`,
    content: proposalText(fresh, quotationId),
    category: "Proposta (resumo)",
    quotationId,
    supplierId: q.supplierId,
    createdBy: by === "portal" ? sup?.name ?? "Fornecedor" : ME,
  });
  const n = rows.filter((r) => r.attends).length;
  await logEvent(
    q.requestId,
    "proposta",
    `Proposta de ${sup?.name ?? "fornecedor"}`,
    `${n}/${req.items.length} itens · ${money2(total)} · ${by === "portal" ? "pelo link" : "lançada por você"}`,
    by === "portal" ? sup?.name ?? "Fornecedor" : ME
  );
  const before = req.stage;
  const stage = await syncStage(q.requestId, by === "portal" ? sup?.name ?? "Fornecedor" : ME);

  // avisa o comprador por e-mail quando a proposta chegou pelo link
  if (by === "portal") {
    const settings = await getSettings();
    if (settings.buyerEmail && emailConfigured()) {
      const f = await dto(q.requestId);
      const cmp = compareFor(f, settings);
      const readyMsg = stage === 3 && before !== 3 ? "\n\nTodas as propostas chegaram — o comparativo já está pronto no Aprovia." : "";
      void sendEmail({
        to: settings.buyerEmail,
        subject: `Proposta recebida · ${req.sapNumber} · ${sup?.name}`,
        text: `${sup?.name} respondeu a cotação ${req.sapNumber} — ${req.title}.\n${n}/${req.items.length} itens · ${money2(total)}\nRecebidas: ${cmp.respondedCount} de ${cmp.invitedCount}.${readyMsg}\n\n${appUrl(origin)}`,
      });
    }
  }
  return { stage };
}

export async function declineQuotation(quotationId: number, reason: string) {
  const [q] = await db.select().from(quotations).where(eq(quotations.id, quotationId));
  if (!q) throw new HttpError(404, "Cotação não encontrada");
  const req = await getRequest(q.requestId);
  if (req.stage >= 4) throw new HttpError(409, "Esta solicitação já foi enviada para aprovação.");
  await db
    .update(quotations)
    .set({ declinedAt: new Date(), respondedAt: null, supplierNotes: reason.slice(0, 500), enteredBy: "portal" })
    .where(eq(quotations.id, quotationId));
  await db.delete(quotationItems).where(eq(quotationItems.quotationId, quotationId));
  const [sup] = await db.select({ name: suppliers.name }).from(suppliers).where(eq(suppliers.id, q.supplierId));
  await logEvent(q.requestId, "proposta", `${sup?.name} não vai cotar`, reason, sup?.name ?? "Fornecedor");
  return syncStage(q.requestId, sup?.name ?? "Fornecedor");
}

export async function markViewed(quotationId: number) {
  await db.update(quotations).set({ viewedAt: new Date() }).where(and(eq(quotations.id, quotationId), sql`${quotations.viewedAt} is null`));
}

/* ───────────── comparativo e aprovação ───────────── */

export async function saveSelection(
  id: number,
  sel: { mode: "single" | "item" | "auto"; supplierId?: number; byItem?: Record<string, number> }
) {
  const r = await dto(id);
  if (r.stage >= 4) throw new HttpError(409, "Devolva a solicitação ao comparativo antes de mudar a escolha.");
  if (sel.mode === "auto") {
    await touch(id, { mode: null, selectedSupplierId: null });
    await db.update(items).set({ selectedQuotationId: null }).where(eq(items.requestId, id));
  } else if (sel.mode === "single") {
    const q = r.quotations.find((x) => x.supplierId === sel.supplierId && x.respondedAt && !x.declinedAt);
    if (!q) throw new HttpError(400, "Fornecedor sem proposta");
    await touch(id, { mode: "single", selectedSupplierId: q.supplierId });
    await db.update(items).set({ selectedQuotationId: null }).where(eq(items.requestId, id));
  } else {
    await touch(id, { mode: "item", selectedSupplierId: null });
    for (const it of r.items) {
      const qid = Number(sel.byItem?.[String(it.id)] ?? 0) || null;
      const ok = qid ? r.quotations.some((q) => q.id === qid && q.respondedAt && !q.declinedAt) : true;
      await db.update(items).set({ selectedQuotationId: ok ? qid : null }).where(eq(items.id, it.id));
    }
  }
  await syncStage(id, ME);
}

export async function submitForApproval(id: number, opts: { justification?: string; allowIncomplete?: boolean }) {
  let r = await dto(id);
  if (r.stage >= 4) throw new HttpError(409, "Já enviada para aprovação.");
  const settings = await getSettings();
  const cmp = compareFor(r, settings);
  const sel = cmp.selected;
  if (!sel || sel.covered === 0) throw new HttpError(400, "Ainda não há proposta para escolher.");
  if (!sel.complete && !opts.allowIncomplete) {
    const names = sel.missingItemIds.map((x) => r.items.find((i) => i.id === x)?.description).filter(Boolean).join(", ");
    throw new HttpError(422, `Há itens sem proposta escolhida: ${names}.`);
  }
  // fixa a escolha atual (recomendada ou do comprador)
  if (sel.mode === "single") {
    await touch(id, { mode: "single", selectedSupplierId: sel.perSupplier[0].supplierId });
    await db.update(items).set({ selectedQuotationId: null }).where(eq(items.requestId, id));
  } else {
    await touch(id, { mode: "item", selectedSupplierId: null });
    for (const it of r.items) await db.update(items).set({ selectedQuotationId: sel.byItem[it.id] ?? null }).where(eq(items.id, it.id));
  }
  const justification =
    opts.justification?.trim() ||
    buildJustification({ sapNumber: r.sapNumber, title: r.title, requester: r.requester, sector: r.sector, cmp, weights: settings.weights, items: r.items });
  await touch(id, {
    justification,
    referenceTotal: cmp.reference,
    negotiatedTotal: sel.total,
    saving: cmp.saving,
    submittedAt: new Date(),
    approvalStatus: "pendente",
    approvalNotes: "",
    compareOpenedAt: r.compareOpenedAt ? undefined : new Date(),
  });

  r = await dto(id);
  const xlsx = await buildComparativoXlsx(r, settings);
  await upsertDoc({
    requestId: id,
    folder: "05",
    fileName: `Comparativo_SC${r.sapNumber}.xlsx`,
    content: xlsx,
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    category: "Mapa comparativo",
    createdBy: ME,
  });
  await upsertDoc({ requestId: id, folder: "05", fileName: `Justificativa_SC${r.sapNumber}.txt`, content: justification, category: "Justificativa", createdBy: ME });
  await logEvent(id, "aprovacao", "Enviada para aprovação no SAP", `${money2(sel.total)}${cmp.saving > 0 ? ` · economia ${money2(cmp.saving)}` : ""}`, ME);
  return syncStage(id, ME);
}

export async function registerApproval(id: number, action: "aprovada" | "devolvida", notes: string, file?: File | null) {
  const r = await dto(id);
  if (!(r.submittedAt && r.approvalStatus === "pendente")) throw new HttpError(409, "Esta solicitação não está aguardando aprovação.");
  const settings = await getSettings();
  if (file && file.size) {
    await addUploadedFile({ file, scope: "REQUEST", folder: "06", requestId: id, category: "Aprovação (comprovante)" });
  }
  if (action === "devolvida") {
    await touch(id, { approvalStatus: "devolvida", approvalNotes: notes, submittedAt: null });
    await logEvent(id, "aprovacao", "Devolvida para ajuste do comparativo", notes, ME);
    return syncStage(id, ME);
  }
  const cmp = compareFor(r, settings);
  const sel = cmp.selected;
  await db.delete(orders).where(eq(orders.requestId, id));
  if (sel) {
    for (const s of sel.perSupplier) {
      await db.insert(orders).values({ requestId: id, supplierId: s.supplierId, total: s.total });
    }
  }
  await touch(id, {
    approvalStatus: "aprovada",
    approvalNotes: notes,
    approvedAt: new Date(),
    advanceStatus: r.advanceRequired ? "pendente" : null,
  });
  await upsertDoc({
    requestId: id,
    folder: "06",
    fileName: `Aprovacao_SC${r.sapNumber}.txt`,
    content: `APROVAÇÃO — SC ${r.sapNumber} · ${r.title}\nResultado: APROVADA no SAP\nRegistrada em: ${new Date().toLocaleString("pt-BR", { timeZone: process.env.APP_TZ || "America/Manaus" })}\nValor negociado: ${money2(r.negotiatedTotal)}\nEconomia: ${money2(r.saving)}\nObservações: ${notes || "—"}`,
    category: "Aprovação",
    createdBy: ME,
  });
  await logEvent(id, "aprovacao", "Aprovada no SAP", notes, ME);
  return syncStage(id, ME);
}

/* ───────────── adiantamento e pedidos ───────────── */

export async function advanceAction(id: number, action: "solicitar" | "pagar" | "reabrir", amount?: number) {
  const r = await getRequest(id);
  if (!r.advanceRequired) throw new HttpError(400, "Esta solicitação não está marcada com adiantamento.");
  if (amount !== undefined && amount >= 0) await touch(id, { advanceAmount: amount });
  if (action === "solicitar") {
    await touch(id, { advanceStatus: "solicitado" });
    await logEvent(id, "adiantamento", "Adiantamento solicitado ao financeiro", money2(amount ?? r.advanceAmount), ME);
  } else if (action === "pagar") {
    if ((amount ?? r.advanceAmount) <= 0) throw new HttpError(400, "Informe o valor do adiantamento.");
    await touch(id, { advanceStatus: "pago", advancePaidAt: new Date() });
    await logEvent(id, "adiantamento", "Adiantamento pago", money2(amount ?? r.advanceAmount), ME);
  } else {
    await touch(id, { advanceStatus: "pendente", advancePaidAt: null });
  }
  return syncStage(id, ME);
}

export async function updateOrder(orderId: number, patch: { poNumber?: string; issuedAt?: string; sent?: boolean; notes?: string }) {
  const [o] = await db.select().from(orders).where(eq(orders.id, orderId));
  if (!o) throw new HttpError(404, "Pedido não encontrado");
  const set: Partial<typeof orders.$inferInsert> = {};
  if (patch.poNumber !== undefined) set.poNumber = patch.poNumber.trim().slice(0, 40);
  if (patch.issuedAt !== undefined) set.issuedAt = patch.issuedAt || null;
  if (patch.notes !== undefined) set.notes = patch.notes.slice(0, 400);
  if (patch.sent !== undefined) set.sentAt = patch.sent ? new Date() : null;
  if (Object.keys(set).length) await db.update(orders).set(set).where(eq(orders.id, orderId));
  if (patch.poNumber && patch.poNumber.trim() !== o.poNumber) {
    const [sup] = await db.select({ name: suppliers.name }).from(suppliers).where(eq(suppliers.id, o.supplierId));
    await logEvent(o.requestId, "pedido", `Pedido ${patch.poNumber.trim()} registrado`, sup?.name ?? "", ME);
  }
  if (patch.sent) await logEvent(o.requestId, "pedido", "Pedido enviado ao fornecedor", "", ME);
}

export async function archiveRequest(id: number) {
  const r = await dto(id);
  if (r.stage !== 6) throw new HttpError(409, "Só é possível arquivar depois do pedido.");
  if (!r.orders.length || r.orders.some((o) => !o.poNumber.trim())) {
    throw new HttpError(422, "Informe o número do pedido do SAP em todos os pedidos antes de arquivar.");
  }
  const settings = await getSettings();
  const cmp = compareFor(r, settings);
  await touch(id, { archivedAt: new Date() });
  // alimenta o histórico de preços para as próximas cotações
  const sel = cmp.selected;
  if (sel) {
    await db.delete(purchaseHistory).where(eq(purchaseHistory.sapNumber, r.sapNumber));
    const rows = r.items.flatMap((it) => {
      const qid = sel.byItem[it.id];
      const q = r.quotations.find((x) => x.id === qid);
      const resp = q?.responses.find((x) => x.itemId === it.id);
      if (!q || !resp || !resp.attends) return [];
      return [
        {
          itemCode: it.code,
          description: it.description,
          category: it.category,
          unit: it.unit,
          supplierId: q.supplierId,
          supplierName: q.supplierName,
          unitPrice: resp.unitPrice,
          qty: it.qty,
          purchasedAt: new Date().toISOString().slice(0, 10),
          sapNumber: r.sapNumber,
        },
      ];
    });
    if (rows.length) await db.insert(purchaseHistory).values(rows);
  }
  await upsertDoc({
    requestId: id,
    folder: "10",
    fileName: `Encerramento_SC${r.sapNumber}.txt`,
    content: [
      `ENCERRAMENTO — SC ${r.sapNumber} · ${r.title}`,
      `Solicitante: ${r.requester || "—"} · Setor: ${r.sector || "—"}`,
      `Valor negociado: ${money2(r.negotiatedTotal)} · Economia: ${money2(r.saving)}`,
      `Pedidos: ${r.orders.map((o) => `${o.poNumber} (${o.supplierName})`).join("; ")}`,
      `Arquivada em: ${new Date().toLocaleString("pt-BR", { timeZone: process.env.APP_TZ || "America/Manaus" })}`,
    ].join("\n"),
    category: "Encerramento",
    createdBy: ME,
  });
  await logEvent(id, "arquivo", "Pasta arquivada", "", ME);
  return syncStage(id, ME);
}

/* ───────────── fornecedores ───────────── */

export interface SupplierInput {
  name: string;
  categories?: string[];
  email?: string;
  whatsapp?: string;
  contactName?: string;
  cnpj?: string;
  paymentDaysDefault?: number;
  active?: boolean;
}

export async function saveSupplier(id: number | null, input: SupplierInput) {
  const name = (input.name ?? "").trim();
  if (!name) throw new HttpError(400, "Informe o nome do fornecedor.");
  const email = (input.email ?? "").trim();
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, "E-mail inválido.");
  const values = {
    name,
    categories: (input.categories ?? []).map((c) => c.trim()).filter(Boolean),
    email,
    whatsapp: (input.whatsapp ?? "").trim(),
    contactName: (input.contactName ?? "").trim(),
    cnpj: (input.cnpj ?? "").trim(),
    paymentDaysDefault: Math.max(0, Math.round(Number(input.paymentDaysDefault ?? 28))),
    active: input.active ?? true,
  };
  if (id) {
    await db.update(suppliers).set(values).where(eq(suppliers.id, id));
    return id;
  }
  const [row] = await db.insert(suppliers).values(values).returning({ id: suppliers.id });
  return row.id;
}

export async function deleteSupplier(id: number) {
  const used = await db.select({ id: quotations.id }).from(quotations).where(eq(quotations.supplierId, id)).limit(1);
  if (used.length) {
    await db.update(suppliers).set({ active: false }).where(eq(suppliers.id, id));
    return { archived: true };
  }
  await db.delete(documents).where(and(eq(documents.scope, "SUPPLIER"), eq(documents.supplierId, id)));
  await db.delete(suppliers).where(eq(suppliers.id, id));
  return { archived: false };
}
