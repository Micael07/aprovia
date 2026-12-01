import type { ItemDTO, QuotationDTO } from "./types";
import { money } from "./format";

export interface Weights {
  price: number;
  delivery: number;
  payment: number;
}

export interface SupplierCol {
  quotationId: number;
  supplierId: number;
  name: string;
  attends: number;
  itemsTotal: number;
  freight: number;
  grand: number;
  full: boolean;
  deliveryDays: number | null;
  paymentDays: number | null;
  paymentTerms: string;
  freightType: string;
  validityDays: number | null;
  score: number | null;
  rank: number | null;
  best: { price: boolean; delivery: boolean; payment: boolean };
}

export interface CmpCell {
  attends: boolean;
  unitPrice: number;
  total: number;
  brand: string;
  notes: string;
  best: boolean;
}

export interface CmpRow {
  item: ItemDTO;
  cells: Record<number, CmpCell | undefined>;
  bestQuotationId: number | null;
}

export interface SelectionSupplier {
  quotationId: number;
  supplierId: number;
  name: string;
  itemIds: number[];
  itemsTotal: number;
  freight: number;
  total: number;
}

export interface Selection {
  mode: "single" | "item";
  byItem: Record<number, number>; // itemId -> quotationId
  itemsTotal: number;
  freight: number;
  total: number;
  covered: number;
  complete: boolean;
  missingItemIds: number[];
  perSupplier: SelectionSupplier[];
}

export type Basis = "orcamento" | "historico" | "maior" | "nenhum";

export interface Comparison {
  suppliers: SupplierCol[];
  rows: CmpRow[];
  single: { quotationId: number; selection: Selection } | null;
  split: Selection | null;
  recommended: Selection | null;
  recommendedReason: string;
  selected: Selection | null;
  selectedIsRecommended: boolean;
  reference: number;
  basis: Basis;
  saving: number;
  savingPct: number;
  insight: string | null;
  respondedCount: number;
  invitedCount: number;
  pendingCount: number;
}

export interface CompareInput {
  items: ItemDTO[];
  quotations: QuotationDTO[];
  refBudget: number;
  histReference: number;
  mode: "single" | "item" | null;
  selectedSupplierId: number | null;
  weights: Weights;
}

export const isResponded = (q: QuotationDTO) => !!q.respondedAt && !q.declinedAt;

function respFor(q: QuotationDTO, itemId: number) {
  return q.responses.find((r) => r.itemId === itemId);
}

function lineTotal(unitPrice: number, qty: number) {
  return Math.round(unitPrice * qty * 100) / 100;
}

export function normalizeWeights(w: Weights): Weights {
  const sum = w.price + w.delivery + w.payment;
  if (sum <= 0) return { price: 0.5, delivery: 0.3, payment: 0.2 };
  return { price: w.price / sum, delivery: w.delivery / sum, payment: w.payment / sum };
}

function buildSelection(
  mode: "single" | "item",
  byItem: Record<number, number>,
  input: CompareInput,
  cols: Map<number, SupplierCol>
): Selection {
  const per = new Map<number, SelectionSupplier>();
  let itemsTotal = 0;
  let covered = 0;
  const missing: number[] = [];
  for (const item of input.items) {
    const qid = byItem[item.id];
    const q = qid ? input.quotations.find((x) => x.id === qid) : undefined;
    const r = q ? respFor(q, item.id) : undefined;
    if (!q || !r || !r.attends || r.unitPrice <= 0) {
      missing.push(item.id);
      continue;
    }
    covered++;
    const t = lineTotal(r.unitPrice, item.qty);
    itemsTotal += t;
    const cur = per.get(q.id) ?? {
      quotationId: q.id,
      supplierId: q.supplierId,
      name: cols.get(q.id)?.name ?? q.supplierName,
      itemIds: [],
      itemsTotal: 0,
      freight: q.freightCost || 0,
      total: 0,
    };
    cur.itemIds.push(item.id);
    cur.itemsTotal += t;
    per.set(q.id, cur);
  }
  const perSupplier = [...per.values()].map((p) => ({ ...p, total: p.itemsTotal + p.freight }));
  const freight = perSupplier.reduce((a, p) => a + p.freight, 0);
  itemsTotal = Math.round(itemsTotal * 100) / 100;
  return {
    mode,
    byItem,
    itemsTotal,
    freight,
    total: Math.round((itemsTotal + freight) * 100) / 100,
    covered,
    complete: input.items.length > 0 && missing.length === 0,
    missingItemIds: missing,
    perSupplier,
  };
}

