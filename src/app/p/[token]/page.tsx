"use client";
import { use, useEffect, useMemo, useState } from "react";
import { dateBR, money2, parseNumberBR } from "@/lib/format";

interface PItem { id: number; description: string; code: string; qty: number; unit: string; notes: string }
interface Portal {
  company: string; buyer: string; supplier: string; contact: string; sc: string; title: string; type: string;
  deadline: string | null; note: string; closed: string | null; declined: boolean; responded: boolean;
  items: PItem[]; files: { id: number; name: string; size: number }[];
  previous: null | { deliveryDays: number | null; paymentDays: number | null; freightType: string; freightCost: number; validityDays: number | null; supplierNotes: string; items: { itemId: number; attends: boolean; unitPrice: number; brand: string; notes: string }[] };
  defaultPaymentDays: number;
}
interface Line { attends: boolean; price: string; brand: string; notes: string }

const PAY = [0, 7, 14, 21, 28, 30, 45, 60];
const qtyFmt = (n: number) => (Number.isInteger(n) ? String(n) : String(n).replace(".", ","));

export default function PortalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [d, setD] = useState<Portal | null>(null);
  const [err, setErr] = useState("");
  const [lines, setLines] = useState<Record<number, Line>>({});
  const [delivery, setDelivery] = useState("");
  const [payment, setPayment] = useState("28");
  const [freightType, setFreightType] = useState("CIF");
  const [freight, setFreight] = useState("");
  const [validity, setValidity] = useState("15");
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<"" | "ok" | "declined">("");
  const [editing, setEditing] = useState(true);

  useEffect(() => {
    fetch(`/api/portal/${token}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Link inválido");
        return j as Portal;
      })
      .then((j) => {
        setD(j);
        const init: Record<number, Line> = {};
        for (const it of j.items) {
          const p = j.previous?.items.find((x) => x.itemId === it.id);
          init[it.id] = p
            ? { attends: p.attends, price: p.unitPrice ? String(p.unitPrice).replace(".", ",") : "", brand: p.brand, notes: p.notes }
            : { attends: true, price: "", brand: "", notes: "" };
        }
        setLines(init);
        if (j.previous) {
          setDelivery(j.previous.deliveryDays != null ? String(j.previous.deliveryDays) : "");
          setPayment(j.previous.paymentDays != null ? String(j.previous.paymentDays) : "28");
          setFreightType(j.previous.freightType);
          setFreight(j.previous.freightCost ? String(j.previous.freightCost).replace(".", ",") : "");
          setValidity(j.previous.validityDays != null ? String(j.previous.validityDays) : "15");
          setNotes(j.previous.supplierNotes);
          setEditing(false);
        } else setPayment(String(j.defaultPaymentDays));
      })
      .catch((e) => setErr(e.message));
  }, [token]);

  const total = useMemo(() => {
    if (!d) return 0;
    const items = d.items.reduce((a, it) => (lines[it.id]?.attends ? a + parseNumberBR(lines[it.id].price) * it.qty : a), 0);
    return items + (freightType === "FOB" ? parseNumberBR(freight) : 0);
  }, [d, lines, freight, freightType]);

  const set = (id: number, patch: Partial<Line>) => setLines((l) => ({ ...l, [id]: { ...l[id], ...patch } }));

  async function submit() {
    if (!d) return;
    setErr("");
    if (delivery === "") return setErr("Informe o prazo de entrega (em dias).");
    setBusy(true);
    const payload = {
      items: d.items.map((it) => ({ itemId: it.id, attends: lines[it.id].attends, unitPrice: lines[it.id].price, brand: lines[it.id].brand, notes: lines[it.id].notes })),
      deliveryDays: delivery, paymentDays: payment, freightType, freightCost: freight, validityDays: validity, supplierNotes: notes,
    };
    const fd = new FormData();
    fd.set("payload", JSON.stringify(payload));
    files.forEach((f) => fd.append("files", f));
    const r = await fetch(`/api/portal/${token}`, { method: "POST", body: fd });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setErr(j.error || "Não foi possível enviar. Tente novamente.");
    setDone("ok");
    window.scrollTo({ top: 0 });
  }

  async function decline() {
    const reason = prompt("Quer informar o motivo? (opcional)") ?? null;
    if (reason === null) return;
    setBusy(true);
    const r = await fetch(`/api/portal/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decline: true, reason }) });
    setBusy(false);
    if (r.ok) setDone("declined");
    else setErr((await r.json().catch(() => ({}))).error || "Erro");
  }

  const Head = () => (
    <div className="hd">
      <span className="mark"><svg className="i" style={{ stroke: "#fff", width: 15, height: 15 }} viewBox="0 0 24 24"><path d="M5 12l4 4 10-10" /></svg></span>
      {d?.company ?? "Cotação"}
    </div>
  );

  if (err && !d) return <div className="portal"><div className="card"><b>Não foi possível abrir esta cotação</b><p className="mut">{err}</p></div></div>;
  if (!d) return <div className="portal"><p className="mut">Carregando…</p></div>;

  if (done) {
    return (
      <div className="portal">
        <Head />
        <div className="card">
          <h3>{done === "ok" ? "Proposta enviada. Obrigado!" : "Resposta registrada"}</h3>
          <p className="mut">
            {done === "ok"
              ? `Recebemos a proposta de ${d.supplier} para a cotação ${d.sc}. Total: ${money2(total)}. Se precisar corrigir algum valor, abra este mesmo link novamente até ${dateBR(d.deadline)}.`
              : "Avisamos o comprador que vocês não vão cotar desta vez."}
          </p>
        </div>
      </div>
    );
  }

  const readOnly = !!d.closed || d.declined || (d.responded && !editing);
  return (
    <div className="portal">
      <Head />
      <h1 style={{ fontSize: 21 }}>Cotação {d.sc} · {d.title || "Solicitação de compra"}</h1>
      <p className="sub">
        Olá{d.contact ? `, ${d.contact}` : ""}! {d.buyer} pede o seu preço. Responda até <b>{dateBR(d.deadline)}</b>.
      </p>
      {d.note && <div className="notice">{d.note}</div>}
      {d.closed && <div className="notice w">{d.closed}</div>}
      {d.declined && <div className="notice">Você informou que não vai cotar. Se mudou de ideia, fale com o comprador.</div>}
      {d.responded && !d.closed && !editing && (
        <div className="notice">Sua proposta já foi enviada ({money2(total)}). <button className="btn sm" onClick={() => setEditing(true)} style={{ marginLeft: 8 }}>Corrigir valores</button></div>
      )}
      {d.files.length > 0 && (
        <div className="card" style={{ marginBottom: 14 }}>
          <h3>Anexos da solicitação</h3>
          {d.files.map((f) => (
            <div key={f.id}><a href={`/api/portal/${token}/file/${f.id}`} className="b600" style={{ color: "var(--blue)" }}>{f.name}</a> <span className="mut sm12">{(f.size / 1024).toFixed(0)} KB</span></div>
          ))}
        </div>
      )}

      {d.items.map((it, i) => {
        const l = lines[it.id];
        if (!l) return null;
        return (
          <div className={`it ${l.attends ? "" : "off"}`} key={it.id}>
            <div className="row top">
              <div>
                <b>{i + 1}. {it.description}</b>
                <div className="mut sm12">{qtyFmt(it.qty)} {it.unit}{it.code ? ` · cód. ${it.code}` : ""}{it.notes ? ` · ${it.notes}` : ""}</div>
              </div>
              <label style={{ display: "flex", gap: 6, alignItems: "center", margin: 0, flex: "0 0 auto", color: "var(--tx)" }}>
                <input type="checkbox" className="chk" disabled={readOnly} checked={l.attends} onChange={(e) => set(it.id, { attends: e.target.checked })} />Atendo
              </label>
            </div>
            {l.attends && (
              <div className="grid2" style={{ marginTop: 8 }}>
                <div>
                  <label>Preço unitário (R$)</label>
                  <input inputMode="decimal" placeholder="0,00" disabled={readOnly} value={l.price} onChange={(e) => set(it.id, { price: e.target.value })} />
                  <div className="mut sm12" style={{ marginTop: 3 }}>Subtotal: <b className="mono">{money2(parseNumberBR(l.price) * it.qty)}</b></div>
                </div>
                <div>
                  <label>Marca / observação</label>
                  <input disabled={readOnly} value={l.brand} onChange={(e) => set(it.id, { brand: e.target.value })} placeholder="Opcional" />
                </div>
              </div>
            )}
          </div>
        );
      })}

      <div className="card" style={{ marginTop: 14 }}>
        <h3>Condições</h3>
        <div className="grid2">
          <div><label>Prazo de entrega (dias)</label><input inputMode="numeric" disabled={readOnly} value={delivery} onChange={(e) => setDelivery(e.target.value.replace(/\D/g, ""))} /></div>
          <div>
            <label>Pagamento</label>
            <select disabled={readOnly} value={payment} onChange={(e) => setPayment(e.target.value)}>
              {[...new Set([...PAY, Number(payment)])].sort((a, b) => a - b).map((p) => <option key={p} value={p}>{p === 0 ? "À vista" : `${p} dias`}</option>)}
            </select>
          </div>
          <div>
            <label>Frete</label>
            <select disabled={readOnly} value={freightType} onChange={(e) => setFreightType(e.target.value)}>
              <option value="CIF">CIF — incluso no preço</option>
              <option value="FOB">FOB — cobrado à parte</option>
            </select>
          </div>
          {freightType === "FOB" && <div><label>Valor do frete (R$)</label><input inputMode="decimal" disabled={readOnly} value={freight} onChange={(e) => setFreight(e.target.value)} /></div>}
          <div><label>Validade da proposta (dias)</label><input inputMode="numeric" disabled={readOnly} value={validity} onChange={(e) => setValidity(e.target.value.replace(/\D/g, ""))} /></div>
        </div>
        <label>Observações</label>
        <textarea rows={3} disabled={readOnly} value={notes} onChange={(e) => setNotes(e.target.value)} />
        {!readOnly && (
          <>
            <label>Anexar proposta (PDF, imagem ou planilha — opcional)</label>
            <input type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.xlsx,.xls,.docx,.doc" onChange={(e) => setFiles([...(e.target.files ?? [])])} />
          </>
        )}
      </div>

      {err && <div className="notice w" role="alert">{err}</div>}
      {!readOnly && (
        <div className="tot">
          <div><div className="mut sm12">Total da proposta</div><b style={{ fontSize: 20 }} className="mono">{money2(total)}</b></div>
          <div style={{ display: "flex", gap: 8 }}>
            {!d.responded && <button className="btn" disabled={busy} onClick={decline}>Não vou cotar</button>}
            <button className="btn g" disabled={busy} onClick={submit}>{busy ? "Enviando…" : d.responded ? "Salvar correção" : "Enviar proposta"}</button>
          </div>
        </div>
      )}
    </div>
  );
}
