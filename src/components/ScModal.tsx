"use client";
import { useEffect, useMemo, useState } from "react";
import { compare, buildJustification, BASIS_LABEL, isResponded } from "@/lib/compare";
import { addDaysISO, dateBR, dateTimeBR, money, money2, parseNumberBR, todayISO, ago } from "@/lib/format";
import { parseItemsText } from "@/lib/parse-items";
import { normalizePhoneBR } from "@/lib/phone";
import { FOLDERS, REQUEST_TYPES, STAGES, type EventDTO, type ItemDTO, type QuotationDTO, type RequestDTO } from "@/lib/types";
import { buildEmail, buildWhatsapp } from "@/server/messages";
import { api, copy, download, kb, Modal, useStore } from "./lib";

type TabKey = "it" | "cot" | "cmp" | "apr" | "pasta" | "hi";
const defaultTab = (r: RequestDTO): TabKey => (r.stage <= 1 ? "it" : r.stage === 2 ? "cot" : r.stage === 3 ? "cmp" : r.stage <= 6 ? "apr" : "pasta");

interface SendRow {
  quotationId: number; supplierId: number; name: string; link: string;
  email: { status: string; error?: string }; whatsapp: { status: string; error?: string };
  emailSubject: string; emailBody: string; whatsappText: string;
}

export default function ScModal({ id, tab: tabIn, onClose }: { id: number; tab?: string; onClose: () => void }) {
  const { st, reload, run, toast } = useStore();
  const r = st.requests.find((x) => x.id === id);
  const [tab, setTab] = useState<TabKey>((tabIn as TabKey) || (r ? defaultTab(r) : "it"));
  const [just, setJust] = useState<string | null>(null);
  if (!r) return null;
  const cmp = compare({ items: r.items, quotations: r.quotations, refBudget: r.refBudget, histReference: r.histReference, mode: r.mode, selectedSupplierId: r.selectedSupplierId, weights: st.settings.weights });
  const suggested = buildJustification({ sapNumber: r.sapNumber, title: r.title, requester: r.requester, sector: r.sector, cmp, weights: st.settings.weights, items: r.items });
  const justText = just ?? (r.justification || suggested);
  const answered = r.quotations.filter(isResponded).length;

  const TABS: [TabKey, string][] = [["it", "Itens"], ["cot", "Cotação"], ["cmp", "Comparativo"], ["apr", "Aprovação e pedido"], ["pasta", "Pasta"], ["hi", "Histórico"]];

  async function footerAction() {
    if (r!.stage <= 1) return setTab("cot");
    if (r!.stage === 2) {
      await run(() => api(`/api/requests/${r!.id}/action`, { json: { action: "close" } }), "Cotação encerrada. Comparativo pronto.");
      await reload();
      setTab("cmp");
    } else if (r!.stage === 3) {
      let allow = false;
      if (cmp.selected && !cmp.selected.complete) {
        if (!confirm("Há itens sem proposta escolhida. Enviar para aprovação mesmo assim?")) return;
        allow = true;
      }
      const ok = await run(() => api(`/api/requests/${r!.id}/action`, { json: { action: "submit", justification: justText, allowIncomplete: allow } }), "Enviada para aprovação");
      if (ok) {
        await reload();
        setTab("apr");
      }
    }
  }
  const footer =
    r.stage <= 1 ? { label: "Pedir cotação", off: !r.items.length }
    : r.stage === 2 ? { label: "Encerrar cotação e comparar", off: answered === 0 }
    : r.stage === 3 ? { label: "Enviar para aprovação", off: !cmp.selected || cmp.selected.covered === 0 }
    : null;

  return (
    <Modal onClose={onClose} wide>
      <div className="row top">
        <div>
          <h2>{r.sapNumber} - {r.title || "Sem título"}</h2>
          <p className="sub">Recebida {dateBR(r.requestDate)} · {r.items.length} itens · {r.type}{r.requester ? ` · ${r.requester}` : ""}{r.sector ? ` (${r.sector})` : ""}</p>
        </div>
        <button className="btn sm" style={{ flex: "0 0 auto" }} onClick={onClose}>Fechar</button>
      </div>
      <div className="steps">
        {STAGES.map((e, i) => <span key={e} className={`st ${i < r.stage ? "d" : i === r.stage ? "c" : ""}`}>{e}</span>)}
      </div>
      <label style={{ display: "flex", gap: 8, alignItems: "center", color: "var(--tx)", margin: "0 0 6px", flexWrap: "wrap" }}>
        <input type="checkbox" className="chk" style={{ width: "auto" }} checked={r.advanceRequired} disabled={r.stage >= 6}
          onChange={async (e) => { await run(() => api(`/api/requests/${r.id}`, { method: "PATCH", json: { advanceRequired: e.target.checked } })); await reload(); }} />
        Precisa de adiantamento
        {r.advanceRequired && (
          <input type="number" min={0} step="0.01" placeholder="Valor (R$)" style={{ width: 140 }} defaultValue={r.advanceAmount || ""} disabled={r.advanceStatus === "pago"}
            onBlur={async (e) => { await run(() => api(`/api/requests/${r.id}`, { method: "PATCH", json: { advanceAmount: e.target.value } })); await reload(); }} />
        )}
      </label>
      <div className="tabs">
        {TABS.map(([k, n]) => <a key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setTab(k)}>{n}</a>)}
      </div>

      {tab === "it" && <ItemsTab r={r} />}
      {tab === "cot" && <QuoteTab r={r} />}
      {tab === "cmp" && <CompareTab r={r} just={justText} setJust={setJust} suggested={suggested} />}
      {tab === "apr" && <ApprovalTab r={r} justText={justText} />}
      {tab === "pasta" && <FolderTab r={r} />}
      {tab === "hi" && <HistoryTab r={r} />}

      {footer && (
        <div className="row" style={{ marginTop: 18, justifyContent: "flex-end" }}>
          <button className="btn p" style={{ flex: "0 0 auto" }} disabled={footer.off} onClick={footerAction}>{footer.label} →</button>
        </div>
      )}
    </Modal>
  );
}

/* ─────────── Itens ─────────── */

function Field({ label, value, onSave, type = "text", disabled, options }: { label: string; value: string; onSave: (v: string) => void; type?: string; disabled?: boolean; options?: readonly string[] }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <div>
      <label>{label}</label>
      {options ? (
        <select value={v} disabled={disabled} onChange={(e) => { setV(e.target.value); onSave(e.target.value); }}>
          {[...new Set([...options, v])].map((o) => <option key={o}>{o}</option>)}
        </select>
      ) : (
        <input type={type} value={v} disabled={disabled} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onSave(v)} />
      )}
    </div>
  );
}