export function compare(input: CompareInput): Comparison {
  const { items, quotations } = input;
  const w = normalizeWeights(input.weights);
  const responded = quotations.filter(isResponded);

  // colunas por fornecedor
  const colsArr: SupplierCol[] = responded.map((q) => {
    let attends = 0;
    let itemsTotal = 0;
    for (const it of items) {
      const r = respFor(q, it.id);
      if (r && r.attends && r.unitPrice > 0) {
        attends++;
        itemsTotal += lineTotal(r.unitPrice, it.qty);
      }
    }
    return {
      quotationId: q.id,
      supplierId: q.supplierId,
      name: q.supplierName,
      attends,
      itemsTotal: Math.round(itemsTotal * 100) / 100,
      freight: q.freightCost || 0,
      grand: Math.round((itemsTotal + (q.freightCost || 0)) * 100) / 100,
      full: items.length > 0 && attends === items.length,
      deliveryDays: q.deliveryDays,
      paymentDays: q.paymentDays,
      paymentTerms: q.paymentTerms,
      freightType: q.freightType,
      validityDays: q.validityDays,
      score: null,
      rank: null,
      best: { price: false, delivery: false, payment: false },
    };
  });
  const cols = new Map(colsArr.map((c) => [c.quotationId, c]));

  // pontuação entre quem atende todos os itens (comparação justa)
  const full = colsArr.filter((c) => c.full && c.grand > 0);
  if (full.length) {
    const minPrice = Math.min(...full.map((c) => c.grand));
    const dels = full.map((c) => c.deliveryDays).filter((d): d is number => d != null);
    const minDel = dels.length ? Math.max(1, Math.min(...dels)) : 1;
    const pays = full.map((c) => c.paymentDays).filter((d): d is number => d != null);
    const maxPay = pays.length ? Math.max(...pays) : 0;
    for (const c of full) {
      const pPrice = minPrice / c.grand;
      const pDel = c.deliveryDays == null ? 0.5 : minDel / Math.max(1, c.deliveryDays);
      const pPay = c.paymentDays == null ? 0.5 : maxPay > 0 ? c.paymentDays / maxPay : 1;
      c.score = Math.round((w.price * pPrice + w.delivery * pDel + w.payment * pPay) * 100);
      c.best.price = c.grand === minPrice;
      c.best.delivery = c.deliveryDays != null && Math.max(1, c.deliveryDays) === minDel;
      c.best.payment = c.paymentDays != null && maxPay > 0 && c.paymentDays === maxPay;
    }
    [...full]
      .sort((a, b) => (b.score! - a.score!) || a.grand - b.grand)
      .forEach((c, i) => (c.rank = i + 1));
  }

  // linhas por item
  const rows: CmpRow[] = items.map((item) => {
    const cells: Record<number, CmpCell | undefined> = {};
    let best: { qid: number; total: number; del: number; score: number } | null = null;
    for (const q of responded) {
      const r = respFor(q, item.id);
      if (!r) continue;
      const ok = r.attends && r.unitPrice > 0;
      const total = ok ? lineTotal(r.unitPrice, item.qty) : 0;
      cells[q.id] = { attends: ok, unitPrice: ok ? r.unitPrice : 0, total, brand: r.brand, notes: r.notes, best: false };
      if (ok) {
        const del = q.deliveryDays ?? 999;
        const sc = cols.get(q.id)?.score ?? 0;
        if (
          !best ||
          total < best.total ||
          (total === best.total && (del < best.del || (del === best.del && sc > best.score)))
        ) {
          best = { qid: q.id, total, del, score: sc };
        }
      }
    }
    if (best) cells[best.qid]!.best = true;
    return { item, cells, bestQuotationId: best?.qid ?? null };
  });

  // seleção "por item" (menor preço por item)
  const bestByItem: Record<number, number> = {};
  for (const r of rows) if (r.bestQuotationId) bestByItem[r.item.id] = r.bestQuotationId;
  const split = responded.length ? buildSelection("item", bestByItem, input, cols) : null;

  // melhor fornecedor único
  let single: Comparison["single"] = null;
  const ranked = full.filter((c) => c.rank != null).sort((a, b) => a.rank! - b.rank!);
  if (ranked.length) {
    const q = ranked[0];
    const byItem: Record<number, number> = {};
    for (const it of items) byItem[it.id] = q.quotationId;
    single = { quotationId: q.quotationId, selection: buildSelection("single", byItem, input, cols) };
  }

  // recomendação
  let recommended: Selection | null = null;
  let reason = "";
  let insight: string | null = null;
  if (single) {
    recommended = single.selection;
    const c = cols.get(single.quotationId)!;
    reason =
      full.length > 1
        ? `${c.name}: melhor combinação de preço, prazo e pagamento entre os ${full.length} que atendem todos os itens.`
        : `${c.name} é o único que atende todos os itens.`;
    if (split && split.complete && split.perSupplier.length > 1 && split.total < single.selection.total) {
      const diff = single.selection.total - split.total;
      const pct = (diff / single.selection.total) * 100;
      if (pct >= 2) {
        insight = `Dividir os itens entre ${split.perSupplier.length} fornecedores custaria ${money(diff)} a menos (${pct.toFixed(1).replace(".", ",")}%), mas exige ${split.perSupplier.length} pedidos.`;
      }
    }
  } else if (split && split.covered > 0) {
    recommended = split;
    reason = split.complete
      ? "Nenhum fornecedor atende todos os itens: menor preço por item, dividido entre fornecedores."
      : "Nenhum fornecedor atende todos os itens e há itens sem proposta.";
  }

  // seleção efetiva: a salva pelo comprador, senão a recomendada
  let selected: Selection | null = recommended;
  let selectedIsRecommended = true;
  if (input.mode === "single" && input.selectedSupplierId != null) {
    const q = responded.find((x) => x.supplierId === input.selectedSupplierId);
    if (q) {
      const byItem: Record<number, number> = {};
      for (const it of items) {
        const r = respFor(q, it.id);
        if (r && r.attends && r.unitPrice > 0) byItem[it.id] = q.id;
      }
      selected = buildSelection("single", byItem, input, cols);
      selectedIsRecommended = recommended?.mode === "single" && single?.quotationId === q.id;
    }
  } else if (input.mode === "item") {
    const byItem: Record<number, number> = { ...(recommended?.mode === "item" ? recommended.byItem : bestByItem) };
    let touched = false;
    for (const it of items) {
      if (it.selectedQuotationId && responded.some((q) => q.id === it.selectedQuotationId)) {
        byItem[it.id] = it.selectedQuotationId;
        touched = true;
      }
    }
    selected = buildSelection("item", byItem, input, cols);
    selectedIsRecommended = !touched && recommended?.mode === "item";
  }

  // referência e saving
  let reference = 0;
  let basis: Basis = "nenhum";
  if (input.refBudget > 0) {
    reference = input.refBudget;
    basis = "orcamento";
  } else if (input.histReference > 0) {
    reference = input.histReference;
    basis = "historico";
  } else if (full.length > 1) {
    reference = Math.max(...full.map((c) => c.grand));
    basis = "maior";
  }
  let saving = 0;
  if (selected && selected.complete && reference > selected.total) saving = Math.round((reference - selected.total) * 100) / 100;
  const savingPct = reference > 0 && saving > 0 ? (saving / reference) * 100 : 0;

  return {
    suppliers: colsArr,
    rows,
    single,
    split,
    recommended,
    recommendedReason: reason,
    selected,
    selectedIsRecommended,
    reference,
    basis,
    saving,
    savingPct,
    insight,
    respondedCount: responded.length,
    invitedCount: quotations.length,
    pendingCount: quotations.filter((q) => !q.respondedAt && !q.declinedAt).length,
  };
}

