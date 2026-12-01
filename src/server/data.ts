import { and, desc, eq, inArray, sql } from "drizzle-orm";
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
import { suggestSuppliers } from "@/lib/intelligence";
import type {
  CompanyDocDTO,
  EventDTO,
  ItemDTO,
  OrderDTO,
  QuotationDTO,
  RequestDTO,
  SupplierDTO,
} from "@/lib/types";

const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);

export const docMeta = {
  id: documents.id,
  scope: documents.scope,
  folder: documents.folder,
  requestId: documents.requestId,
  supplierId: documents.supplierId,
  quotationId: documents.quotationId,
  category: documents.category,
  fileName: documents.fileName,
  size: documents.size,
  expiresAt: documents.expiresAt,
  origin: documents.origin,
  createdBy: documents.createdBy,
  createdAt: documents.createdAt,
};

export async function loadRequests(onlyId?: number): Promise<RequestDTO[]> {
  const reqRows = await (onlyId ? db.select().from(requests).where(eq(requests.id, onlyId)) : db.select().from(requests));
  if (!reqRows.length) return [];
  const ids = reqRows.map((r) => r.id);

  const [itemRows, quoteRows, orderRows, docRows, supRows, histRows, lastEv] = await Promise.all([
    db.select().from(items).where(inArray(items.requestId, ids)).orderBy(items.line),
    db.select().from(quotations).where(inArray(quotations.requestId, ids)),
    db.select().from(orders).where(inArray(orders.requestId, ids)),
    db.select(docMeta).from(documents).where(inArray(documents.requestId, ids)),
    db.select().from(suppliers),
    db.select().from(purchaseHistory),
    db
      .select({ requestId: events.requestId, last: sql<Date>`max(${events.createdAt})` })
      .from(events)
      .where(inArray(events.requestId, ids))
      .groupBy(events.requestId),
  ]);

  const qIds = quoteRows.map((q) => q.id);
  const qiRows = qIds.length ? await db.select().from(quotationItems).where(inArray(quotationItems.quotationId, qIds)) : [];
  const supById = new Map(supRows.map((s) => [s.id, s]));
  const lastBy = new Map(lastEv.map((e) => [e.requestId, e.last]));

  const history = histRows.map((h) => ({
    itemCode: h.itemCode,
    description: h.description,
    unitPrice: h.unitPrice,
    supplierId: h.supplierId,
    supplierName: h.supplierName,
    purchasedAt: h.purchasedAt,
  }));

  return reqRows.map((r) => {
    const its: ItemDTO[] = itemRows
      .filter((i) => i.requestId === r.id)
      .map((i) => ({
        id: i.id,
        line: i.line,
        code: i.code,
        description: i.description,
        qty: i.qty,
        unit: i.unit,
        notes: i.notes,
        category: i.category,
        estUnitPrice: i.estUnitPrice,
        lastPrice: i.lastPrice,
        lastSupplier: i.lastSupplier,
        selectedQuotationId: i.selectedQuotationId,
      }));

    const quos: QuotationDTO[] = quoteRows
      .filter((q) => q.requestId === r.id)
      .map((q) => ({
        id: q.id,
        supplierId: q.supplierId,
        supplierName: supById.get(q.supplierId)?.name ?? `Fornecedor #${q.supplierId}`,
        token: q.token,
        sendEmail: q.sendEmail,
        sendWhatsapp: q.sendWhatsapp,
        emailStatus: q.emailStatus,
        emailError: q.emailError,
        emailSentAt: iso(q.emailSentAt),
        whatsappStatus: q.whatsappStatus,
        whatsappError: q.whatsappError,
        whatsappSentAt: iso(q.whatsappSentAt),
        viewedAt: iso(q.viewedAt),
        respondedAt: iso(q.respondedAt),
        declinedAt: iso(q.declinedAt),
        remindedAt: iso(q.remindedAt),
        reminderCount: q.reminderCount,
        deadline: q.deadline,
        note: q.note,
        deliveryDays: q.deliveryDays,
        paymentDays: q.paymentDays,
        paymentTerms: q.paymentTerms,
        freightType: q.freightType,
        freightCost: q.freightCost,
        validityDays: q.validityDays,
        supplierNotes: q.supplierNotes,
        enteredBy: q.enteredBy,
        responses: qiRows
          .filter((x) => x.quotationId === q.id)
          .map((x) => ({ itemId: x.itemId, attends: x.attends, unitPrice: x.unitPrice, brand: x.brand, notes: x.notes })),
        files: docRows
          .filter((d) => d.quotationId === q.id && d.folder === "04" && d.origin !== "auto")
          .map((d) => ({ id: d.id, fileName: d.fileName, category: d.category, size: d.size })),
      }));

    const ords: OrderDTO[] = orderRows
      .filter((o) => o.requestId === r.id)
      .map((o) => ({
        id: o.id,
        supplierId: o.supplierId,
        supplierName: supById.get(o.supplierId)?.name ?? `Fornecedor #${o.supplierId}`,
        poNumber: o.poNumber,
        total: o.total,
        issuedAt: o.issuedAt,
        sentAt: iso(o.sentAt),
        notes: o.notes,
      }));

    const docCounts: Record<string, number> = {};
    for (const d of docRows) if (d.requestId === r.id && d.folder) docCounts[d.folder] = (docCounts[d.folder] ?? 0) + 1;

    const histRef = its.length && its.every((i) => i.estUnitPrice > 0) ? its.reduce((a, i) => a + i.estUnitPrice * i.qty, 0) : 0;

    return {
      id: r.id,
      sapNumber: r.sapNumber,
      sapDocEntry: r.sapDocEntry,
      title: r.title,
      type: r.type,
      requester: r.requester,
      sector: r.sector,
      requestDate: r.requestDate,
      notes: r.notes,
      stage: r.stage,
      refBudget: r.refBudget,
      deadline: r.deadline,
      quotationSentAt: iso(r.quotationSentAt),
      compareOpenedAt: iso(r.compareOpenedAt),
      mode: (r.mode as "single" | "item" | null) ?? null,
      selectedSupplierId: r.selectedSupplierId,
      justification: r.justification,
      submittedAt: iso(r.submittedAt),
      approvalStatus: r.approvalStatus,
      approvalNotes: r.approvalNotes,
      approvedAt: iso(r.approvedAt),
      advanceRequired: r.advanceRequired,
      advanceAmount: r.advanceAmount,
      advanceStatus: r.advanceStatus,
      advancePaidAt: iso(r.advancePaidAt),
      referenceTotal: r.referenceTotal,
      negotiatedTotal: r.negotiatedTotal,
      saving: r.saving,
      archivedAt: iso(r.archivedAt),
      createdAt: r.createdAt.toISOString(),
      items: its,
      quotations: quos,
      orders: ords,
      docCounts,
      suggested: r.stage <= 2 && its.length ? suggestSuppliers(its, history, supRows).slice(0, 6) : [],
      histReference: Math.round(histRef * 100) / 100,
      lastActivityAt: iso(lastBy.get(r.id) ?? r.createdAt),
    };
  });
}

