"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { compare, isResponded } from "@/lib/compare";
import { ago, dateBR, diffDaysISO, money, money2 } from "@/lib/format";
import { STAGES, type CompanyDocDTO, type RequestDTO, type SettingsDTO, type StateDTO, type SupplierDTO } from "@/lib/types";
import ScModal, { ApprovalPanel } from "./ScModal";
import { api, copy, download, Ic, Modal, StoreCtx, Tag, useStore, useToast } from "./lib";

const NAV: [string, string, string][] = [
  ["pnl", "Painel do dia", "O que precisa de ação hoje"],
  ["sol", "Solicitações", "Cada solicitação do SAP, da análise ao arquivo"],
  ["cot", "Cotações", "Acompanhe quem já respondeu"],
  ["cmp", "Comparativos", "Compare propostas e veja o vencedor"],
  ["apr", "Aprovações", "Comparativos aguardando aprovação no SAP"],
  ["adi", "Adiantamentos", "Solicitações que precisam de adiantamento"],
  ["arq", "Arquivo", "Uma pasta por solicitação, com orçamentos, pedido e comprovantes"],
  ["for", "Fornecedores", "Contatos e documentos"],
  ["doc", "Documentos", "Modelos de memorial e dados da empresa"],
  ["rel", "Relatórios", "Resultado das compras e saving"],
  ["cfg", "Configurações", "Envio por e-mail e WhatsApp, SAP, pesos e mensagens"],
];