export const BASIS_LABEL: Record<Basis, string> = {
  orcamento: "orçamento de referência informado",
  historico: "preço da última compra (histórico)",
  maior: "maior proposta recebida",
  nenhum: "sem referência",
};

export function buildJustification(args: {
  sapNumber: string;
  title: string;
  requester: string;
  sector: string;
  cmp: Comparison;
  weights: Weights;
  items: ItemDTO[];
}): string {
  const { cmp, items } = args;
  const sel = cmp.selected;
  if (!sel || sel.covered === 0) return "";
  const w = normalizeWeights(args.weights);
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const lines: string[] = [];
  lines.push(`JUSTIFICATIVA DE COMPRA — SC ${args.sapNumber} · ${args.title}`);
  lines.push(
    `Solicitante: ${args.requester || "—"} · Setor: ${args.sector || "—"}`
  );
  lines.push("");
  lines.push(
    `Foram consultados ${cmp.invitedCount} fornecedor(es); ${cmp.respondedCount} apresentaram proposta${
      cmp.pendingCount ? ` (${cmp.pendingCount} sem resposta no prazo)` : ""
    }.`
  );
  lines.push(
    `Critério de escolha: menor custo total (peso ${pct(w.price)}), menor prazo de entrega (${pct(w.delivery)}) e melhor prazo de pagamento (${pct(w.payment)}), considerando apenas propostas que atendem todos os itens.`
  );
  lines.push("");
  if (sel.mode === "single" && sel.perSupplier[0]) {
    const s = sel.perSupplier[0];
    const c = cmp.suppliers.find((x) => x.quotationId === s.quotationId);
    lines.push(
      `Fornecedor escolhido: ${s.name} — ${money(sel.total, 2)}${
        c?.deliveryDays != null ? `, entrega em ${c.deliveryDays} dia(s)` : ""
      }${c?.paymentDays != null ? `, pagamento em ${c.paymentDays} dia(s)` : ""}${
        c ? `, frete ${c.freightType}${c.freight ? ` (${money(c.freight, 2)})` : ""}` : ""
      }.`
    );
  } else {
    lines.push("Compra dividida entre fornecedores, com o menor preço por item:");
    for (const s of sel.perSupplier) {
      const names = s.itemIds
        .map((id) => items.find((i) => i.id === id)?.description)
        .filter(Boolean)
        .join(", ");
      lines.push(`• ${s.name} — ${money(s.total, 2)}: ${names}`);
    }
    if (sel.missingItemIds.length) {
      lines.push(
        `Atenção: sem proposta para ${sel.missingItemIds
          .map((id) => items.find((i) => i.id === id)?.description)
          .filter(Boolean)
          .join(", ")}.`
      );
    }
  }
  lines.push("");
  lines.push("Propostas recebidas:");
  const order = [...cmp.suppliers].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || a.grand - b.grand);
  for (const c of order) {
    lines.push(
      `• ${c.name}: ${money(c.grand, 2)} (${c.attends}/${items.length} itens)${
        c.deliveryDays != null ? ` · entrega ${c.deliveryDays} d` : ""
      }${c.paymentDays != null ? ` · pagamento ${c.paymentDays} d` : ""}${c.score != null ? ` · nota ${c.score}` : ""}`
    );
  }
  if (cmp.reference > 0) {
    lines.push("");
    lines.push(
      `Valor de referência: ${money(cmp.reference, 2)} (${BASIS_LABEL[cmp.basis]}). Valor negociado: ${money(sel.total, 2)}.${
        cmp.saving > 0 ? ` Economia de ${money(cmp.saving, 2)} (${cmp.savingPct.toFixed(1).replace(".", ",")}%).` : ""
      }`
    );
  }
  return lines.join("\n");
}
