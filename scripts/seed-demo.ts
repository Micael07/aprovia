/* Dados de demonstração. Uso: npm run db:seed  (só roda em banco vazio, ou com --force) */
import { db, pool } from "../src/db";
import { requests } from "../src/db/schema";
import { createRequests, saveSupplier, sendQuotations, saveResponse, closeQuotation } from "../src/server/service";
import { loadRequests } from "../src/server/data";

async function main() {
  const [any] = await db.select({ id: requests.id }).from(requests).limit(1);
  if (any && !process.argv.includes("--force")) { console.log("Banco já tem dados. Use --force para semear mesmo assim."); return; }
  const sups = [
    ["Construtora Amazonas", ["Construção Civil", "Serviços"], "obras@exemplo.com", "92991110001", "Rita", 28],
    ["Norte Materiais", ["Construção Civil", "Material de Escritório"], "vendas@exemplo.com", "92991110002", "João", 21],
    ["Eletro Manaus", ["Elétrica", "Serviços"], "contato@exemplo.com", "92991110003", "Paulo", 30],
    ["Papelaria Central", ["Material de Escritório"], "pedidos@exemplo.com", "92991110004", "Ana", 14],
  ] as const;
  const ids: number[] = [];
  for (const [name, categories, email, whatsapp, contactName, p] of sups)
    ids.push(await saveSupplier(null, { name, categories: [...categories], email, whatsapp, contactName, paymentDaysDefault: p }));

  await createRequests([
    { sapNumber: "40851", title: "Materiais de Expediente", requester: "Carla Souza", sector: "Administrativo", type: "Material",
      items: [{ description: "Papel A4 75g resma", qty: 40, unit: "un" }, { description: "Caneta esferográfica azul", qty: 100, unit: "un" }, { description: "Grampeador de mesa", qty: 6, unit: "un" }] },
    { sapNumber: "40852", title: "Manutenção elétrica do galpão", requester: "Marcos Lima", sector: "Operações", type: "Serviço",
      items: [{ description: "Troca de quadro de distribuição", qty: 1, unit: "sv" }, { description: "Cabo flexível 10mm", qty: 200, unit: "m" }] },
    { sapNumber: "40860", title: "Peças de reposição", requester: "Eduardo Reis", sector: "Frota" },
  ]);
  const all = await loadRequests();
  const r1 = all.find((r) => r.sapNumber === "40851")!;
  await sendQuotations(r1.id, { suppliers: [{ supplierId: ids[1], email: true, whatsapp: true }, { supplierId: ids[3], email: true, whatsapp: true }] }, process.env.APP_URL || "http://localhost:3000").catch((e) => console.log("envio:", e.message));
  const r1b = (await loadRequests(r1.id))[0];
  const prices = [[26, 2.4, 38], [24.5, 2.9, 41]];
  for (const [i, q] of r1b.quotations.entries())
    await saveResponse(q.id, { items: r1b.items.map((it, k) => ({ itemId: it.id, attends: true, unitPrice: prices[i][k] })), deliveryDays: 5 + i * 3, paymentDays: 28 - i * 7, freightType: "CIF" }, [], "comprador");
  await closeQuotation(r1.id).catch(() => {});
  console.log("Seed concluído.");
}
main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => pool().end());