type Draft = { code: string; description: string; qty: number; unit: string; notes: string; _k: number };

function ItemsTab({ r }: { r: RequestDTO }) {
  const { st, reload, run, toast } = useStore();
  const locked = !!r.quotationSentAt || r.quotations.some((q) => q.respondedAt) || r.stage >= 4;
  const init = (): Draft[] => r.items.map((i, n) => ({ code: i.code, description: i.description, qty: i.qty, unit: i.unit, notes: i.notes, _k: n }));
  const [list, setList] = useState<Draft[]>(init);
  const [dirty, setDirty] = useState(false);
  const [paste, setPaste] = useState("");
  const sig = r.items.map((i) => i.id).join(",");
  useEffect(() => { if (!dirty) setList(init()); /* eslint-disable-next-line */ }, [sig]);

  const patch = (p: Record<string, unknown>) => run(() => api(`/api/requests/${r.id}`, { method: "PATCH", json: p })).then(reload);
  const upd = (i: number, p: Partial<Draft>) => { setList((l) => l.map((x, n) => (n === i ? { ...x, ...p } : x))); setDirty(true); };
  const save = async () => {
    const ok = await run(() => api(`/api/requests/${r.id}/items`, { method: "PUT", json: { items: list.filter((x) => x.description.trim()) } }), "Itens salvos");
    if (ok) { setDirty(false); await reload(); }
  };
  const addPasted = () => {
    const { items, warnings } = parseItemsText(paste);
    if (!items.length) return toast("Não consegui ler nenhum item. Use: descrição; quantidade; unidade");
    setList((l) => [...l, ...items.map((i, n) => ({ ...i, _k: Date.now() + n }))]);
    setDirty(true);
    setPaste("");
    toast(`${items.length} itens adicionados${warnings.length ? ` · ${warnings.length} linha(s) ignorada(s)` : ""}. Clique em Salvar itens.`);
  };
  const fromSap = async () => {
    const ok = await run(() => api(`/api/requests/${r.id}/action`, { json: { action: "sap-fetch" } }), "Dados lidos do SAP");
    if (ok) { setDirty(false); await reload(); }
  };

  return (
    <div>
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 10, marginBottom: 12 }}>
        <Field label="Título" value={r.title} onSave={(v) => patch({ title: v })} disabled={r.stage >= 4} />
        <Field label="Solicitante" value={r.requester} onSave={(v) => patch({ requester: v })} disabled={r.stage >= 4} />
        <Field label="Setor" value={r.sector} onSave={(v) => patch({ sector: v })} disabled={r.stage >= 4} />
        <Field label="Tipo de solicitação" value={r.type} options={REQUEST_TYPES} onSave={(v) => patch({ type: v })} disabled={r.stage >= 4} />
        <Field label="Data da solicitação" type="date" value={r.requestDate} onSave={(v) => v && patch({ requestDate: v })} disabled={r.stage >= 4} />
      </div>
      {locked && <div className="notice">Os itens ficam travados depois do envio da cotação, para que todos os fornecedores cotem a mesma coisa.</div>}
      <div className="wrap">
        <table>
          <thead><tr><th>Descrição</th><th>Cód.</th><th>Qtd.</th><th>Un.</th><th>Última compra</th><th></th></tr></thead>
          <tbody>
            {list.map((x, i) => {
              const saved: ItemDTO | undefined = r.items.find((s) => s.description === x.description && s.code === x.code);
              return (
                <tr key={x._k}>
                  <td><input value={x.description} disabled={locked} onChange={(e) => upd(i, { description: e.target.value })} style={{ minWidth: 220 }} /></td>
                  <td><input value={x.code} disabled={locked} onChange={(e) => upd(i, { code: e.target.value })} style={{ width: 90 }} /></td>
                  <td><input type="number" step="any" value={x.qty} disabled={locked} onChange={(e) => upd(i, { qty: +e.target.value })} style={{ width: 80 }} /></td>
                  <td><input value={x.unit} disabled={locked} onChange={(e) => upd(i, { unit: e.target.value })} style={{ width: 64 }} /></td>
                  <td className="mut sm12">{saved?.lastPrice ? `${money2(saved.lastPrice)}${saved.lastSupplier ? ` · ${saved.lastSupplier}` : ""}` : "—"}</td>
                  <td>{!locked && <button className="btn sm" aria-label="Remover" onClick={() => { setList((l) => l.filter((_, n) => n !== i)); setDirty(true); }}>×</button>}</td>
                </tr>
              );
            })}
            {!list.length && <tr><td colSpan={6} className="mut">Nenhum item ainda. Cole abaixo os itens da solicitação {r.sapNumber} copiados do SAP.</td></tr>}
          </tbody>
        </table>
      </div>
      {!locked && (
        <>
          <div className="row" style={{ marginTop: 10, justifyContent: "flex-start", flexWrap: "wrap" }}>
            <button className="btn" onClick={() => { setList((l) => [...l, { code: "", description: "", qty: 1, unit: "un", notes: "", _k: Date.now() }]); setDirty(true); }}>+ Item</button>
            <button className="btn" onClick={() => copy("Descrição\tQtd\tUn\n" + list.map((x) => [x.description, x.qty, x.unit].join("\t")).join("\n"), toast, "Planilha copiada. Cole no Excel.")}>Copiar planilha</button>
            {st.integrations.sap.configured && <button className="btn" onClick={fromSap}>Ler itens do SAP</button>}
            <button className="btn p" disabled={!dirty} onClick={save}>Salvar itens</button>
          </div>
          <label>Colar itens do SAP ou do Excel (uma linha por item: descrição, quantidade e unidade separadas por tab ou ponto e vírgula; aceita também código e cabeçalho)</label>
          <textarea rows={3} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={"1001\tCimento CP-II 50 kg\t20\tsc\nAreia média;4;m³"} />
          <button className="btn sm" style={{ marginTop: 6 }} disabled={!paste.trim()} onClick={addPasted}>Adicionar itens colados</button>
        </>
      )}
      <label style={{ marginTop: 14 }}>Observações da solicitação</label>
      <Field label="" value={r.notes} onSave={(v) => patch({ notes: v })} disabled={r.stage >= 4} />
    </div>
  );
}

/* ─────────── Cotação ─────────── */

const qStatus = (q: QuotationDTO) =>
  q.declinedAt ? { t: "Não vai cotar", c: "warn" }
  : q.respondedAt ? { t: "Respondeu", c: "ok" }
  : q.viewedAt ? { t: "Visualizou", c: "e2" }
  : q.emailStatus === "ok" || q.whatsappStatus === "ok" || q.emailStatus === "manual" || q.whatsappStatus === "manual" ? { t: "Enviado", c: "e3" }
  : q.emailStatus === "erro" || q.whatsappStatus === "erro" ? { t: "Falha no envio", c: "err" }
  : { t: "Não enviado", c: "" };

