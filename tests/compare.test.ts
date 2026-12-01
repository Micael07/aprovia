import test from "node:test";
import assert from "node:assert/strict";
import { compare, buildJustification, type CompareInput } from "../src/lib/compare";
import { parseItemsText, parseRequestRefs } from "../src/lib/parse-items";
import { parseNumberBR } from "../src/lib/format";
import { normalizePhoneBR } from "../src/lib/phone";
import { classifyItemCategory } from "../src/lib/intelligence";
import type { ItemDTO, QuotationDTO } from "../src/lib/types";

const item = (id: number, description: string, qty: number): ItemDTO => ({
  id, line: id, code: "", description, qty, unit: "un", notes: "", category: "Geral",
  estUnitPrice: 0, lastPrice: null, lastSupplier: null, selectedQuotationId: null,
});

const quote = (id: number, supplierId: number, name: string, over: Partial<QuotationDTO>, prices: Record<number, number | null>): QuotationDTO => ({
  id, supplierId, supplierName: name, token: `t${id}`, sendEmail: true, sendWhatsapp: true,
  emailStatus: null, emailError: null, emailSentAt: null, whatsappStatus: null, whatsappError: null, whatsappSentAt: null,
  viewedAt: null, respondedAt: new Date().toISOString(), declinedAt: null, remindedAt: null, reminderCount: 0,
  deadline: null, note: "", deliveryDays: 10, paymentDays: 28, paymentTerms: "", freightType: "CIF", freightCost: 0,
  validityDays: 15, supplierNotes: "", enteredBy: "portal", files: [],
  responses: Object.entries(prices).map(([itemId, p]) => ({ itemId: Number(itemId), attends: p != null, unitPrice: p ?? 0, brand: "", notes: "" })),
  ...over,
});

const weights = { price: 50, delivery: 30, payment: 20 };

test("cadeiras: escolhe o fornecedor com melhor nota e calcula saving sobre o orçamento", () => {
  // mesmos números do modelo Aprovia (total / 30 cadeiras)
  const items = [item(1, "Cadeira ergonômica", 30)];
  const quotations = [
    quote(1, 1, "Conforto Pro", { deliveryDays: 15, paymentDays: 30 }, { 1: 33400 / 30 }),
    quote(2, 2, "Alfa Suprimentos", { deliveryDays: 8, paymentDays: 28 }, { 1: 35200 / 30 }),
    quote(3, 3, "Prime Office", { deliveryDays: 10, paymentDays: 45 }, { 1: 34900 / 30 }),
  ];
  const c = compare({ items, quotations, refBudget: 36000, histReference: 0, mode: null, selectedSupplierId: null, weights });
  assert.equal(c.respondedCount, 3);
  assert.equal(c.recommended?.mode, "single");
  assert.equal(c.basis, "orcamento");
  const winner = c.suppliers.find((s) => s.rank === 1)!;
  assert.ok(c.suppliers.every((s) => s.score != null));
  // saving = referência - total do vencedor
  assert.equal(c.selected!.total, winner.grand);
  assert.equal(c.saving, Math.round((36000 - winner.grand) * 100) / 100);
  assert.ok(c.saving > 0);
});

test("fornecedor que não atende todos os itens não entra no ranking único", () => {
  const items = [item(1, "A", 10), item(2, "B", 5)];
  const quotations = [
    quote(1, 1, "Barato parcial", {}, { 1: 1, 2: null }),
    quote(2, 2, "Completo", {}, { 1: 5, 2: 5 }),
  ];
  const c = compare({ items, quotations, refBudget: 0, histReference: 0, mode: null, selectedSupplierId: null, weights });
  assert.equal(c.suppliers.find((s) => s.supplierId === 1)!.rank, null);
  assert.equal(c.suppliers.find((s) => s.supplierId === 2)!.rank, 1);
  assert.equal(c.recommended!.perSupplier[0].supplierId, 2);
  // dividir sairia mais barato -> insight
  assert.equal(c.split!.total, 10 * 1 + 5 * 5);
  assert.ok(c.insight && c.insight.includes("2 fornecedores"));
});

test("sem ninguém completo: recomenda divisão por item", () => {
  const items = [item(1, "A", 1), item(2, "B", 1)];
  const quotations = [
    quote(1, 1, "X", {}, { 1: 10, 2: null }),
    quote(2, 2, "Y", {}, { 1: null, 2: 20 }),
  ];
  const c = compare({ items, quotations, refBudget: 0, histReference: 0, mode: null, selectedSupplierId: null, weights });
  assert.equal(c.recommended!.mode, "item");
  assert.equal(c.recommended!.complete, true);
  assert.equal(c.recommended!.total, 30);
});

test("frete entra no custo total e muda o vencedor", () => {
  const items = [item(1, "A", 100)];
  const quotations = [
    quote(1, 1, "Barato com frete", { freightType: "FOB", freightCost: 500 }, { 1: 10 }), // 1500
    quote(2, 2, "Sem frete", { freightCost: 0 }, { 1: 12 }), // 1200
  ];
  const c = compare({ items, quotations, refBudget: 0, histReference: 0, mode: null, selectedSupplierId: null, weights: { price: 100, delivery: 0, payment: 0 } });
  assert.equal(c.recommended!.perSupplier[0].supplierId, 2);
});

