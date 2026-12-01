import ExcelJS from "exceljs";
import JSZip from "jszip";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { documents } from "@/db/schema";
import { compare, BASIS_LABEL, type Comparison } from "@/lib/compare";
import { dateBR, money2, slugify } from "@/lib/format";
import { FOLDERS, type RequestDTO, type SettingsDTO } from "@/lib/types";

export function compareFor(req: RequestDTO, settings: SettingsDTO): Comparison {
  return compare({
    items: req.items,
    quotations: req.quotations,
    refBudget: req.refBudget,
    histReference: req.histReference,
    mode: req.mode,
    selectedSupplierId: req.selectedSupplierId,
    weights: settings.weights,
  });
}

const BRL = '"R$" #,##0.00';
const BLUE = "FF2340B8";
const GREEN = "FFE9F6DF";

export async function buildComparativoXlsx(req: RequestDTO, settings: SettingsDTO): Promise<Buffer> {
  const cmp = compareFor(req, settings);
  const wb = new ExcelJS.Workbook();
  wb.creator = "Aprovia";
  wb.created = new Date();
  const ws = wb.addWorksheet("Comparativo", { views: [{ state: "frozen", xSplit: 3, ySplit: 4 }], pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });

  const sups = cmp.suppliers;
  const lastCol = 3 + sups.length * 2;

  ws.getCell("A1").value = `Mapa comparativo — SC ${req.sapNumber} · ${req.title}`;
  ws.getCell("A1").font = { bold: true, size: 14 };
  ws.getCell("A2").value = `Solicitante: ${req.requester || "—"}  ·  Setor: ${req.sector || "—"}  ·  Tipo: ${req.type}  ·  Data da solicitação: ${dateBR(req.requestDate)}  ·  Comprador: ${settings.buyerName}`;
  ws.getCell("A2").font = { color: { argb: "FF6B7280" } };

  // cabeçalho em duas linhas: fornecedor (mesclado) e Preço unit. / Total
  const h1 = ws.getRow(3);
  const h2 = ws.getRow(4);
  ["Item", "Qtd.", "Un."].forEach((t, i) => {
    ws.mergeCells(3, i + 1, 4, i + 1);
    const c = h1.getCell(i + 1);
    c.value = t;
  });
  sups.forEach((s, i) => {
    const col = 4 + i * 2;
    ws.mergeCells(3, col, 3, col + 1);
    h1.getCell(col).value = s.name;
    h2.getCell(col).value = "Preço unit.";
    h2.getCell(col + 1).value = "Total";
  });
  for (let c = 1; c <= lastCol; c++) {
    for (const r of [h1, h2]) {
      const cell = r.getCell(c);
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BLUE } };
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.alignment = { horizontal: c > 3 ? "center" : "left", vertical: "middle", wrapText: true };
    }
  }

  const selBy = cmp.selected?.byItem ?? {};
  cmp.rows.forEach((row, idx) => {
    const r = ws.getRow(5 + idx);
    r.getCell(1).value = row.item.code ? `${row.item.code} · ${row.item.description}` : row.item.description;
    r.getCell(2).value = row.item.qty;
    r.getCell(3).value = row.item.unit;
    sups.forEach((s, i) => {
      const col = 4 + i * 2;
      const cell = row.cells[s.quotationId];
      if (!cell) return;
      if (!cell.attends) {
        r.getCell(col).value = "não atende";
        r.getCell(col).font = { italic: true, color: { argb: "FF9CA3AF" } };
        return;
      }
      r.getCell(col).value = cell.unitPrice;
      r.getCell(col + 1).value = cell.total;
      r.getCell(col).numFmt = BRL;
      r.getCell(col + 1).numFmt = BRL;
      const chosen = selBy[row.item.id] === s.quotationId;
      if (chosen) {
        r.getCell(col).fill = r.getCell(col + 1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: GREEN } };
        r.getCell(col).font = r.getCell(col + 1).font = { bold: true };
      }
    });
  });

  let rr = 5 + cmp.rows.length;
  const line = (label: string, fn: (s: (typeof sups)[number], col: number) => void, bold = false) => {
    const row = ws.getRow(rr++);
    row.getCell(1).value = label;
    row.getCell(1).font = { bold };
    sups.forEach((s, i) => fn(s, 4 + i * 2));
    for (let c = 1; c <= lastCol; c++) row.getCell(c).border = { top: { style: "thin", color: { argb: "FFE5E7EB" } } };
  };
  line("Frete", (s, col) => {
    const c = ws.getRow(rr - 1).getCell(col);
    c.value = s.freight > 0 ? `${s.freightType} · ${money2(s.freight)}` : s.freightType;
  });
  line(
    "Total da proposta",
    (s, col) => {
      const c = ws.getRow(rr - 1).getCell(col + 1);
      c.value = s.grand;
      c.numFmt = BRL;
      c.font = { bold: true };
      if (s.best.price) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: GREEN } };
    },
    true
  );
  line("Atende (itens)", (s, col) => (ws.getRow(rr - 1).getCell(col).value = `${s.attends}/${req.items.length}`));
  line("Prazo de entrega (dias)", (s, col) => (ws.getRow(rr - 1).getCell(col).value = s.deliveryDays ?? "—"));
  line("Pagamento (dias)", (s, col) => (ws.getRow(rr - 1).getCell(col).value = s.paymentDays ?? "—"));
  line("Validade da proposta (dias)", (s, col) => (ws.getRow(rr - 1).getCell(col).value = s.validityDays ?? "—"));
  line("Nota (preço/prazo/pagamento)", (s, col) => (ws.getRow(rr - 1).getCell(col).value = s.score ?? "—"), true);
  line("Escolha", (s, col) => {
    const win = cmp.selected?.perSupplier.find((p) => p.quotationId === s.quotationId);
    const c = ws.getRow(rr - 1).getCell(col);
    c.value = win ? (cmp.selected!.mode === "single" ? "ESCOLHIDO" : `${win.itemIds.length} item(ns)`) : "";
    c.font = { bold: true, color: { argb: "FF3F7D1B" } };
  });

  rr++;
  const sel = cmp.selected;
  const put = (label: string, value: string | number, fmt?: string) => {
    const row = ws.getRow(rr++);
    row.getCell(1).value = label;
    row.getCell(1).font = { bold: true };
    const c = row.getCell(4);
    c.value = value;
    if (fmt) c.numFmt = fmt;
    c.alignment = { horizontal: "left" };
  };
  if (sel) {
    put("Valor de referência", cmp.reference, BRL);
    put("Base da referência", BASIS_LABEL[cmp.basis]);
    put("Valor negociado", sel.total, BRL);
    put("Economia (saving)", cmp.saving, BRL);
    put("Economia (%)", `${cmp.savingPct.toFixed(1).replace(".", ",")}%`);
  }

  ws.getColumn(1).width = 44;
  ws.getColumn(2).width = 8;
  ws.getColumn(3).width = 7;
  for (let c = 4; c <= lastCol; c++) ws.getColumn(c).width = 16;
  ws.getRow(3).height = 28;

  const js = wb.addWorksheet("Justificativa");
  js.getColumn(1).width = 110;
  (req.justification || "—").split("\n").forEach((l, i) => {
    const c = js.getRow(i + 1).getCell(1);
    c.value = l;
    c.alignment = { wrapText: true, vertical: "top" };
    if (i === 0) c.font = { bold: true, size: 13 };
  });

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf as ArrayBuffer);
}