function QuoteTab({ r }: { r: RequestDTO }) {
  const { st, reload, run, toast } = useStore();
  const sups = st.suppliers.filter((s) => s.active);
  const [sel, setSel] = useState<Record<number, { on: boolean; email: boolean; wa: boolean }>>(() => {
    const m: Record<number, { on: boolean; email: boolean; wa: boolean }> = {};
    for (const q of r.quotations) m[q.supplierId] = { on: true, email: q.sendEmail, wa: q.sendWhatsapp };
    return m;
  });
  const [deadline, setDeadline] = useState(r.deadline || addDaysISO(st.today, st.settings.defaultDeadlineDays));
  const [note, setNote] = useState(r.quotations[0]?.note ?? "");
  const [docs, setDocs] = useState<{ id: number; fileName: string; folder: string | null }[]>([]);
  const [att, setAtt] = useState<number[]>([]);
  const [manual, setManual] = useState<SendRow[]>([]);
  const [prop, setProp] = useState<QuotationDTO | null>(null);
  const [newDl, setNewDl] = useState("");
  const locked = r.stage >= 4;
  const templates = st.docs.filter((d) => d.scope === "TEMPLATE");

  useEffect(() => {
    api<{ docs: { id: number; fileName: string; folder: string | null }[] }>(`/api/requests/${r.id}/docs`).then((j) => {
      setDocs(j.docs.filter((d) => d.folder === "02"));
      setAtt((a) => (a.length ? a : j.docs.filter((d) => d.folder === "02").map((d) => d.id)));
    }).catch(() => {});
  }, [r.id]);

  const supMap = new Map(st.suppliers.map((s) => [s.id, s]));
  const chosen = sups.filter((s) => sel[s.id]?.on);
  const newOnes = chosen.filter((s) => !r.quotations.some((q) => q.supplierId === s.id));
  const autoCh = { email: st.integrations.email.configured, wa: st.integrations.whatsapp.configured };

  const toggle = (id: number, on: boolean) => {
    const s = supMap.get(id)!;
    setSel((m) => ({ ...m, [id]: { on, email: m[id]?.email ?? !!s.email, wa: m[id]?.wa ?? !!s.whatsapp } }));
  };

  async function send(entries?: { supplierId: number; email: boolean; whatsapp: boolean }[]) {
    const list = entries ?? chosen.map((s) => ({ supplierId: s.id, email: !!sel[s.id].email && !!s.email, whatsapp: !!sel[s.id].wa && !!s.whatsapp }));
    const res = await run(() => api<{ results: SendRow[] }>(`/api/requests/${r.id}/action`, { json: { action: "send", suppliers: list, deadline, note, attachmentIds: att } }));
    if (!res) return;
    await reload();
    const ok = res.results.filter((x) => x.email.status === "ok" || x.whatsapp.status === "ok").length;
    const bad = res.results.filter((x) => x.email.status === "erro" || x.whatsapp.status === "erro");
    const man = res.results.filter((x) => x.email.status === "manual" || x.whatsapp.status === "manual");
    setManual(man);
    toast(`${ok ? `${ok} enviado(s) automaticamente. ` : ""}${man.length ? `${man.length} para envio manual. ` : ""}${bad.length ? `${bad.length} com falha.` : ""}`.trim() || "Cotação preparada");
  }

  async function remind() {
    const res = await run(() => api<{ results: SendRow[] }>(`/api/requests/${r.id}/action`, { json: { action: "remind" } }));
    if (!res) return;
    await reload();
    setManual(res.results.filter((x) => x.email.status === "manual" || x.whatsapp.status === "manual"));
    const ok = res.results.filter((x) => x.email.status === "ok" || x.whatsapp.status === "ok").length;
    toast(res.results.length ? `Lembrete enviado a ${ok} fornecedor(es)` : "Ninguém pendente");
  }

  const pending = r.quotations.filter((q) => !q.respondedAt && !q.declinedAt && (q.emailStatus || q.whatsappStatus));
  const previewSup = chosen[0] ?? supMap.get(r.quotations[0]?.supplierId ?? 0) ?? sups[0];
  const ctx = previewSup && {
    sc: r.sapNumber, titulo: r.title || "Solicitação de compra", contato: previewSup.contactName, fornecedor: previewSup.name, prazo: deadline,
    link: `${st.integrations.appUrl}/p/…`, observacao: note, items: r.items, settings: st.settings,
  };
  const pvMail = ctx ? buildEmail(ctx) : null;
  const pvWa = ctx ? buildWhatsapp(ctx) : "";

  return (
    <div>
      {!r.items.length && <div className="notice w">Adicione os itens na aba Itens antes de pedir cotação.</div>}
      {!autoCh.email && !autoCh.wa && (
        <div className="notice">Envio automático desligado: o app prepara as mensagens e o link de cada fornecedor, e você abre o e-mail/WhatsApp com um clique. Configure em <b>Configurações</b> para enviar sozinho.</div>
      )}

      <div className="card" style={{ padding: 6, marginBottom: 12 }}>
        {sups.map((s) => {
          const q = r.quotations.find((x) => x.supplierId === s.id);
          const sg = r.suggested.find((x) => x.supplierId === s.id);
          const stt = q ? qStatus(q) : null;
          const on = !!sel[s.id]?.on;
          const docWarn = s.docs.some((d) => d.expiresAt && d.expiresAt < st.today);
          return (
            <div className="supcard" key={s.id}>
              <input type="checkbox" className="chk" checked={on} disabled={!!q || locked} onChange={(e) => toggle(s.id, e.target.checked)} aria-label={`Cotar com ${s.name}`} />
              <div>
                <b>{s.name}</b> {sg && !q && <span className="pill" title={sg.reasons.join(" · ")}>sugerido</span>} {docWarn && <span className="tag warn">documento vencido</span>}
                <div className="mut sm12">{s.categories.join(", ") || "Sem categoria"}{sg && !q ? ` · ${sg.reasons.join(" · ")}` : ""}</div>
                <div className="chn" style={{ marginTop: 4 }}>
                  <label><input type="checkbox" className="chk" disabled={!s.email || !!q?.emailStatus && q.emailStatus !== "erro" || locked} checked={on ? sel[s.id].email && !!s.email : false} onChange={(e) => setSel((m) => ({ ...m, [s.id]: { ...m[s.id], email: e.target.checked } }))} />E-mail{!s.email && " (sem cadastro)"}</label>
                  <label><input type="checkbox" className="chk" disabled={!s.whatsapp || !!q?.whatsappStatus && q.whatsappStatus !== "erro" || locked} checked={on ? sel[s.id].wa && !!s.whatsapp : false} onChange={(e) => setSel((m) => ({ ...m, [s.id]: { ...m[s.id], wa: e.target.checked } }))} />WhatsApp{!s.whatsapp && " (sem cadastro)"}</label>
                </div>
                {q && (q.emailError || q.whatsappError) && <div className="sm12" style={{ color: "#B42318", marginTop: 3 }}>{[q.emailError && `E-mail: ${q.emailError}`, q.whatsappError && `WhatsApp: ${q.whatsappError}`].filter(Boolean).join(" · ")}</div>}
                {q && <div className="mut sm12" style={{ marginTop: 3 }}>{[q.emailSentAt && `e-mail ${dateTimeBR(q.emailSentAt)}`, q.whatsappSentAt && `WhatsApp ${dateTimeBR(q.whatsappSentAt)}`, q.viewedAt && `visto ${ago(q.viewedAt)}`, q.respondedAt && `respondeu ${ago(q.respondedAt)}`, q.reminderCount ? `${q.reminderCount} lembrete(s)` : ""].filter(Boolean).join(" · ")}</div>}
              </div>
              <div style={{ textAlign: "right", display: "grid", gap: 4, justifyItems: "end" }}>
                {stt && <span className={`tag ${stt.c}`}>{stt.t}</span>}
                {q && <button className="btn sm" onClick={() => copy(`${st.integrations.appUrl}/p/${q.token}`, toast, "Link copiado")}>Copiar link</button>}
                {q && !q.respondedAt && !locked && <button className="btn sm" onClick={() => setProp(q)}>Lançar proposta</button>}
                {q && (q.emailStatus === "erro" || q.whatsappStatus === "erro") && !locked && (
                  <button className="btn sm" onClick={() => send([{ supplierId: s.id, email: q.sendEmail, whatsapp: q.sendWhatsapp }])}>Tentar de novo</button>
                )}
              </div>
            </div>
          );
        })}
        {!sups.length && <div className="empty">Cadastre fornecedores na aba Fornecedores.</div>}
      </div>

      {r.suggested.length > 0 && !locked && (
        <button className="btn sm" style={{ marginBottom: 12 }} onClick={() => r.suggested.slice(0, 4).forEach((x) => !r.quotations.some((q) => q.supplierId === x.supplierId) && toggle(x.supplierId, true))}>
          Selecionar sugeridos
        </button>
      )}

      {!locked && (
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 12 }}>
          <div>
            <label>Responder até</label>
            <input type="date" min={st.today} value={deadline} onChange={(e) => setDeadline(e.target.value)} />
            <label>Observação para os fornecedores (opcional)</label>
            <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: entrega no almoxarifado, preferência por marca X" />
          </div>
          <div>
            <label>Anexos enviados ao fornecedor</label>
            <div className="card" style={{ padding: 8, maxHeight: 150, overflow: "auto" }}>
              {docs.map((d) => <label key={d.id} style={{ display: "flex", gap: 6, margin: 0, color: "var(--tx)" }}><input type="checkbox" className="chk" checked={att.includes(d.id)} onChange={(e) => setAtt((a) => (e.target.checked ? [...a, d.id] : a.filter((x) => x !== d.id)))} />{d.fileName}</label>)}
              {templates.map((d) => <label key={d.id} style={{ display: "flex", gap: 6, margin: 0, color: "var(--tx)" }}><input type="checkbox" className="chk" checked={att.includes(d.id)} onChange={(e) => setAtt((a) => (e.target.checked ? [...a, d.id] : a.filter((x) => x !== d.id)))} />{d.category}: {d.fileName}</label>)}
              {!docs.length && !templates.length && <span className="mut sm12">Sem anexos. Envie arquivos na aba Pasta (02 · Anexos recebidos) ou modelos em Documentos.</span>}
            </div>
          </div>
        </div>
      )}

      {pvMail && (
        <details style={{ marginTop: 12 }}>
          <summary className="b600" style={{ cursor: "pointer" }}>Ver mensagem</summary>
          <label>E-mail · {pvMail.subject}</label>
          <textarea rows={7} readOnly value={pvMail.text} />
          <label>WhatsApp</label>
          <textarea rows={4} readOnly value={pvWa} />
        </details>
      )}

      <div className="row" style={{ marginTop: 14, justifyContent: "flex-start", flexWrap: "wrap" }}>
        {!locked && (
          <button className="btn g" style={{ flex: "0 0 auto" }} disabled={!newOnes.length || !r.items.length} onClick={() => send(newOnes.map((s) => ({ supplierId: s.id, email: !!sel[s.id].email && !!s.email, whatsapp: !!sel[s.id].wa && !!s.whatsapp })))}>
            {autoCh.email || autoCh.wa ? "Enviar cotação" : "Preparar cotação"} ({newOnes.length})
          </button>
        )}
        {pending.length > 0 && !locked && <button className="btn" onClick={remind}>Cobrar {pending.length} pendente(s)</button>}
        {r.quotations.length > 0 && !locked && (
          <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
            <input type="date" min={st.today} value={newDl} onChange={(e) => setNewDl(e.target.value)} style={{ width: 150 }} />
            <button className="btn" disabled={!newDl} onClick={async () => { await run(() => api(`/api/requests/${r.id}/action`, { json: { action: "extend", deadline: newDl } }), "Prazo prorrogado"); setDeadline(newDl); setNewDl(""); await reload(); }}>Prorrogar prazo</button>
          </span>
        )}
      </div>
      {r.quotations.length > 0 && <p className="mut sm12">Prazo: {dateBR(r.deadline)} · {r.quotations.filter(isResponded).length} de {r.quotations.length} propostas recebidas. Quando todas chegarem (ou o prazo acabar), o comparativo é montado sozinho.</p>}

      {manual.length > 0 && <ManualLinks rows={manual} reqId={r.id} onDone={(id) => setManual((m) => m.filter((x) => x.quotationId !== id))} />}
      {prop && <ProposalDialog r={r} q={prop} onClose={() => setProp(null)} />}
    </div>
  );
}

