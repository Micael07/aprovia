"use client";
import { useState } from "react";

export default function Login() {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function go(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const r = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: pw }) });
    if (r.ok) location.href = "/";
    else {
      setErr((await r.json().catch(() => ({}))).error || "Não foi possível entrar");
      setBusy(false);
    }
  }
  return (
    <div className="logo-login">
      <form className="card" onSubmit={go} style={{ width: "min(360px,100%)" }}>
        <div className="hd">
          <span className="mark"><svg className="i" style={{ stroke: "#fff", width: 15, height: 15 }} viewBox="0 0 24 24"><path d="M5 12l4 4 10-10" /></svg></span>
          Aprovia
        </div>
        <label htmlFor="pw">Senha de acesso</label>
        <input id="pw" type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} />
        {err && <p className="sm12" style={{ color: "#B42318" }}>{err}</p>}
        <button className="btn p" style={{ width: "100%", marginTop: 14 }} disabled={busy || !pw}>Entrar</button>
      </form>
    </div>
  );
}
