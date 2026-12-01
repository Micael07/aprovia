"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { STAGES, type RequestDTO, type StateDTO } from "@/lib/types";

export async function api<T = unknown>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const opts: RequestInit = { ...init };
  if (init?.json !== undefined) {
    opts.method = opts.method ?? "POST";
    opts.headers = { "Content-Type": "application/json", ...(init.headers ?? {}) };
    opts.body = JSON.stringify(init.json);
  }
  const r = await fetch(url, opts);
  if (r.status === 401) {
    location.href = "/login";
    throw new Error("Sessão expirada");
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as { error?: string }).error || "Algo deu errado. Tente novamente.");
  return j as T;
}

export const P: Record<string, string> = {
  pnl: "M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z",
  sol: "M9 5h10M9 12h10M9 19h10M4 5h.01M4 12h.01M4 19h.01",
  cot: "M4 6l8 7 8-7M4 6h16v12H4z",
  cmp: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  apr: "M5 12l4 4 10-10",
  adi: "M12 1v22M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6",
  arq: "M3 7h6l2 2h10v10H3z",
  for: "M3 21V8l9-5 9 5v13M9 21v-6h6v6",
  doc: "M7 3h8l4 4v14H7zM15 3v4h4M10 12h6M10 16h6",
  rel: "M21 12A9 9 0 1112 3v9z",
  cfg: "M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z",
};
export const Ic = ({ k }: { k: string }) => (
  <svg className="i" viewBox="0 0 24 24"><path d={P[k]} /></svg>
);

export const Tag = ({ stage }: { stage: number }) => <span className={`tag e${stage}`}>{STAGES[stage]}</span>;

export function Modal({ children, onClose, wide }: { children: React.ReactNode; onClose: () => void; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div className="ov" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="mod" role="dialog" aria-modal="true" style={wide ? { width: "min(1040px,100%)" } : undefined}>{children}</div>
    </div>
  );
}

interface Ctx {
  st: StateDTO;
  reload: () => Promise<void>;
  toast: (t: string) => void;
  openSc: (id: number, tab?: string) => void;
  go: (k: string) => void;
  run: <T>(fn: () => Promise<T>, ok?: string) => Promise<T | undefined>;
}
export const StoreCtx = createContext<Ctx>(null as unknown as Ctx);
export const useStore = () => useContext(StoreCtx);

export function useToast() {
  const [msg, setMsg] = useState("");
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toast = useCallback((m: string) => {
    setMsg(m);
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(() => setMsg(""), 3200);
  }, []);
  return { msg, toast };
}

export function download(url: string) {
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export const copy = (text: string, toast: (t: string) => void, ok = "Copiado") =>
  navigator.clipboard.writeText(text).then(() => toast(ok), () => toast("Não foi possível copiar"));

export const stageNow = (r: RequestDTO) => r.stage;
export const kb = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