function ManualLinks({ rows, reqId, onDone }: { rows: SendRow[]; reqId: number; onDone: (qid: number) => void }) {
  const { st, reload, run } = useStore();
  const mark = async (qid: number, channel: "email" | "whatsapp") => {
    await run(() => api(`/api/requests/${reqId}/action`, { json: { action: "manual-sent", quotationId: qid, channel } }));
    await reload();
  };
  return (
    <div className="notice" style={{ marginTop: 12 }}>
      <b>Envio manual</b> — clique para abrir o e-mail ou o WhatsApp já preenchidos (a mensagem leva o link do fornecedor).
      {rows.map((x) => {
        const s = st.suppliers.find((y) => y.id === x.supplierId);
        return (
          <div key={x.quotationId} className="row" style={{ marginTop: 8, justifyContent: "flex-start", flexWrap: "wrap" }}>
            <b style={{ flex: "0 0 160px" }}>{x.name}</b>
            {x.email.status === "manual" && s?.email && (
              <a className="btn sm" target="_blank" rel="noopener" href={`mailto:${s.email}?subject=${encodeURIComponent(x.emailSubject)}&body=${encodeURIComponent(x.emailBody)}`} onClick={() => mark(x.quotationId, "email")}>Abrir e-mail</a>
            )}
            {x.whatsapp.status === "manual" && s?.whatsapp && (
              <a className="btn sm" target="_blank" rel="noopener" href={`https://wa.me/${normalizePhoneBR(s.whatsapp)}?text=${encodeURIComponent(x.whatsappText)}`} onClick={() => mark(x.quotationId, "whatsapp")}>Abrir WhatsApp</a>
            )}
            <button className="btn sm" onClick={() => onDone(x.quotationId)}>Dispensar</button>
          </div>
        );
      })}
    </div>
  );
}