export default function App() {
  const [st, setSt] = useState<StateDTO | null>(null);
  const [err, setErr] = useState("");
  const [cur, setCur] = useState("pnl");
  const [sc, setSc] = useState<{ id: number; tab?: string } | null>(null);
  const [imp, setImp] = useState(false);
  const [menu, setMenu] = useState(false);
  const { msg, toast } = useToast();
  const alive = useRef(true);

  const reload = useCallback(async () => {
    try {
      const s = await api<StateDTO>("/api/state");
      if (alive.current) { setSt(s); setErr(""); }
    } catch (e) {
      if (alive.current) setErr(e instanceof Error ? e.message : "Erro");
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    reload();
    const h = location.hash.slice(1);
    if (NAV.some((n) => n[0] === h)) setCur(h);
    const t = setInterval(() => document.visibilityState === "visible" && reload(), 20000);
    const v = () => document.visibilityState === "visible" && reload();
    document.addEventListener("visibilitychange", v);
    return () => { alive.current = false; clearInterval(t); document.removeEventListener("visibilitychange", v); };
  }, [reload]);

  const run = useCallback(async <T,>(fn: () => Promise<T>, ok?: string) => {
    try {
      const r = await fn();
      if (ok) toast(ok);
      return r;
    } catch (e) {
      toast(e instanceof Error ? e.message : "Erro");
      return undefined;
    }
  }, [toast]);

  if (!st) return <div style={{ padding: 40 }} className="mut">{err ? `Não foi possível carregar: ${err}` : "Carregando…"}</div>;

  const go = (k: string) => { setCur(k); setMenu(false); try { history.replaceState(null, "", "#" + k); } catch { /* ignore */ } };
  const ctx = { st, reload, toast, run, go, openSc: (id: number, tab?: string) => setSc({ id, tab }) };
  const n = NAV.find((x) => x[0] === cur)!;
  const R = st.requests;
  const counts: Record<string, number> = {
    sol: R.filter((r) => r.stage < 7).length,
    cot: R.filter((r) => r.stage >= 1 && r.stage <= 2).length,
    apr: R.filter((r) => r.stage === 4).length,
    adi: R.filter((r) => r.advanceRequired && r.stage >= 4 && r.stage <= 5).length,
  };
  const theme = () => { const r = document.documentElement; r.dataset.theme = getComputedStyle(r).colorScheme === "dark" ? "light" : "dark"; };

  return (
    <StoreCtx.Provider value={ctx}>
      <aside id="sb" className={menu ? "open" : ""}>
        <div className="brand"><span className="mark"><svg className="i" style={{ stroke: "#fff", width: 15, height: 15 }} viewBox="0 0 24 24"><path d="M5 12l4 4 10-10" /></svg></span>Aprovia</div>
        <nav>
          {NAV.map(([k, name]) => (
            <a key={k} tabIndex={0} className={k === cur ? "on" : ""} onClick={() => go(k)} onKeyDown={(e) => e.key === "Enter" && go(k)}>
              <Ic k={k} />{name}{counts[k] ? <em>{counts[k]}</em> : null}
            </a>
          ))}
        </nav>
        <div className="sp" />
        <button className="btn" onClick={theme}>Alternar tema</button>
        {st.integrations.authEnabled && <button className="btn" onClick={async () => { await api("/api/auth/logout", { method: "POST" }); location.href = "/login"; }}>Sair</button>}
      </aside>
      <main>
        <header className="top">
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <button className="btn menu" onClick={() => setMenu((m) => !m)} aria-label="Abrir menu">☰</button>
            <div><h1>{n[1]}</h1><p className="sub">{n[2]}</p></div>
          </div>
          <button className="btn p" onClick={() => setImp(true)}>Importar planilha</button>
        </header>
        {err && <div className="notice w">Sem conexão com o servidor ({err}). Tentando de novo…</div>}
        <div>{cur === "pnl" && <Painel />}{cur === "sol" && <Kanban />}{cur === "cot" && <Cotacoes />}{cur === "cmp" && <Comparativos />}{cur === "apr" && <Aprovacoes />}{cur === "adi" && <Adiantamentos />}{cur === "arq" && <Arquivo />}{cur === "for" && <Fornecedores />}{cur === "doc" && <Documentos />}{cur === "rel" && <Relatorios />}{cur === "cfg" && <Config />}</div>
      </main>
      {sc && <ScModal key={sc.id} id={sc.id} tab={sc.tab} onClose={() => { setSc(null); reload(); }} />}
      {imp && <ImportDialog onClose={() => setImp(false)} />}
      {msg && <div className="toast" role="status">{msg}</div>}
    </StoreCtx.Provider>
  );
}

/* ─────────── helpers de lista ─────────── */

function RTable({ list, empty, cols }: { list: RequestDTO[]; empty: string; cols?: { h: string; c: (r: RequestDTO) => React.ReactNode; cls?: string }[] }) {
  const { openSc } = useStore();
  const base = [
    { h: "SAP", c: (r: RequestDTO) => <b>{r.sapNumber}</b> },
    { h: "Solicitação", c: (r: RequestDTO) => <>{r.title || <span className="mut">Sem título</span>}<div className="mut sm12">{[r.requester, r.sector].filter(Boolean).join(" · ")}</div></> },
    { h: "Recebida", c: (r: RequestDTO) => dateBR(r.requestDate) },
    ...(cols ?? []),
    { h: "Etapa", c: (r: RequestDTO) => <Tag stage={r.stage} /> },
  ];
  return (
    <div className="card wrap" style={{ padding: 6 }}>
      <table>
        <thead><tr>{base.map((c) => <th key={c.h}>{c.h}</th>)}</tr></thead>
        <tbody>
          {list.map((r) => <tr key={r.id} style={{ cursor: "pointer" }} onClick={() => openSc(r.id)}>{base.map((c) => <td key={c.h}>{c.c(r)}</td>)}</tr>)}
          {!list.length && <tr><td colSpan={base.length} className="sub">{empty}</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

const cmpOf = (r: RequestDTO, w: SettingsDTO["weights"]) =>
  compare({ items: r.items, quotations: r.quotations, refBudget: r.refBudget, histReference: r.histReference, mode: r.mode, selectedSupplierId: r.selectedSupplierId, weights: w });

/* ─────────── Painel ─────────── */

interface Todo { r: RequestDTO; tone: "r" | "g" | "o" | "b" | ""; text: string; sub: string; tab: string; w: number }

function todosOf(R: RequestDTO[], today: string): Todo[] {
  const out: Todo[] = [];
  for (const r of R) {
    const answered = r.quotations.filter(isResponded).length;
    const done = r.quotations.filter((q) => q.respondedAt || q.declinedAt).length;
    const base = { r };
    if (r.stage === 0) out.push({ ...base, tone: "b", text: "Nova solicitação — complete os itens", sub: "Cole os itens da solicitação", tab: "it", w: 4 });
    else if (r.stage === 1) out.push({ ...base, tone: "b", text: "Itens prontos — escolha os fornecedores e envie a cotação", sub: `${r.items.length} itens`, tab: "cot", w: 4 });
    else if (r.stage === 2) {
      const left = r.quotations.length - done;
      const d = r.deadline ? diffDaysISO(r.deadline, today) : null;
      if (d !== null && d < 0 && answered === 0) out.push({ ...base, tone: "r", text: "Prazo vencido sem nenhuma proposta — cobrar ou prorrogar", sub: `${r.quotations.length} fornecedores consultados`, tab: "cot", w: 0 });
      else if (d !== null && d <= 1 && left > 0) out.push({ ...base, tone: "o", text: `Prazo ${d === 0 ? "termina hoje" : "termina amanhã"} — faltam ${left} resposta(s)`, sub: `${answered} proposta(s) recebida(s)`, tab: "cot", w: 2 });
      else out.push({ ...base, tone: "", text: `Aguardando propostas (${done} de ${r.quotations.length})`, sub: r.deadline ? `Prazo ${dateBR(r.deadline)}` : "", tab: "cot", w: 6 });
    }
    else if (r.stage === 3) out.push({ ...base, tone: "g", text: "Comparativo pronto — revise e envie para aprovação", sub: `${answered} proposta(s)`, tab: "cmp", w: 1 });
    else if (r.stage === 4) out.push({ ...base, tone: "o", text: "Aguardando aprovação no SAP — registre o resultado", sub: money(r.negotiatedTotal), tab: "apr", w: 3 });
    else if (r.stage === 5) out.push({ ...base, tone: "o", text: `Adiantamento de ${money(r.advanceAmount)} ${r.advanceStatus === "solicitado" ? "solicitado — confirme o pagamento" : "pendente — solicitar ao financeiro"}`, sub: "", tab: "apr", w: 3 });
    else if (r.stage === 6) {
      const noPo = r.orders.some((o) => !o.poNumber.trim());
      out.push({ ...base, tone: "b", text: noPo ? "Registre o nº do pedido do SAP" : "Anexe os comprovantes e arquive a pasta", sub: r.orders.map((o) => o.supplierName).join(", "), tab: noPo ? "apr" : "pasta", w: 5 });
    }
  }
  return out.sort((a, b) => a.w - b.w);
}

function Painel() {
  const { st, openSc, go } = useStore();
  const R = st.requests;
  const cnt = (f: (r: RequestDTO) => boolean) => R.filter(f).length;
  const saving = R.filter((r) => r.stage >= 4).reduce((a, r) => a + r.saving, 0);
  const todos = todosOf(R, st.today);
  const K = ({ l, v, c }: { l: string; v: React.ReactNode; c?: string }) => <div className="card k"><div className="l">{l}</div><div className={`v ${c ?? ""}`}>{v}</div></div>;
  return (
    <>
      <div className="grid kpis">
        <K l="Novas solicitações" v={cnt((r) => r.stage === 0)} />
        <K l="Em cotação" v={cnt((r) => r.stage >= 1 && r.stage <= 3)} />
        <K l="Aguardando aprovação" v={cnt((r) => r.stage === 4)} />
        <K l="Adiantamentos pendentes" v={cnt((r) => r.advanceRequired && r.stage >= 4 && r.stage <= 5)} />
        <K l="Pedidos enviados" v={cnt((r) => r.stage >= 6)} />
        <K l="Saving acumulado" v={money(saving)} c="gr" />
      </div>
      <div className="pipe">
        {STAGES.map((e, i) => <button key={e} onClick={() => go("sol")}><b>{cnt((r) => r.stage === i)}</b><span>{e}</span></button>)}
      </div>
      <div className="cols2">
        <div className="card">
          <h3>Para agir hoje</h3>
          {todos.slice(0, 14).map((t) => (
            <div className="todo" key={t.r.id} onClick={() => openSc(t.r.id, t.tab)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && openSc(t.r.id, t.tab)}>
              <span className={`dot ${t.tone}`} />
              <div className="tx"><b>{t.r.sapNumber}</b> · {t.r.title || "Sem título"}<small>{t.text}{t.sub ? ` · ${t.sub}` : ""}</small></div>
              <Tag stage={t.r.stage} />
            </div>
          ))}
          {!todos.length && <div className="empty">Nada pendente. Use “Importar planilha” para trazer as solicitações de ontem.</div>}
        </div>
        <div className="card">
          <h3>Atividade recente</h3>
          <div className="feed">
            {st.events.slice(0, 12).map((e) => <div key={e.id}><b>{e.sapNumber}</b> · {e.title}<small>{e.actor} · {ago(e.createdAt)}{e.detail ? ` — ${e.detail}` : ""}</small></div>)}
            {!st.events.length && <span className="mut">Sem atividade ainda.</span>}
          </div>
        </div>
      </div>
    </>
  );
}

/* ─────────── Telas de lista ─────────── */

function Kanban() {
  const { st, openSc } = useStore();
  return (
    <div className="board">
      {STAGES.map((e, i) => {
        const l = st.requests.filter((r) => r.stage === i);
        return (
          <div className="col" key={e}>
            <h4>{e}<span className="sub">{l.length}</span></h4>
            {l.map((r) => (
              <div className="kc" key={r.id} onClick={() => openSc(r.id)} tabIndex={0} onKeyDown={(ev) => ev.key === "Enter" && openSc(r.id)}>
                <b>{r.sapNumber}</b> {r.title}
                <small>{r.items.length} itens{r.advanceRequired ? " · adiantamento" : ""}{i === 2 ? ` · ${r.quotations.filter(isResponded).length}/${r.quotations.length} propostas` : ""}</small>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function Cotacoes() {
  const { st } = useStore();
  const list = st.requests.filter((r) => r.stage >= 1 && r.stage <= 2);
  return (
    <RTable list={list} empty="Nada em cotação agora." cols={[
      { h: "Propostas", c: (r) => <b>{r.quotations.filter(isResponded).length} / {r.quotations.length}</b> },
      { h: "Prazo", c: (r) => (r.deadline ? dateBR(r.deadline) : "—") },
    ]} />
  );
}

function Comparativos() {
  const { st } = useStore();
  const list = st.requests.filter((r) => r.stage === 3 || (r.stage >= 4 && r.quotations.some(isResponded)));
  return (
    <RTable list={list} empty="Nenhum comparativo ainda." cols={[
      { h: "Vencedor", c: (r) => { const s = cmpOf(r, st.settings.weights).selected; return s ? s.perSupplier.map((p) => p.name).join(" + ") : "—"; } },
      { h: "Valor", c: (r) => { const s = cmpOf(r, st.settings.weights).selected; return s ? money(s.total) : "—"; } },
      { h: "Saving", c: (r) => <span className="gr">{money(cmpOf(r, st.settings.weights).saving)}</span> },
    ]} />
  );
}

function Aprovacoes() {
  const { st, openSc } = useStore();
  const l = st.requests.filter((r) => r.stage === 4);
  if (!l.length) return <div className="card"><b>Nada aguardando aprovação.</b></div>;
  return (
    <div className="grid" style={{ gap: 16 }}>
      {l.map((r) => (
        <div key={r.id}>
          <div className="row" style={{ marginBottom: 6 }}><b style={{ flex: 1 }}>{r.sapNumber} - {r.title}</b><button className="btn sm" style={{ flex: "0 0 auto" }} onClick={() => openSc(r.id, "cmp")}>Ver comparativo</button></div>
          <ApprovalPanel r={r} />
        </div>
      ))}
    </div>
  );
}

function Adiantamentos() {
  const { st } = useStore();
  const l = st.requests.filter((r) => r.advanceRequired && r.stage >= 4);
  return (
    <RTable list={l} empty="Nenhum adiantamento. Marque “Precisa de adiantamento” dentro da solicitação." cols={[
      { h: "Valor", c: (r) => money2(r.advanceAmount) },
      { h: "Situação", c: (r) => (r.advanceStatus === "pago" ? <span className="tag e6">Pago</span> : r.stage === 4 ? <span className="tag">Após aprovação</span> : r.advanceStatus === "solicitado" ? <span className="tag e3">Solicitado</span> : <span className="tag e5">Aguardando pagamento</span>) },
    ]} />
  );
}

function Arquivo() {
  const { st, openSc } = useStore();
  const groups: [string, string[]][] = [["Orçamentos", ["03", "04"]], ["Comparativo", ["05", "06"]], ["Pedido", ["07", "08"]], ["Comprovantes", ["09", "10"]]];
  return (
    <div className="grid cards">
      {st.requests.map((r) => (
        <div className="card fold" key={r.id} onClick={() => openSc(r.id, "pasta")}>
          <svg viewBox="0 0 24 24" strokeWidth="1.2"><path d="M3 7h6l2 2h10v10H3z" /></svg>
          <div>
            <b>{r.sapNumber} - {r.title}</b>
            <div className="chips">{groups.map(([n, f]) => <span key={n}>{n} {f.reduce((a, c) => a + (r.docCounts[c] ?? 0), 0)}</span>)}</div>
          </div>
        </div>
      ))}
      {!st.requests.length && <div className="card empty">Sem pastas ainda.</div>}
    </div>
  );
}

/* ─────────── Importar ─────────── */

function ImportDialog({ onClose }: { onClose: () => void }) {
  const { st, reload, run, go, toast } = useStore();
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [useSap, setUseSap] = useState(true);
  const [busy, setBusy] = useState(false);
  async function go2() {
    setBusy(true);
    const fd = new FormData();
    fd.set("text", text);
    fd.set("useSap", String(useSap));
    if (file) fd.set("file", file);
    const r = await run(() => api<{ created: unknown[]; skipped: string[]; withItems: number; sapError: string; sapMissing: string[]; sheetWarnings: string[] }>("/api/requests", { method: "POST", body: fd }));
    setBusy(false);
    if (!r) return;
    await reload();
    toast(`${r.created.length} importada(s)${r.skipped.length ? ` · ${r.skipped.length} já existiam` : ""}${r.withItems ? ` · ${r.withItems} com itens do SAP` : ""}${r.sapError ? ` · SAP: ${r.sapError}` : ""}${r.sheetWarnings?.length ? ` · ${r.sheetWarnings.length} linha(s) ignorada(s)` : ""}`);
    onClose();
    go("pnl");
  }
  return (
    <Modal onClose={onClose}>
      <h2>Importar solicitações</h2>
      <p className="sub">Envie a planilha com uma linha por item (colunas: SC, data, item, quantidade e unidade de medida) e o app monta cada solicitação com os itens. Ou cole só os números das SCs, um por linha.</p>
      <textarea rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder={"40860 - Peças\n40861 - Serv. Elétrico\n40862"} />
      <label>Planilha (.xlsx)</label>
      <input type="file" accept=".xlsx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      {st.integrations.sap.configured ? (
        <label style={{ display: "flex", gap: 8, alignItems: "center", color: "var(--tx)" }}><input type="checkbox" className="chk" style={{ width: "auto" }} checked={useSap} onChange={(e) => setUseSap(e.target.checked)} />Buscar itens, solicitante, setor, data e tipo direto no SAP</label>
      ) : (
        <p className="mut sm12">Sem conexão com o SAP: as solicitações entram sem itens e você cola os itens de cada uma (aba Itens). Para buscar tudo sozinho, configure o SAP em Configurações.</p>
      )}
      <div className="row" style={{ marginTop: 16, justifyContent: "flex-end" }}>
        <button className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn p" disabled={busy || (!text.trim() && !file)} onClick={go2}>{busy ? "Importando…" : "Importar"}</button>
      </div>
    </Modal>
  );
}

/* ─────────── Fornecedores ─────────── */

function docStatus(s: SupplierDTO, today: string): { t: string; c: string } {
  const exp = s.docs.map((d) => d.expiresAt).filter((x): x is string => !!x).sort();
  if (!s.docs.length) return { t: "Sem documentos", c: "" };
  if (!exp.length) return { t: "Documentos em dia", c: "e6" };
  const d = diffDaysISO(exp[0], today);
  if (d < 0) return { t: "Certidão vencida", c: "err" };
  if (d <= 30) return { t: `Certidão vence em ${d} dias`, c: "e5" };
  return { t: "Documentos em dia", c: "e6" };
}

function Fornecedores() {
  const { st } = useStore();
  const [ed, setEd] = useState<SupplierDTO | "new" | null>(null);
  return (
    <>
      <div className="row" style={{ marginBottom: 14, justifyContent: "flex-start" }}><button className="btn p" onClick={() => setEd("new")}>+ Novo fornecedor</button></div>
      <div className="card wrap" style={{ padding: 6 }}>
        <table>
          <thead><tr><th>Fornecedor</th><th>Categorias</th><th>E-mail</th><th>WhatsApp</th><th>Respostas</th><th>Documentos</th></tr></thead>
          <tbody>
            {st.suppliers.map((s) => {
              const d = docStatus(s, st.today);
              return (
                <tr key={s.id} style={{ cursor: "pointer", opacity: s.active ? 1 : 0.55 }} onClick={() => setEd(s)}>
                  <td><b>{s.name}</b>{!s.active && " (inativo)"}<div className="mut sm12">{s.contactName}</div></td>
                  <td>{s.categories.join(", ") || "—"}</td><td>{s.email || "—"}</td><td>{s.whatsapp || "—"}</td>
                  <td>{s.invited ? `${s.responded}/${s.invited}` : "—"}</td>
                  <td><span className={`tag ${d.c}`}>{d.t}</span></td>
                </tr>
              );
            })}
            {!st.suppliers.length && <tr><td colSpan={6} className="sub">Nenhum fornecedor cadastrado.</td></tr>}
          </tbody>
        </table>
      </div>
      {ed && <SupplierDialog s={ed === "new" ? null : ed} onClose={() => setEd(null)} />}
    </>
  );
}

function SupplierDialog({ s, onClose }: { s: SupplierDTO | null; onClose: () => void }) {
  const { st, reload, run, toast } = useStore();
  const [f, setF] = useState({ name: s?.name ?? "", contactName: s?.contactName ?? "", email: s?.email ?? "", whatsapp: s?.whatsapp ?? "", cnpj: s?.cnpj ?? "", categories: (s?.categories ?? []).join(", "), paymentDaysDefault: String(s?.paymentDaysDefault ?? 28), active: s?.active ?? true });
  const [exp, setExp] = useState("");
  const [cat, setCat] = useState("Certidão negativa");
  const cats = useMemo(() => [...new Set(st.requests.flatMap((r) => r.items.map((i) => i.category)).concat(st.suppliers.flatMap((x) => x.categories)))].sort(), [st]);
  const body = () => ({ ...f, categories: f.categories.split(",").map((x) => x.trim()).filter(Boolean), paymentDaysDefault: Number(f.paymentDaysDefault) || 0 });
  async function save() {
    const ok = await run(() => api(s ? `/api/suppliers/${s.id}` : "/api/suppliers", { method: s ? "PATCH" : "POST", json: body() }), "Fornecedor salvo");
    if (ok) { await reload(); onClose(); }
  }
  async function upload(file: File | undefined) {
    if (!file || !s) return;
    const fd = new FormData();
    fd.set("scope", "SUPPLIER"); fd.set("supplierId", String(s.id)); fd.set("category", cat); fd.set("expiresAt", exp); fd.set("file", file);
    const ok = await run(() => api("/api/docs", { method: "POST", body: fd }), "Documento anexado");
    if (ok) await reload();
  }
  const set = (k: string, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  return (
    <Modal onClose={onClose}>
      <h2>{s ? s.name : "Novo fornecedor"}</h2>
      <label>Nome</label><input value={f.name} onChange={(e) => set("name", e.target.value)} />
      <div className="row"><div><label>Contato</label><input value={f.contactName} onChange={(e) => set("contactName", e.target.value)} /></div><div><label>CNPJ</label><input value={f.cnpj} onChange={(e) => set("cnpj", e.target.value)} /></div></div>
      <div className="row"><div><label>E-mail</label><input type="email" value={f.email} onChange={(e) => set("email", e.target.value)} /></div><div><label>WhatsApp (com DDD)</label><input value={f.whatsapp} onChange={(e) => set("whatsapp", e.target.value)} placeholder="92 99999-0000" /></div></div>
      <label>Categorias (separadas por vírgula — ajudam a sugerir fornecedores)</label>
      <input value={f.categories} onChange={(e) => set("categories", e.target.value)} list="cats" placeholder="Construção Civil, Serviços" />
      <datalist id="cats">{cats.map((c) => <option key={c} value={c} />)}</datalist>
      <label>Pagamento padrão (dias)</label><input type="number" value={f.paymentDaysDefault} onChange={(e) => set("paymentDaysDefault", e.target.value)} style={{ maxWidth: 140 }} />
      <label style={{ display: "flex", gap: 8, alignItems: "center", color: "var(--tx)" }}><input type="checkbox" className="chk" style={{ width: "auto" }} checked={f.active} onChange={(e) => set("active", e.target.checked)} />Ativo</label>
      {s && (
        <>
          <label>Documentos</label>
          {s.docs.map((d) => <div key={d.id} className="frow" style={{ borderTop: 0, padding: "3px 0" }}><span className="n">{d.category}: {d.fileName}</span><span className="mut sm12">{d.expiresAt ? `vence ${dateBR(d.expiresAt)}` : ""}</span><button className="btn sm" onClick={() => download(`/api/docs/${d.id}`)}>Baixar</button><button className="btn sm danger" aria-label="Excluir" onClick={async () => { await run(() => api(`/api/docs/${d.id}`, { method: "DELETE" })); toast("Excluído"); await reload(); }}>×</button></div>)}
          <div className="row" style={{ marginTop: 6 }}>
            <input value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Tipo do documento" />
            <input type="date" value={exp} onChange={(e) => setExp(e.target.value)} aria-label="Validade" title="Validade (opcional)" />
            <label className="btn sm" style={{ margin: 0, flex: "0 0 auto" }}>Anexar<input type="file" hidden onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} /></label>
          </div>
        </>
      )}
      <div className="row" style={{ marginTop: 18, justifyContent: "flex-end" }}>
        {s && <button className="btn danger" style={{ flex: "0 0 auto" }} onClick={async () => { if (!confirm("Remover este fornecedor? Se já participou de cotações, ele só será inativado.")) return; const r = await run(() => api<{ archived: boolean }>(`/api/suppliers/${s.id}`, { method: "DELETE" })); if (r) { toast(r.archived ? "Fornecedor inativado" : "Fornecedor removido"); await reload(); onClose(); } }}>Remover</button>}
        <span style={{ flex: 1 }} />
        <button className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn p" onClick={save} disabled={!f.name.trim()}>Salvar fornecedor</button>
      </div>
    </Modal>
  );
}

/* ─────────── Documentos ─────────── */

function DocSlot({ label, scope, docs, withExpiry }: { label: string; scope: "TEMPLATE" | "COMPANY"; docs: CompanyDocDTO[]; withExpiry?: boolean }) {
  const { reload, run, toast, st } = useStore();
  const [exp, setExp] = useState("");
  const mine = docs.filter((d) => d.category === label);
  async function up(f?: File) {
    if (!f) return;
    const fd = new FormData();
    fd.set("scope", scope); fd.set("category", label); fd.set("file", f); fd.set("expiresAt", exp);
    const ok = await run(() => api("/api/docs", { method: "POST", body: fd }), "Anexado: " + f.name);
    if (ok) await reload();
  }
  return (
    <div style={{ padding: "7px 0", borderBottom: "1px solid var(--line)" }}>
      <div className="row"><span>{label}</span>
        {withExpiry && <input type="date" value={exp} onChange={(e) => setExp(e.target.value)} style={{ maxWidth: 140 }} title="Validade (opcional)" aria-label={`Validade de ${label}`} />}
        <label className="btn sm" style={{ margin: 0, flex: "0 0 auto" }}>Anexar<input type="file" hidden onChange={(e) => { up(e.target.files?.[0]); e.target.value = ""; }} /></label></div>
      {mine.map((d) => (
        <div key={d.id} className="frow" style={{ borderTop: 0, padding: "3px 0" }}>
          <span className="n">{d.fileName}</span>
          {d.expiresAt && <span className={`tag ${d.expiresAt < st.today ? "err" : "e6"}`}>vence {dateBR(d.expiresAt)}</span>}
          <button className="btn sm" onClick={() => download(`/api/docs/${d.id}`)}>Baixar</button>
          <button className="btn sm danger" aria-label="Excluir" onClick={async () => { await run(() => api(`/api/docs/${d.id}`, { method: "DELETE" })); toast("Excluído"); await reload(); }}>×</button>
        </div>
      ))}
    </div>
  );
}

function Documentos() {
  const { st, go } = useStore();
  const T = st.docs.filter((d) => d.scope === "TEMPLATE"), C = st.docs.filter((d) => d.scope === "COMPANY");
  return (
    <div className="grid cards">
      <div className="card"><h3>Modelos de memorial</h3>{["Memorial descritivo de serviços", "Memorial de obras civis", "Memorial de manutenção"].map((x) => <DocSlot key={x} label={x} scope="TEMPLATE" docs={T} />)}<p className="mut sm12">Os modelos podem ser anexados ao pedido de cotação (aba Cotação).</p></div>
      <div className="card"><h3>Dados da empresa</h3>{["Ficha cadastral", "Cartão CNPJ", "Contrato social", "Certidões negativas"].map((x) => <DocSlot key={x} label={x} scope="COMPANY" docs={C} withExpiry={x.startsWith("Certid")} />)}</div>
      <div className="card"><h3>Documentos de fornecedores</h3>
        {st.suppliers.filter((s) => s.docs.length).map((s) => { const d = docStatus(s, st.today); return <div key={s.id} className="row" style={{ padding: "7px 0", borderBottom: "1px solid var(--line)" }}><span>{s.name}</span><span className={`tag ${d.c}`} style={{ flex: "0 0 auto" }}>{d.t}</span></div>; })}
        {!st.suppliers.some((s) => s.docs.length) && <p className="mut sm12">Nenhum documento anexado ainda.</p>}
        <button className="btn sm" style={{ marginTop: 10 }} onClick={() => go("for")}>Abrir fornecedores</button>
      </div>
    </div>
  );
}

/* ─────────── Relatórios ─────────── */

function Relatorios() {
  const { st, toast } = useStore();
  const R = st.requests;
  const cm = new Map(R.map((r) => [r.id, cmpOf(r, st.settings.weights)]));
  const saving = R.filter((r) => r.stage >= 4).reduce((a, r) => a + r.saving, 0);
  const spent = R.filter((r) => r.stage >= 4).reduce((a, r) => a + r.negotiatedTotal, 0);
  const archived = R.filter((r) => r.stage === 7 && r.archivedAt);
  const cycle = archived.length ? archived.reduce((a, r) => a + (new Date(r.archivedAt!).getTime() - new Date(r.createdAt).getTime()) / 86400000, 0) / archived.length : 0;
  const inv = R.flatMap((r) => r.quotations).filter((q) => q.emailStatus || q.whatsappStatus);
  const rate = inv.length ? Math.round((inv.filter((q) => q.respondedAt).length / inv.length) * 100) : 0;
  const bySup = new Map<string, number>();
  R.filter((r) => r.stage >= 4).forEach((r) => (r.orders.length ? r.orders.map((o) => [o.supplierName, o.total] as const) : (cm.get(r.id)?.selected?.perSupplier ?? []).map((p) => [p.name, p.total] as const)).forEach(([n, v]) => bySup.set(n, (bySup.get(n) ?? 0) + v)));
  const bySec = new Map<string, number>();
  R.filter((r) => r.stage >= 4 && r.saving > 0).forEach((r) => bySec.set(r.sector || "Sem setor", (bySec.get(r.sector || "Sem setor") ?? 0) + r.saving));
  const bars = (m: Map<string, number>, g?: boolean) => {
    const e = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
    const max = Math.max(1, ...e.map((x) => x[1]));
    return <div className="bars">{e.map(([n, v]) => <div className="bar" key={n}><span>{n}</span><div><i className={g ? "g" : ""} style={{ width: `${(v / max) * 100}%` }} /></div><b className="right mono">{money(v)}</b></div>)}{!e.length && <span className="mut">Sem dados ainda.</span>}</div>;
  };
  const csv = () => {
    const rows = [["SC", "Título", "Setor", "Etapa", "Vencedor", "Valor negociado", "Referência", "Saving"], ...R.map((r) => [r.sapNumber, r.title, r.sector, STAGES[r.stage], (cm.get(r.id)?.selected?.perSupplier ?? []).map((p) => p.name).join(" + "), r.negotiatedTotal || "", r.referenceTotal || "", r.saving || ""])];
    const text = rows.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" }));
    a.download = "relatorio-compras.csv";
    a.click();
    toast("Relatório exportado");
  };
  return (
    <>
      <div className="grid kpis">
        <div className="card k"><div className="l">Saving acumulado</div><div className="v gr">{money(saving)}</div></div>
        <div className="card k"><div className="l">Valor negociado</div><div className="v">{money(spent)}</div></div>
        <div className="card k"><div className="l">Solicitações</div><div className="v">{R.length}</div></div>
        <div className="card k"><div className="l">Taxa de resposta</div><div className="v">{inv.length ? `${rate}%` : "—"}</div></div>
        <div className="card k"><div className="l">Ciclo médio</div><div className="v">{archived.length ? `${cycle.toFixed(1).replace(".", ",")} d` : "—"}</div></div>
      </div>
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(320px,1fr))", marginBottom: 16 }}>
        <div className="card"><h3>Valor por fornecedor</h3>{bars(bySup)}</div>
        <div className="card"><h3>Saving por setor</h3>{bars(bySec, true)}</div>
      </div>
      <div className="row" style={{ justifyContent: "flex-end", marginBottom: 8 }}><button className="btn sm" onClick={csv}>Exportar CSV</button></div>
      <div className="card wrap" style={{ padding: 6 }}>
        <table>
          <thead><tr><th>Solicitação</th><th>Etapa</th><th>Vencedor</th><th>Valor</th><th>Saving</th></tr></thead>
          <tbody>
            {R.map((r) => { const s = cm.get(r.id)?.selected; return <tr key={r.id}><td><b>{r.sapNumber} - {r.title}</b></td><td><Tag stage={r.stage} /></td><td>{s ? s.perSupplier.map((p) => p.name).join(" + ") : "—"}</td><td>{r.stage >= 4 ? money(r.negotiatedTotal) : "—"}</td><td className="gr">{r.stage >= 4 ? money(r.saving) : "—"}</td></tr>; })}
          </tbody>
        </table>
      </div>
    </>
  );
}

/* ─────────── Configurações ─────────── */

function Config() {
  const { st, reload, run, toast } = useStore();
  const [s, setS] = useState<SettingsDTO>(st.settings);
  const [testTo, setTestTo] = useState("");
  const I = st.integrations;
  const total = s.weights.price + s.weights.delivery + s.weights.payment;
  const test = async (kind: "email" | "whatsapp" | "sap") => {
    const r = await run(() => api<{ ok: boolean; message?: string }>("/api/settings/test", { json: { kind, to: testTo || (kind === "email" ? s.buyerEmail : "") } }));
    if (r) toast(r.message || (r.ok ? "OK" : "Falhou"));
  };
  const save = async () => {
    const ok = await run(() => api("/api/settings", { method: "PUT", json: s }), "Configurações salvas");
    if (ok) await reload();
  };
  const P = ({ ok, t }: { ok: boolean; t: string }) => <span className={`tag ${ok ? "e6" : ""}`}>{t}</span>;
  const tpl = (k: keyof SettingsDTO["templates"], label: string, rows = 4) => (
    <><label>{label}</label><textarea rows={rows} value={s.templates[k]} onChange={(e) => setS({ ...s, templates: { ...s.templates, [k]: e.target.value } })} /></>
  );
  return (
    <>
      <div className="grid cards" style={{ marginBottom: 16 }}>
        <div className="card"><h3>E-mail</h3><P ok={I.email.configured} t={I.email.configured ? "Envio automático ativo" : "Modo manual"} />
          <p className="mut sm12">{I.email.configured ? `Remetente: ${I.email.from}` : "Defina SMTP_HOST, SMTP_USER, SMTP_PASS e SMTP_FROM no servidor."}</p>
          <button className="btn sm" onClick={() => test("email")} disabled={!I.email.configured}>Enviar e-mail de teste</button></div>
        <div className="card"><h3>WhatsApp</h3><P ok={I.whatsapp.configured} t={I.whatsapp.configured ? `Ativo · ${I.whatsapp.provider}` : "Modo manual"} />
          <p className="mut sm12">{I.whatsapp.configured ? "As mensagens saem pelo seu provedor." : "Defina WHATSAPP_PROVIDER (zapi, evolution ou cloud) e as chaves no servidor."}</p>
          <div className="row"><input placeholder="Seu WhatsApp para teste" value={testTo} onChange={(e) => setTestTo(e.target.value)} /><button className="btn sm" onClick={() => test("whatsapp")} disabled={!I.whatsapp.configured || !testTo}>Testar</button></div></div>
        <div className="card"><h3>SAP</h3><P ok={I.sap.configured} t={I.sap.configured ? "Conectado por Service Layer" : "Modo manual"} />
          <p className="mut sm12">{I.sap.configured ? "Importa itens, solicitante, setor, data e tipo pelo número da SC." : "Defina SAP_B1_URL, SAP_B1_COMPANY_DB, SAP_B1_USER e SAP_B1_PASSWORD. Sem isso, você cola os itens de cada SC."}</p>
          <button className="btn sm" onClick={() => test("sap")} disabled={!I.sap.configured}>Testar conexão</button></div>
      </div>
      <div className="card" style={{ marginBottom: 16 }}>
        <h3>Geral</h3>
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 10 }}>
          <div><label>Seu nome (assinatura)</label><input value={s.buyerName} onChange={(e) => setS({ ...s, buyerName: e.target.value })} /></div>
          <div><label>Empresa</label><input value={s.companyName} onChange={(e) => setS({ ...s, companyName: e.target.value })} /></div>
          <div><label>Seu e-mail (respostas e avisos)</label><input type="email" value={s.buyerEmail} onChange={(e) => setS({ ...s, buyerEmail: e.target.value })} /></div>
          <div><label>E-mail do financeiro</label><input type="email" value={s.financeEmail} onChange={(e) => setS({ ...s, financeEmail: e.target.value })} /></div>
          <div><label>Prazo padrão de resposta (dias)</label><input type="number" min={1} value={s.defaultDeadlineDays} onChange={(e) => setS({ ...s, defaultDeadlineDays: Number(e.target.value) || 1 })} /></div>
        </div>
        <label>Pesos do comparativo (somam 100%) {total !== 100 && <b style={{ color: "#B42318" }}>— soma atual {total}%</b>}</label>
        <div className="row">
          {(["price", "delivery", "payment"] as const).map((k) => <div key={k}><label>{{ price: "Preço", delivery: "Prazo", payment: "Pagamento" }[k]} (%)</label><input type="number" min={0} max={100} value={s.weights[k]} onChange={(e) => setS({ ...s, weights: { ...s.weights, [k]: Number(e.target.value) || 0 } })} /></div>)}
        </div>
      </div>
      <div className="card">
        <h3>Mensagens</h3>
        <p className="mut sm12">Campos: {"{contato} {fornecedor} {sc} {titulo} {itens} {n_itens} {prazo} {link} {comprador} {empresa} {observacao}"}</p>
        <label>Assunto do e-mail</label><input value={s.templates.emailSubject} onChange={(e) => setS({ ...s, templates: { ...s.templates, emailSubject: e.target.value } })} />
        {tpl("emailBody", "Corpo do e-mail", 9)}
        {tpl("whatsapp", "WhatsApp")}
        {tpl("reminderWhatsapp", "Lembrete por WhatsApp", 3)}
        {I.whatsapp.provider === "cloud" && <p className="mut sm12">Cloud API (Meta): as mensagens saem pelo modelo aprovado, com 4 variáveis: {"{{1}}"} contato, {"{{2}}"} SC e título, {"{{3}}"} prazo, {"{{4}}"} link.</p>}
        <div className="row" style={{ marginTop: 14, justifyContent: "flex-end" }}><button className="btn p" style={{ flex: "0 0 auto" }} disabled={total !== 100} onClick={save}>Salvar configurações</button></div>
      </div>
    </>
  );
}
