import "dotenv/config";
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { SMTPServer } from "smtp-server";

// Provedores falsos: o teste prova que o app monta e dispara as mensagens certas
const smtpMessages: string[] = [];
const waCalls: { url: string; body: Record<string, string>; headers: http.IncomingHttpHeaders }[] = [];
let smtp: SMTPServer;
let wa: http.Server;

process.env.SMTP_HOST = "127.0.0.1";
process.env.SMTP_PORT = "2525";
process.env.SMTP_SECURE = "false";
process.env.SMTP_FROM = "Compras <compras@tecmar.test>";
process.env.WHATSAPP_PROVIDER = "zapi";
process.env.ZAPI_BASE = "http://127.0.0.1:4010";
process.env.ZAPI_INSTANCE = "inst1";
process.env.ZAPI_TOKEN = "tok1";
process.env.ZAPI_CLIENT_TOKEN = "client1";
process.env.APP_URL = "https://compras.tecmar.test";

const { db } = await import("../src/db");
const schema = await import("../src/db/schema");
const svc = await import("../src/server/service");
const data = await import("../src/server/data");
const dossier = await import("../src/server/dossier");
const cfg = await import("../src/server/config");
const { sql, eq } = await import("drizzle-orm");

before(async () => {
  smtp = new SMTPServer({
    authOptional: true,
    disabledCommands: ["STARTTLS"],
    onData(stream, _s, cb) {
      let buf = "";
      stream.on("data", (c) => (buf += c.toString()));
      stream.on("end", () => {
        smtpMessages.push(buf);
        cb();
      });
    },
  });
  await new Promise<void>((r) => smtp.listen(2525, "127.0.0.1", r));
  wa = http.createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => {
      waCalls.push({ url: req.url ?? "", body: JSON.parse(b || "{}"), headers: req.headers });
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ zaapId: "z1", messageId: "m1", id: "i1" }));
    });
  });
  await new Promise<void>((r) => wa.listen(4010, "127.0.0.1", r));
  await db.execute(sql`truncate table events, documents, orders, quotation_items, quotations, items, requests, suppliers, purchase_history, settings restart identity cascade`);
});

after(async () => {
  smtp.close();
  wa.close();
  const { pool } = await import("../src/db");
  await pool().end();
});

const ids: Record<string, number> = {};