function ProposalDialog({ r, q, onClose }: { r: RequestDTO; q: QuotationDTO; onClose: () => void }) {
  const { reload, run } = useStore();
  const [lines, setLines] = useState<Record<number, { attends: boolean; price: string; brand: string }>>(() => {
    const m: Record<number, { attends: boolean; price: string; brand: string }> = {};
    for (const it of r.items) {
      const p = q.responses.find((x) => x.itemId === it.id);
      m[it.id] = { attends: p ? p.attends : true, price: p?.unitPrice ? String(p.unitPrice).replace(".", ",") : "", brand: p?.brand ?? "" };
    }
    return m;
  });
  const [f, setF] = useState({ deliveryDays: q.deliveryDays?.toString() ?? "", paymentDays: q.paymentDays?.toString() ?? "28", freightType: q.freightType, freightCost: q.freightCost ? String(q.freightCost) : "", validityDays: q.validityDays?.toString() ?? "15", supplierNotes: q.supplierNotes });
  const [files, setFiles] = useState<File[]>([]);
  const total = r.items.reduce((a, it) => (lines[it.id].attends ? a + parseNumberBR(lines[it.id].price) * it.qty : a), 0);
  async function save() {
    const fd = new FormData();
    fd.set("quotationId", String(q.id));
    fd.set("payload", JSON.stringify({ items: r.items.map((it) => ({ itemId: it.id, attends: lines[it.id].attends, unitPrice: lines[it.id].price, brand: lines[it.id].brand })), ...f }));
    files.forEach((x) => fd.append("files", x));
    const ok = await run(() => api(`/api/requests/${r.id}/response`, { method: "POST", body: fd }), "Proposta lançada");
    if (ok) { await reload(); onClose(); }
  }
  return (
    <Modal onClose={onClose}>
      <h2>Lançar proposta · {q.supplierName}</h2>
      <p className="sub">Use quando o fornecedor respondeu por PDF, WhatsApp ou telefone.</p>
      <div className="wrap"><table>
        <thead><tr><th>Atende</th><th>Item</th><th>Preço unit. (R$)</th><th>Marca</th></tr></thead>
        <tbody>{r.items.map((it) => (
          <tr key={it.id}>
            <td><input type="checkbox" className="chk" checked={lines[it.id].attends} onChange={(e) => setLines((l) => ({ ...l, [it.id]: { ...l[it.id], attends: e.target.checked } }))} /></td>
            <td>{it.description}<div className="mut sm12">{it.qty} {it.unit}</div></td>
            <td><input inputMode="decimal" disabled={!lines[it.id].attends} value={lines[it.id].price} onChange={(e) => setLines((l) => ({ ...l, [it.id]: { ...l[it.id], price: e.target.value } }))} /></td>
            <td><input style={{ width: 120 }} value={lines[it.id].brand} onChange={(e) => setLines((l) => ({ ...l, [it.id]: { ...l[it.id], brand: e.target.value } }))} /></td>
          </tr>))}</tbody>
      </table></div>
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10 }}>
        <div><label>Prazo de entrega (dias)</label><input type="number" value={f.deliveryDays} onChange={(e) => setF({ ...f, deliveryDays: e.target.value })} /></div>
        <div><label>Pagamento (dias)</label><input type="number" value={f.paymentDays} onChange={(e) => setF({ ...f, paymentDays: e.target.value })} /></div>
        <div><label>Frete</label><select value={f.freightType} onChange={(e) => setF({ ...f, freightType: e.target.value })}><option>CIF</option><option>FOB</option></select></div>
        {f.freightType === "FOB" && <div><label>Valor do frete (R$)</label><input inputMode="decimal" value={f.freightCost} onChange={(e) => setF({ ...f, freightCost: e.target.value })} /></div>}
        <div><label>Validade (dias)</label><input type="number" value={f.validityDays} onChange={(e) => setF({ ...f, validityDays: e.target.value })} /></div>
      </div>
      <label>Anexar a proposta recebida (PDF, imagem…)</label>
      <input type="file" multiple onChange={(e) => setFiles([...(e.target.files ?? [])])} />
      <div className="row" style={{ marginTop: 16, justifyContent: "flex-end" }}>
        <b className="mono" style={{ flex: 1 }}>Total: {money2(total)}</b>
        <button className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn p" onClick={save}>Salvar proposta</button>
      </div>
    </Modal>
  );
}

/* ─────────── Comparativo ─────────── */