export async function loadSuppliers(): Promise<SupplierDTO[]> {
  const [sups, docs, quos, ords] = await Promise.all([
    db.select().from(suppliers).orderBy(suppliers.name),
    db.select(docMeta).from(documents).where(eq(documents.scope, "SUPPLIER")),
    db
      .select({ supplierId: quotations.supplierId, responded: quotations.respondedAt, declined: quotations.declinedAt, sent: quotations.emailStatus, ws: quotations.whatsappStatus })
      .from(quotations),
    db.select({ supplierId: orders.supplierId }).from(orders),
  ]);
  return sups.map((s) => {
    const mine = quos.filter((q) => q.supplierId === s.id && (q.sent || q.ws));
    return {
      id: s.id,
      name: s.name,
      categories: s.categories,
      email: s.email,
      whatsapp: s.whatsapp,
      contactName: s.contactName,
      cnpj: s.cnpj,
      paymentDaysDefault: s.paymentDaysDefault,
      active: s.active,
      docs: docs
        .filter((d) => d.supplierId === s.id)
        .map((d) => ({ id: d.id, category: d.category, fileName: d.fileName, expiresAt: d.expiresAt })),
      invited: mine.length,
      responded: mine.filter((q) => q.responded && !q.declined).length,
      won: ords.filter((o) => o.supplierId === s.id).length,
    };
  });
}

export async function loadCompanyDocs(): Promise<CompanyDocDTO[]> {
  const rows = await db
    .select(docMeta)
    .from(documents)
    .where(inArray(documents.scope, ["COMPANY", "TEMPLATE"]))
    .orderBy(desc(documents.createdAt));
  return rows.map((d) => ({
    id: d.id,
    scope: d.scope,
    category: d.category,
    fileName: d.fileName,
    size: d.size,
    expiresAt: d.expiresAt,
    createdAt: d.createdAt.toISOString(),
  }));
}

export async function loadEvents(limit = 40, requestId?: number): Promise<EventDTO[]> {
  const rows = await db
    .select({ e: events, sap: requests.sapNumber })
    .from(events)
    .innerJoin(requests, eq(requests.id, events.requestId))
    .where(requestId ? eq(events.requestId, requestId) : undefined)
    .orderBy(desc(events.createdAt), desc(events.id))
    .limit(limit);
  return rows.map(({ e, sap }) => ({
    id: e.id,
    requestId: e.requestId,
    sapNumber: sap,
    type: e.type,
    title: e.title,
    detail: e.detail,
    actor: e.actor,
    createdAt: e.createdAt.toISOString(),
  }));
}

export async function listRequestDocs(requestId: number) {
  const rows = await db
    .select(docMeta)
    .from(documents)
    .where(and(eq(documents.requestId, requestId)))
    .orderBy(documents.folder, desc(documents.createdAt));
  return rows.map((d) => ({
    id: d.id,
    folder: d.folder,
    category: d.category,
    fileName: d.fileName,
    size: d.size,
    origin: d.origin,
    createdBy: d.createdBy,
    createdAt: d.createdAt.toISOString(),
    quotationId: d.quotationId,
  }));
}
