import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { documents, items, quotationItems, quotations, requests, suppliers } from "@/db/schema";
import { handle } from "@/server/http";
import { declineQuotation, HttpError, markViewed, saveResponse, type ResponsePayload } from "@/server/service";
import { getSettings } from "@/server/config";
import { isPastDeadline } from "@/lib/format";
import { docMeta } from "@/server/data";

type Ctx = { params: Promise<{ token: string }> };

async function lookup(token: string) {
  const [q] = await db.select().from(quotations).where(eq(quotations.token, token));
  if (!q) throw new HttpError(404, "Link inválido ou expirado.");
  const [r] = await db.select().from(requests).where(eq(requests.id, q.requestId));
  return { q, r };
}

function closedReason(q: typeof quotations.$inferSelect, r: typeof requests.$inferSelect): string | null {
  if (r.stage >= 4) return "Esta cotação já foi encerrada.";
  if (isPastDeadline(q.deadline ?? r.deadline)) return "O prazo para responder terminou. Se ainda quiser participar, fale com o comprador.";
  return null;
}

// Só o necessário para cotar: nada de orçamento de referência nem de outros fornecedores
export const GET = handle(async (_req: Request, ctx: Ctx) => {
  const { token } = await ctx.params;
  const { q, r } = await lookup(token);
  const [sup] = await db.select().from(suppliers).where(eq(suppliers.id, q.supplierId));
  const settings = await getSettings();
  await markViewed(q.id);
  const its = await db.select().from(items).where(eq(items.requestId, r.id)).orderBy(items.line);
  const mine = await db.select().from(quotationItems).where(eq(quotationItems.quotationId, q.id));
  const files = q.attachmentIds.length ? await db.select(docMeta).from(documents).where(inArray(documents.id, q.attachmentIds)) : [];
  return {
    company: settings.companyName,
    buyer: settings.buyerName,
    supplier: sup?.name ?? "",
    contact: sup?.contactName ?? "",
    sc: r.sapNumber,
    title: r.title,
    type: r.type,
    deadline: q.deadline ?? r.deadline,
    note: q.note,
    closed: closedReason(q, r),
    declined: !!q.declinedAt,
    responded: !!q.respondedAt,
    items: its.map((i) => ({ id: i.id, description: i.description, code: i.code, qty: i.qty, unit: i.unit, notes: i.notes })),
    files: files.map((f) => ({ id: f.id, name: f.fileName, size: f.size })),
    previous: q.respondedAt
      ? {
          deliveryDays: q.deliveryDays,
          paymentDays: q.paymentDays,
          freightType: q.freightType,
          freightCost: q.freightCost,
          validityDays: q.validityDays,
          supplierNotes: q.supplierNotes,
          items: mine.map((m) => ({ itemId: m.itemId, attends: m.attends, unitPrice: m.unitPrice, brand: m.brand, notes: m.notes })),
        }
      : null,
    defaultPaymentDays: sup?.paymentDaysDefault ?? 28,
  };
});

export const POST = handle(async (req: Request, ctx: Ctx) => {
  const { token } = await ctx.params;
  const { q, r } = await lookup(token);
  const reason = closedReason(q, r);
  if (reason) throw new HttpError(409, reason);
  const ct = req.headers.get("content-type") || "";
  if (ct.includes("application/json")) {
    const b = (await req.json()) as { decline?: boolean; reason?: string };
    if (b.decline) {
      await declineQuotation(q.id, String(b.reason ?? ""));
      return { ok: true };
    }
    throw new HttpError(400, "Requisição inválida");
  }
  const form = await req.formData();
  const payload = JSON.parse(String(form.get("payload") ?? "{}")) as ResponsePayload;
  const files = form.getAll("files").filter((f): f is File => f instanceof File).slice(0, 5);
  await saveResponse(q.id, payload, files, "portal", new URL(req.url).origin);
  return { ok: true };
});