function CompareTab({ r, just, setJust, suggested }: { r: RequestDTO; just: string; setJust: (s: string) => void; suggested: string }) {
  const { st, reload, run, toast } = useStore();
  const [prop, setProp] = useState<QuotationDTO | null>(null);
  const cmp = useMemo(
    () => compare({ items: r.items, quotations: r.quotations, refBudget: r.refBudget, histReference: r.histReference, mode: r.mode, selectedSupplierId: r.selectedSupplierId, weights: st.settings.weights }),
    [r, st.settings.weights]
  );
  const locked = r.stage >= 4;
  const sel = cmp.selected;
  const pendingQ = r.quotations.filter((q) => !q.respondedAt && !q.declinedAt);

  const choose = (body: Record<string, unknown>) => run(() => api(`/api/requests/${r.id}/action`, { json: { action: "selection", ...body } })).then(reload);
  const pickCell = (itemId: number, qid: number) => {
    if (locked) return;
    const byItem = { ...(sel?.byItem ?? {}) };
    byItem[itemId] = qid;
    choose({ mode: "item", byItem });
  };

  if (!r.quotations.length) return <div className="empty">Envie a cotação aos fornecedores. As propostas entram aqui sozinhas.</div>;

  return (
    <div>
      {sel && sel.covered > 0 ? (
        <div className="win">
          <div>
            <div className="t">{cmp.selectedIsRecommended ? "Recomendação automática" : "Sua escolha"}</div>
            <b style={{ fontSize: 16 }}>{sel.perSupplier.map((p) => p.name).join(" + ")}</b> · {money2(sel.total)}
            {sel.mode === "single" && (() => { const c = cmp.suppliers.find((s) => s.quotationId === sel.perSupplier[0].quotationId); return c?.deliveryDays != null ? ` · ${c.deliveryDays} dias` : ""; })()}
            <div className="t" style={{ marginTop: 3 }}>{cmp.selectedIsRecommended ? cmp.recommendedReason : "Escolha manual. Você pode voltar à recomendação."}</div>
          </div>
          <div style={{ marginLeft: "auto", textAlign: "right" }}>
            <div className="t">Saving{cmp.reference ? ` vs ${BASIS_LABEL[cmp.basis]}` : ""}</div>
            <b className="gr" style={{ fontSize: 19 }}>{money2(cmp.saving)}</b>
            {cmp.savingPct > 0 && <div className="t">{cmp.savingPct.toFixed(1).replace(".", ",")}%</div>}
          </div>
        </div>
      ) : (
        <div className="notice">Aguardando propostas ({cmp.respondedCount} de {cmp.invitedCount}).</div>
      )}
      {sel && !sel.complete && sel.covered > 0 && <div className="notice w">Itens sem proposta escolhida: {sel.missingItemIds.map((i) => r.items.find((x) => x.id === i)?.description).join(", ")}.</div>}
      {cmp.insight && <div className="notice">{cmp.insight}</div>}

      <div className="row" style={{ justifyContent: "flex-start", flexWrap: "wrap", margin: "10px 0" }}>
        <div style={{ flex: "0 0 auto" }}>
          <label style={{ margin: 0 }}>Orçamento de referência (R$)</label>
          <input type="number" min={0} style={{ maxWidth: 190 }} disabled={locked} defaultValue={r.refBudget || ""} placeholder={r.histReference ? `Histórico: ${money(r.histReference)}` : "Opcional"}
            onBlur={async (e) => { if (+e.target.value !== r.refBudget) { await run(() => api(`/api/requests/${r.id}`, { method: "PATCH", json: { refBudget: e.target.value } })); await reload(); } }} />
        </div>
        {!locked && !cmp.selectedIsRecommended && <button className="btn sm" style={{ alignSelf: "flex-end" }} onClick={() => choose({ mode: "auto" })}>Voltar à recomendação</button>}
        <div style={{ marginLeft: "auto", flex: "0 0 auto", alignSelf: "flex-end" }}>
          <button className="btn sm" style={{ marginRight: 8 }} onClick={() => window.print()}>Imprimir</button>
          <button className="btn sm" onClick={() => download(`/api/requests/${r.id}/export?kind=xlsx`)}>Baixar comparativo (.xlsx)</button>
        </div>
      </div>

      <div className="print-only" style={{ marginBottom: 10 }}>
        <b style={{ fontSize: 15 }}>Mapa comparativo — SC {r.sapNumber} · {r.title}</b>
        <div className="mut sm12">Solicitante: {r.requester || "—"} · Setor: {r.sector || "—"} · Tipo: {r.type} · Data da solicitação: {dateBR(r.requestDate)} · Comprador: {st.settings.buyerName}</div>
      </div>

      <div className="wrap">
        <table className="cmp">
          <thead>
            <tr>
              <th>Item</th>
              {cmp.suppliers.map((s) => (
                <th key={s.quotationId} className="num">
                  <div>{s.name}</div>
                  {s.rank && <span className={`rk ${s.rank === 1 ? "w" : ""}`}>{s.rank}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cmp.rows.map((row) => (
              <tr key={row.item.id}>
                <td>{row.item.description}<div className="h">{row.item.qty} {row.item.unit}</div></td>
                {cmp.suppliers.map((s) => {
                  const c = row.cells[s.quotationId];
                  if (!c || !c.attends) return <td key={s.quotationId} className="num"><span className="cell na" style={{ padding: "2px 6px" }}>não atende</span></td>;
                  const chosen = sel?.byItem[row.item.id] === s.quotationId;
                  return (
                    <td key={s.quotationId} className="num">
                      <div className={`cell ${chosen ? "sel" : ""}`} style={{ padding: "2px 6px", display: "inline-block" }} onClick={() => pickCell(row.item.id, s.quotationId)} title="Clique para escolher este fornecedor neste item">
                        <b className="mono">{money2(c.total)}</b> {c.best && <span className="best">melhor</span>}
                        <div className="h mono">{money2(c.unitPrice)}/{row.item.unit}{c.brand ? ` · ${c.brand}` : ""}</div>
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr className="sum">
              <td>Total {cmp.suppliers.some((s) => s.freight) ? "(com frete)" : ""}</td>
              {cmp.suppliers.map((s) => <td key={s.quotationId} className="num mono">{money2(s.grand)} {s.best.price && <span className="best">melhor</span>}</td>)}
            </tr>
            <tr><td>Atende</td>{cmp.suppliers.map((s) => <td key={s.quotationId} className="num">{s.attends}/{r.items.length}</td>)}</tr>
            <tr><td>Frete</td>{cmp.suppliers.map((s) => <td key={s.quotationId} className="num">{s.freightType}{s.freight ? ` · ${money2(s.freight)}` : ""}</td>)}</tr>
            <tr><td>Prazo de entrega</td>{cmp.suppliers.map((s) => <td key={s.quotationId} className="num">{s.deliveryDays ?? "—"} dias {s.best.delivery && <span className="best">melhor</span>}</td>)}</tr>
            <tr><td>Pagamento</td>{cmp.suppliers.map((s) => <td key={s.quotationId} className="num">{s.paymentDays != null ? (s.paymentDays === 0 ? "à vista" : `${s.paymentDays} dias`) : "—"} {s.best.payment && <span className="best">melhor</span>}</td>)}</tr>
            <tr><td>Validade</td>{cmp.suppliers.map((s) => <td key={s.quotationId} className="num">{s.validityDays != null ? `${s.validityDays} dias` : "—"}</td>)}</tr>
            <tr><td><b>Pontos</b></td>{cmp.suppliers.map((s) => <td key={s.quotationId} className="num"><b>{s.score ?? "—"}</b></td>)}</tr>
            {!locked && (
              <tr><td></td>{cmp.suppliers.map((s) => {
                const on = sel?.mode === "single" && sel.perSupplier[0]?.quotationId === s.quotationId;
                return <td key={s.quotationId} className="num"><button className={`btn sm ${on ? "g" : ""}`} onClick={() => choose({ mode: "single", supplierId: s.supplierId })}>{on ? "Escolhido" : "Escolher todos os itens"}</button></td>;
              })}</tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="mut sm12">Pesos da pontuação: preço {st.settings.weights.price}%, prazo {st.settings.weights.delivery}%, pagamento {st.settings.weights.payment}%. Só fornecedores que atendem todos os itens recebem pontos. Clique em um preço para escolher fornecedores diferentes por item.</p>

      {pendingQ.length > 0 && (
        <div className="notice">
          Sem proposta ainda: {pendingQ.map((q) => (
            <span key={q.id} style={{ marginRight: 10 }}>{q.supplierName}{!locked && <button className="btn sm" style={{ marginLeft: 6 }} onClick={() => setProp(q)}>Lançar</button>}</span>
          ))}
        </div>
      )}

      {sel && sel.covered > 0 && (
        <>
          <label>Justificativa para o SAP {r.justification ? "" : "(gerada automaticamente — edite se quiser)"}</label>
          <textarea rows={9} value={just} disabled={locked} onChange={(e) => setJust(e.target.value)} />
          <div className="print-only"><b>Justificativa de compra</b><div style={{ whiteSpace: "pre-wrap", fontSize: 12, marginTop: 4 }}>{just}</div></div>
          <div className="row" style={{ marginTop: 6, justifyContent: "flex-start" }}>
            <button className="btn sm" onClick={() => copy(just, toast, "Justificativa copiada")}>Copiar texto</button>
            {!locked && just !== suggested && <button className="btn sm" onClick={() => setJust(suggested)}>Restaurar sugerida</button>}
          </div>
        </>
      )}
      {prop && <ProposalDialog r={r} q={prop} onClose={() => setProp(null)} />}
    </div>
  );
}

/* ─────────── Aprovação, adiantamento e pedido ─────────── */

export function ApprovalPanel({ r, justText }: { r: RequestDTO; justText?: string }) {
  const { st, reload, run, toast, go } = useStore();
  const [notes, setNotes] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const send = async (result: "aprovada" | "devolvida") => {
    if (result === "devolvida" && !notes.trim()) return toast("Escreva o motivo da devolução");
    const fd = new FormData();
    fd.set("action", "approval");
    fd.set("result", result);
    fd.set("notes", notes);
    if (file) fd.set("file", file);
    const ok = await run(() => api(`/api/requests/${r.id}/action`, { method: "POST", body: fd }), result === "aprovada" ? "Aprovada" : "Devolvida ao comparativo");
    if (ok) { await reload(); if (result === "aprovada") go("apr"); }
  };
  const text = justText ?? r.justification;
  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <h3>Aprovação no SAP</h3>
      <p className="sub" style={{ marginTop: -6 }}>Anexe o comparativo à solicitação no SAP, registre aqui o resultado e a pasta se atualiza.</p>
      <div className="row" style={{ justifyContent: "flex-start", flexWrap: "wrap", marginBottom: 10 }}>
        <span>Valor <b className="mono">{money2(r.negotiatedTotal)}</b></span>
        <span>Saving <b className="gr mono">{money2(r.saving)}</b></span>
        <button className="btn sm" onClick={() => download(`/api/requests/${r.id}/export?kind=xlsx`)}>Baixar comparativo (.xlsx)</button>
        <button className="btn sm" onClick={() => copy(text, toast, "Justificativa copiada")}>Copiar justificativa</button>
      </div>
      <label>Observações do aprovador (obrigatório ao devolver)</label>
      <input value={notes} onChange={(e) => setNotes(e.target.value)} />
      <label>Comprovante da aprovação (print do SAP — opcional)</label>
      <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      <div className="row" style={{ marginTop: 12, justifyContent: "flex-end" }}>
        <button className="btn" style={{ flex: "0 0 auto" }} onClick={() => send("devolvida")}>Devolvido para ajuste</button>
        <button className="btn g" style={{ flex: "0 0 auto" }} onClick={() => send("aprovada")}>Aprovado no SAP</button>
      </div>
      {st.today && null}
    </div>
  );
}

function ApprovalTab({ r, justText }: { r: RequestDTO; justText: string }) {
  const { st, reload, run, toast } = useStore();
  const [amount, setAmount] = useState(r.advanceAmount ? String(r.advanceAmount) : "");
  if (r.stage < 4) return <div className="empty">Disponível depois que o comparativo for enviado para aprovação.</div>;
  const adv = async (step: string) => {
    const ok = await run(() => api(`/api/requests/${r.id}/action`, { json: { action: "advance", step, amount: amount === "" ? undefined : parseNumberBR(amount) } }));
    if (ok) await reload();
  };
  const financeMsg = `Solicito adiantamento de ${money2(parseNumberBR(amount) || r.advanceAmount)} referente à SC ${r.sapNumber} — ${r.title}, fornecedor ${r.orders.map((o) => o.supplierName).join(", ")}.`;
  const missingPO = r.orders.some((o) => !o.poNumber.trim());
  return (
    <div>
      {r.stage === 4 && <ApprovalPanel r={r} justText={justText} />}
      {r.stage >= 5 && (
        <div className="notice">Aprovada no SAP{r.approvedAt ? ` em ${dateTimeBR(r.approvedAt)}` : ""}. {r.approvalNotes && `“${r.approvalNotes}”`}</div>
      )}
      {r.stage >= 5 && r.advanceRequired && (
        <div className="card" style={{ marginBottom: 14 }}>
          <h3>Adiantamento</h3>
          <div className="row" style={{ justifyContent: "flex-start", flexWrap: "wrap" }}>
            <div style={{ flex: "0 0 180px" }}><label style={{ margin: 0 }}>Valor (R$)</label><input inputMode="decimal" value={amount} disabled={r.advanceStatus === "pago"} onChange={(e) => setAmount(e.target.value)} /></div>
            {r.advanceStatus !== "pago" && [30, 50].map((p) => <button key={p} className="btn sm" style={{ alignSelf: "flex-end" }} onClick={() => setAmount(String(Math.round(r.negotiatedTotal * p) / 100))}>{p}% do pedido</button>)}
            <span className={`tag ${r.advanceStatus === "pago" ? "e6" : r.advanceStatus === "solicitado" ? "e3" : "e5"}`} style={{ alignSelf: "flex-end" }}>{r.advanceStatus === "pago" ? "Pago" : r.advanceStatus === "solicitado" ? "Solicitado ao financeiro" : "Pendente"}</span>
          </div>
          {r.advanceStatus !== "pago" && (
            <div className="row" style={{ marginTop: 10, justifyContent: "flex-start", flexWrap: "wrap" }}>
              <a className="btn sm" href={`mailto:${st.settings.financeEmail}?subject=${encodeURIComponent(`Adiantamento SC ${r.sapNumber}`)}&body=${encodeURIComponent(financeMsg)}`} onClick={() => adv("solicitar")}>Solicitar ao financeiro (e-mail)</a>
              <button className="btn sm" onClick={() => { copy(financeMsg, toast, "Texto copiado"); adv("solicitar"); }}>Copiar texto e marcar solicitado</button>
              <button className="btn g sm" onClick={() => adv("pagar")}>Marcar como pago</button>
            </div>
          )}
          {r.advanceStatus === "pago" && <p className="mut sm12">Pago em {dateTimeBR(r.advancePaidAt)}. Anexe o comprovante na aba Pasta (07 · Adiantamento).</p>}
        </div>
      )}
      {r.stage >= 6 && (
        <div className="card">
          <h3>Pedidos de compra</h3>
          {r.orders.map((o) => <OrderRow key={o.id} o={o} disabled={r.stage === 7} />)}
          {r.stage === 6 && (
            <div className="row" style={{ marginTop: 14, justifyContent: "flex-end" }}>
              <span className="mut sm12" style={{ flex: 1 }}>{missingPO ? "Informe o número do pedido do SAP em cada pedido." : `Comprovantes na pasta: ${r.docCounts["09"] ?? 0}. Anexe-os na aba Pasta antes de arquivar.`}</span>
              <button className="btn p" style={{ flex: "0 0 auto" }} disabled={missingPO} onClick={async () => { const ok = await run(() => api(`/api/requests/${r.id}/action`, { json: { action: "archive" } }), "Pasta arquivada"); if (ok) await reload(); }}>Arquivar pasta →</button>
            </div>
          )}
          {r.stage === 7 && <p className="mut sm12">Arquivada em {dateTimeBR(r.archivedAt)}.</p>}
        </div>
      )}
    </div>
  );
}

function OrderRow({ o, disabled }: { o: RequestDTO["orders"][number]; disabled: boolean }) {
  const { reload, run } = useStore();
  const patch = (p: Record<string, unknown>) => run(() => api(`/api/orders/${o.id}`, { method: "PATCH", json: p }), "Pedido atualizado").then(reload);
  return (
    <div className="row" style={{ flexWrap: "wrap", padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
      <div style={{ flex: "1 1 180px" }}><b>{o.supplierName}</b><div className="mut sm12 mono">{money2(o.total)}</div></div>
      <div style={{ flex: "1 1 160px" }}><label style={{ margin: 0 }}>Nº do pedido no SAP</label><input defaultValue={o.poNumber} disabled={disabled} onBlur={(e) => e.target.value !== o.poNumber && patch({ poNumber: e.target.value })} /></div>
      <label style={{ display: "flex", gap: 6, alignItems: "center", margin: 0, flex: "0 0 auto", color: "var(--tx)" }}>
        <input type="checkbox" className="chk" disabled={disabled} checked={!!o.sentAt} onChange={(e) => patch({ sent: e.target.checked })} />Enviado ao fornecedor
      </label>
    </div>
  );
}

/* ─────────── Pasta ─────────── */

interface DocRow { id: number; folder: string | null; category: string; fileName: string; size: number; origin: string; createdBy: string; createdAt: string }

function FolderTab({ r }: { r: RequestDTO }) {
  const { run, reload, toast } = useStore();
  const [docs, setDocs] = useState<DocRow[]>([]);
  const load = () => api<{ docs: DocRow[] }>(`/api/requests/${r.id}/docs`).then((j) => setDocs(j.docs)).catch(() => {});
  const total = Object.values(r.docCounts).reduce((a, b) => a + b, 0);
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [r.id, total]);
  async function upload(folder: string, files: FileList | null) {
    if (!files?.length) return;
    const fd = new FormData();
    fd.set("folder", folder);
    [...files].forEach((f) => fd.append("files", f));
    const ok = await run(() => api(`/api/requests/${r.id}/docs`, { method: "POST", body: fd }), "Arquivo anexado");
    if (ok) { await load(); await reload(); }
  }
  return (
    <div>
      <div className="row" style={{ marginBottom: 10 }}>
        <span className="mut sm12">{total} arquivo(s). Propostas, cotações enviadas, comparativo e aprovação entram aqui sozinhos.</span>
        <button className="btn sm" style={{ flex: "0 0 auto" }} onClick={() => download(`/api/requests/${r.id}/export?kind=zip`)}>Baixar pasta (.zip)</button>
      </div>
      {FOLDERS.map((f) => {
        const list = docs.filter((d) => d.folder === f.code);
        return (
          <details className="folder" key={f.code} open={list.length > 0 && ["02", "04", "05"].includes(f.code)}>
            <summary><span>{f.name}</span><span className="chips" style={{ margin: 0 }}><span>{list.length}</span></span></summary>
            {list.map((d) => (
              <div className="frow" key={d.id}>
                <span className="n">{d.fileName}</span>
                <span className="mut sm12">{d.origin === "auto" ? "automático" : d.createdBy} · {kb(d.size)}</span>
                <button className="btn sm" onClick={() => download(`/api/docs/${d.id}`)}>Baixar</button>
                <button className="btn sm danger" aria-label="Excluir" onClick={async () => { if (!confirm(`Excluir ${d.fileName}?`)) return; await run(() => api(`/api/docs/${d.id}`, { method: "DELETE" })); toast("Excluído"); await load(); await reload(); }}>×</button>
              </div>
            ))}
            <div className="frow"><label className="btn sm" style={{ margin: 0 }}>Anexar<input type="file" multiple hidden onChange={(e) => { upload(f.code, e.target.files); e.target.value = ""; }} /></label></div>
          </details>
        );
      })}
    </div>
  );
}

function HistoryTab({ r }: { r: RequestDTO }) {
  const [ev, setEv] = useState<EventDTO[]>([]);
  useEffect(() => { api<{ events: EventDTO[] }>(`/api/requests/${r.id}/events`).then((j) => setEv(j.events)).catch(() => {}); }, [r.id, r.lastActivityAt]);
  return (
    <div className="hist">
      {ev.map((e) => <div key={e.id}>{e.title}<small> · {e.actor} · {dateTimeBR(e.createdAt)}{e.detail ? ` — ${e.detail}` : ""}</small></div>)}
      {!ev.length && <span className="mut">Sem eventos.</span>}
    </div>
  );
}

export { todayISO };