export function requestSummaryText(req: RequestDTO): string {
  return [
    `SOLICITAÇÃO DE COMPRA ${req.sapNumber} — ${req.title}`,
    `Tipo: ${req.type}`,
    `Solicitante: ${req.requester || "—"} · Setor: ${req.sector || "—"}`,
    `Data da solicitação: ${dateBR(req.requestDate)}`,
    req.notes ? `Observações: ${req.notes}` : "",
    "",
    "ITENS",
    ...req.items.map((i, n) => `${n + 1}. ${i.code ? `[${i.code}] ` : ""}${i.description} — ${i.qty} ${i.unit}${i.notes ? ` (${i.notes})` : ""}`),
  ]
    .filter((l, i, a) => l !== "" || a[i - 1] !== "")
    .join("\n");
}

export function proposalText(req: RequestDTO, quotationId: number): string {
  const q = req.quotations.find((x) => x.id === quotationId);
  if (!q) return "";
  const lines = req.items.map((it) => {
    const r = q.responses.find((x) => x.itemId === it.id);
    if (!r || !r.attends) return `• ${it.description} (${it.qty} ${it.unit}): não atende${r?.notes ? ` — ${r.notes}` : ""}`;
    return `• ${it.description} (${it.qty} ${it.unit}): ${money2(r.unitPrice)}/${it.unit} = ${money2(r.unitPrice * it.qty)}${r.brand ? ` · marca ${r.brand}` : ""}${r.notes ? ` · ${r.notes}` : ""}`;
  });
  return [
    `PROPOSTA RECEBIDA — SC ${req.sapNumber} · ${req.title}`,
    `Fornecedor: ${q.supplierName}`,
    `Registrada por: ${q.enteredBy === "portal" ? "fornecedor (link de cotação)" : "comprador"}`,
    `Prazo de entrega: ${q.deliveryDays ?? "—"} dia(s)`,
    `Pagamento: ${q.paymentTerms || (q.paymentDays != null ? `${q.paymentDays} dias` : "—")}`,
    `Frete: ${q.freightType}${q.freightCost ? ` (${money2(q.freightCost)})` : ""}`,
    `Validade: ${q.validityDays ?? "—"} dia(s)`,
    q.supplierNotes ? `Observações: ${q.supplierNotes}` : "",
    "",
    ...lines,
  ]
    .filter((l, i, a) => l !== "" || a[i - 1] !== "")
    .join("\n");
}

export async function zipDossier(req: RequestDTO): Promise<{ buffer: Buffer; name: string }> {
  const rows = await db.select().from(documents).where(eq(documents.requestId, req.id));
  const zip = new JSZip();
  const root = `SC_${req.sapNumber}_${slugify(req.title) || "solicitacao"}`;
  const used = new Set<string>();
  for (const d of rows) {
    const folder = FOLDERS.find((f) => f.code === d.folder)?.name.replace(" · ", " - ") ?? "99 - Outros";
    let name = d.fileName;
    let path = `${root}/${folder}/${name}`;
    let n = 1;
    while (used.has(path)) {
      const dot = name.lastIndexOf(".");
      const alt = dot > 0 ? `${name.slice(0, dot)} (${++n})${name.slice(dot)}` : `${name} (${++n})`;
      path = `${root}/${folder}/${alt}`;
    }
    used.add(path);
    zip.file(path, d.data);
  }
  if (!rows.length) zip.file(`${root}/LEIA-ME.txt`, "Pasta ainda sem arquivos.");
  const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  return { buffer, name: `${root}.zip` };
}