test("fluxo completo: SAP → itens → envio → propostas → comparativo → aprovação → pasta", async () => {
  // fornecedores
  for (const [k, s] of Object.entries({
    alfa: { name: "Alfa Suprimentos", email: "compras@alfa.test", whatsapp: "(92) 99999-0001", contactName: "Marcos", categories: ["Construção Civil"] },
    nova: { name: "Nova Tech", email: "vendas@nova.test", whatsapp: "92999990002", contactName: "Lia", categories: ["TI e Informática"] },
    prime: { name: "Prime Office", email: "contato@prime.test", whatsapp: "92999990003", contactName: "", categories: [] },
  })) ids[k] = await svc.saveSupplier(null, s);

  // 1) chegam só os números da planilha
  const created = await svc.createRequests([
    { sapNumber: "40799", title: "Materiais de Reparo", requester: "Carlos", sector: "Manutenção", type: "Material" },
    { sapNumber: "40800" },
  ]);
  assert.equal(created.created.length, 2);
  const again = await svc.createRequests([{ sapNumber: "40799" }]);
  assert.deepEqual(again.skipped, ["40799"]);
  const reqId = created.created[0].id;
  let r = (await data.loadRequests(reqId))[0];
  assert.equal(r.stage, 0);

  // 2) itens colados do SAP
  await svc.replaceItems(reqId, [
    { code: "1001", description: "Cimento CP-II 50 kg", qty: 20, unit: "sc" },
    { code: "1002", description: "Areia média", qty: 4, unit: "m³" },
  ]);
  r = (await data.loadRequests(reqId))[0];
  assert.equal(r.stage, 1);
  assert.equal(r.items[0].category, "Construção Civil");
  assert.ok(r.suggested.some((s) => s.supplierId === ids.alfa), "sugere fornecedor da categoria");
  assert.ok(r.docCounts["01"] >= 1, "resumo na pasta 01");

  // 3) envio automático por e-mail e WhatsApp
  const deadline = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  const sent = await svc.sendQuotations(
    reqId,
    {
      suppliers: [
        { supplierId: ids.alfa, email: true, whatsapp: true },
        { supplierId: ids.nova, email: true, whatsapp: true },
        { supplierId: ids.prime, email: true, whatsapp: false },
      ],
      deadline,
      note: "Entrega no almoxarifado central",
    },
    "http://ignored"
  );
  assert.equal(sent.stage, 2);
  assert.ok(sent.results.every((x) => x.email.status === "ok"), JSON.stringify(sent.results.map((x) => x.email)));
  assert.equal(smtpMessages.length, 3);
  assert.match(smtpMessages[0], /compras\.tecmar\.test\/p\//);
  assert.match(smtpMessages[0], /Cimento CP-II 50 kg/);
  assert.equal(waCalls.length, 2);
  assert.equal(waCalls[0].url, "/instances/inst1/token/tok1/send-text");
  assert.equal(waCalls[0].headers["client-token"], "client1");
  assert.equal(waCalls[0].body.phone, "5592999990001");
  assert.match(waCalls[0].body.message, /Marcos/);
  assert.match(waCalls[0].body.message, /https:\/\/compras\.tecmar\.test\/p\//);

  r = (await data.loadRequests(reqId))[0];
  assert.equal(r.quotations.length, 3);
  assert.equal(r.docCounts["03"], 3);

  // reenviar para os mesmos não duplica mensagem
  await svc.sendQuotations(reqId, { suppliers: [{ supplierId: ids.alfa, email: true, whatsapp: true }], deadline }, "http://x");
  assert.equal(smtpMessages.length, 3);
  assert.equal(waCalls.length, 2);

  // 4) fornecedores respondem pelo link
  const q = (name: string) => r.quotations.find((x) => x.supplierName === name)!;
  const [i1, i2] = r.items;

  await assert.rejects(
    svc.saveResponse(q("Alfa Suprimentos").id, { items: [{ itemId: i1.id, attends: true, unitPrice: 0 }], deliveryDays: 5, paymentDays: 28 }, [], "portal"),
    /preço/
  );

  await svc.saveResponse(
    q("Alfa Suprimentos").id,
    {
      items: [
        { itemId: i1.id, attends: true, unitPrice: "36,50" },
        { itemId: i2.id, attends: true, unitPrice: "148,00" },
      ],
      deliveryDays: 5,
      paymentDays: 28,
      freightType: "CIF",
    },
    [new File([Buffer.from("%PDF-1.4 proposta")], "orcamento-alfa.pdf", { type: "application/pdf" })],
    "portal"
  );
  r = (await data.loadRequests(reqId))[0];
  assert.equal(r.stage, 2, "ainda aguardando os outros");
  assert.equal(r.quotations.find((x) => x.supplierName === "Alfa Suprimentos")!.files.length, 1);

  await svc.saveResponse(
    q("Nova Tech").id,
    {
      items: [
        { itemId: i1.id, attends: true, unitPrice: 34 },
        { itemId: i2.id, attends: true, unitPrice: 160 },
      ],
      deliveryDays: 12,
      paymentDays: 30,
      freightType: "FOB",
      freightCost: 100,
    },
    [],
    "portal"
  );
  await svc.declineQuotation(q("Prime Office").id, "Não trabalhamos com esse material");
  r = (await data.loadRequests(reqId))[0];
  assert.equal(r.stage, 3, "todos responderam ou recusaram: comparativo montado sozinho");

  // 5) comparativo automático
  const settings = await cfg.getSettings();
  const cmp = dossier.compareFor(r, settings);
  assert.equal(cmp.respondedCount, 2);
  assert.equal(cmp.recommended?.mode, "single");
  // Alfa: 20*36,5 + 4*148 = 1322 ; Nova: 20*34 + 4*160 + 100 = 1420
  const alfa = cmp.suppliers.find((s) => s.name === "Alfa Suprimentos")!;
  assert.equal(alfa.grand, 1322);
  assert.equal(cmp.suppliers.find((s) => s.name === "Nova Tech")!.grand, 1420);
  assert.equal(cmp.recommended!.perSupplier[0].supplierId, ids.alfa);
  assert.equal(cmp.basis, "maior");
  assert.equal(cmp.saving, 98);

  // 6) envio para aprovação (gera xlsx + justificativa na pasta 05)
  await svc.updateRequest(reqId, { advanceRequired: true, advanceAmount: 500 });
  const st = await svc.submitForApproval(reqId, {});
  assert.equal(st, 4);
  r = (await data.loadRequests(reqId))[0];
  assert.equal(r.negotiatedTotal, 1322);
  assert.match(r.justification, /Alfa Suprimentos/);
  assert.equal(r.docCounts["05"], 2);
  const xlsxDoc = (await db.select().from(schema.documents).where(eq(schema.documents.fileName, "Comparativo_SC40799.xlsx")))[0];
  assert.equal(xlsxDoc.data.subarray(0, 2).toString(), "PK", "xlsx válido (zip)");

  // devolvido volta ao comparativo; reenvia
  assert.equal(await svc.registerApproval(reqId, "devolvida", "Revisar prazo", null), 3);
  assert.equal(await svc.submitForApproval(reqId, {}), 4);

  // 7) aprovado no SAP → adiantamento → pedido → arquivo
  assert.equal(await svc.registerApproval(reqId, "aprovada", "OK", null), 5);
  r = (await data.loadRequests(reqId))[0];
  assert.equal(r.orders.length, 1);
  assert.equal(r.orders[0].total, 1322);
  assert.equal(await svc.advanceAction(reqId, "pagar", 500), 6);

  await assert.rejects(svc.archiveRequest(reqId), /número do pedido/);
  await svc.updateOrder(r.orders[0].id, { poNumber: "4500012345", sent: true });
  assert.equal(await svc.archiveRequest(reqId), 7);

  const hist = await db.select().from(schema.purchaseHistory);
  assert.equal(hist.length, 2);
  const zip = await dossier.zipDossier((await data.loadRequests(reqId))[0]);
  assert.ok(zip.buffer.length > 1000);
  assert.match(zip.name, /^SC_40799_/);

  // histórico alimenta a próxima solicitação com o mesmo item
  const next = await svc.createRequests([{ sapNumber: "40900", items: [{ description: "Cimento CP-II 50 kg", qty: 10, unit: "sc", code: "1001" }] }]);
  const n = (await data.loadRequests(next.created[0].id))[0];
  assert.equal(n.items[0].estUnitPrice, 36.5);
  assert.equal(n.items[0].lastSupplier, "Alfa Suprimentos");
});

test("prazo vencido com ao menos uma proposta leva ao comparativo; itens travam após o envio", async () => {
  const c = await svc.createRequests([{ sapNumber: "50001", items: [{ description: "Pneu 295/80 R22.5", qty: 4, unit: "un" }] }]);
  const id = c.created[0].id;
  const deadline = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  await svc.sendQuotations(id, { suppliers: [{ supplierId: ids.alfa, email: false, whatsapp: true }, { supplierId: ids.nova, email: false, whatsapp: true }], deadline }, "http://x");
  const r = (await data.loadRequests(id))[0];
  await svc.saveResponse(r.quotations[0].id, { items: [{ itemId: r.items[0].id, attends: true, unitPrice: 2000 }], deliveryDays: 3, paymentDays: 30 }, [], "comprador");
  assert.equal((await data.loadRequests(id))[0].stage, 2);
  await assert.rejects(svc.replaceItems(id, [{ description: "Outro", qty: 1, unit: "un" }]), /não podem mais ser alterados/);

  // vence o prazo → etapa muda sozinha
  await db.update(schema.requests).set({ deadline: "2020-01-01" }).where(eq(schema.requests.id, id));
  await svc.refreshTimeBased();
  assert.equal((await data.loadRequests(id))[0].stage, 3);
});

test("canal não configurado cai no envio manual (sem perder o link)", async () => {
  const saved = { h: process.env.SMTP_HOST, p: process.env.WHATSAPP_PROVIDER };
  delete process.env.SMTP_HOST;
  process.env.WHATSAPP_PROVIDER = "";
  try {
    const c = await svc.createRequests([{ sapNumber: "50002", items: [{ description: "Filtro de óleo", qty: 6, unit: "un" }] }]);
    const id = c.created[0].id;
    const res = await svc.sendQuotations(id, { suppliers: [{ supplierId: ids.prime, email: true, whatsapp: true }] }, "http://x");
    assert.equal(res.results[0].email.status, "manual");
    assert.equal(res.results[0].whatsapp.status, "manual");
    assert.ok(res.results[0].link.includes("/p/"));
    assert.equal(res.stage, 1, "só avança quando o envio é confirmado");
    assert.equal(await svc.markManualSent(res.results[0].quotationId, "whatsapp"), 2);
  } finally {
    process.env.SMTP_HOST = saved.h;
    process.env.WHATSAPP_PROVIDER = saved.p;
  }
});

test("falha do provedor fica registrada e não avança a etapa", async () => {
  const c = await svc.createRequests([{ sapNumber: "50003", items: [{ description: "Bateria 150Ah", qty: 2, unit: "un" }] }]);
  const id = c.created[0].id;
  const prev = process.env.ZAPI_BASE;
  process.env.ZAPI_BASE = "http://127.0.0.1:1"; // porta fechada
  try {
    const res = await svc.sendQuotations(id, { suppliers: [{ supplierId: ids.nova, email: false, whatsapp: true }] }, "http://x");
    assert.equal(res.results[0].whatsapp.status, "erro");
    assert.equal(res.stage, 1);
    const r = (await data.loadRequests(id))[0];
    assert.equal(r.quotations[0].whatsappStatus, "erro");
    assert.ok(r.quotations[0].whatsappError);
  } finally {
    process.env.ZAPI_BASE = prev;
  }
});