test("seleção salva pelo comprador prevalece sobre a recomendação", () => {
  const items = [item(1, "A", 1)];
  const quotations = [quote(1, 1, "X", {}, { 1: 10 }), quote(2, 2, "Y", { deliveryDays: 2 }, { 1: 11 })];
  const c = compare({ items, quotations, refBudget: 0, histReference: 0, mode: "single", selectedSupplierId: 2, weights });
  assert.equal(c.selected!.perSupplier[0].supplierId, 2);
});

test("respostas pendentes e recusadas não entram", () => {
  const items = [item(1, "A", 1)];
  const quotations = [
    quote(1, 1, "X", {}, { 1: 10 }),
    quote(2, 2, "Pendente", { respondedAt: null }, {}),
    quote(3, 3, "Recusou", { declinedAt: new Date().toISOString() }, {}),
  ];
  const c = compare({ items, quotations, refBudget: 0, histReference: 0, mode: null, selectedSupplierId: null, weights });
  assert.equal(c.respondedCount, 1);
  assert.equal(c.pendingCount, 1);
  assert.equal(c.suppliers.length, 1);
});

test("justificativa menciona fornecedor, economia e referência", () => {
  const items = [item(1, "Cadeira", 30)];
  const quotations = [quote(1, 1, "Conforto Pro", {}, { 1: 1000 }), quote(2, 2, "Alfa", {}, { 1: 1100 })];
  const input: CompareInput = { items, quotations, refBudget: 36000, histReference: 0, mode: null, selectedSupplierId: null, weights };
  const cmp = compare(input);
  const txt = buildJustification({ sapNumber: "40558", title: "Cadeiras", requester: "Ana", sector: "RH", cmp, weights, items });
  assert.match(txt, /40558/);
  assert.match(txt, /Conforto Pro/);
  assert.match(txt, /Economia/);
});

test("parseNumberBR", () => {
  assert.equal(parseNumberBR("1.234,50"), 1234.5);
  assert.equal(parseNumberBR("R$ 33.400"), 33400);
  assert.equal(parseNumberBR("12,5"), 12.5);
  assert.equal(parseNumberBR("12.5"), 12.5);
  assert.equal(parseNumberBR("1,234.50"), 1234.5);
  assert.equal(parseNumberBR(""), 0);
});

test("parseItemsText: formatos do HTML e do SAP", () => {
  const a = parseItemsText("Cimento CP-II 50 kg;20;sc\nAreia média;4;m³");
  assert.deepEqual(a.items.map((i) => [i.description, i.qty, i.unit]), [["Cimento CP-II 50 kg", 20, "sc"], ["Areia média", 4, "m³"]]);

  const b = parseItemsText("Nº do item\tDescrição\tQuantidade\tUM\n1001\tCimento CP II\t25\tSC\n2045\tDisjuntor 63A\t12,5\tUN");
  assert.equal(b.items.length, 2);
  assert.equal(b.items[0].code, "1001");
  assert.equal(b.items[1].qty, 12.5);

  const c = parseItemsText("1001\tCimento CP II\t25\tSC");
  assert.equal(c.items[0].code, "1001");
  assert.equal(c.items[0].description, "Cimento CP II");

  const d = parseItemsText("Cadeira ergonômica 30 un");
  assert.deepEqual([d.items[0].description, d.items[0].qty, d.items[0].unit], ["Cadeira ergonômica", 30, "un"]);
});

test("parseRequestRefs", () => {
  const r = parseRequestRefs("40851 - Materiais de Expediente\n40850\n\n40851\nSC 40826;Serv. Portão");
  assert.deepEqual(r.map((x) => x.sapNumber), ["40851", "40850", "40826"]);
  assert.equal(r[0].title, "Materiais de Expediente");
  assert.equal(r[2].title, "Serv. Portão");
});

test("telefone BR", () => {
  assert.equal(normalizePhoneBR("(92) 99999-0001"), "5592999990001");
  assert.equal(normalizePhoneBR("+55 92 99999-0001"), "5592999990001");
  assert.equal(normalizePhoneBR("5592999990001"), "5592999990001");
});

test("categoria casa palavra inteira", () => {
  assert.equal(classifyItemCategory("", "Calibração de balança"), "Serviços");
  assert.equal(classifyItemCategory("", "Pneu 295/80 R22.5"), "Peças e Veículos");
  assert.equal(classifyItemCategory("", "Cimento CP-II 50 kg"), "Construção Civil");
});

import { parseScSheet } from "../src/lib/parse-sheet";
test("planilha SC/data/item/quantidade/unidade agrupa itens por SC", () => {
  const r = parseScSheet([
    ["SC", "Data", "Item", "Quantidade", "Unidade de Medida"],
    ["40851", "01/12/2026", "Papel A4", "40", "UN"],
    ["40851", "01/12/2026", "Caneta azul", "100", "UN"],
    ["40852", "2026-12-02", "Cabo 10mm", "200,5", "M"],
    ["", "", "", "", ""],
  ])!;
  assert.equal(r.requests.length, 2);
  assert.equal(r.requests[0].items.length, 2);
  assert.equal(r.requests[0].requestDate, "2026-12-01");
  assert.equal(r.requests[1].items[0].qty, 200.5);
  assert.equal(r.requests[1].items[0].unit, "m");
  assert.equal(parseScSheet([["foo", "bar"]]), null);
});
