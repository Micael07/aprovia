// Sessão por senha única (cookie assinado com HMAC). Usa Web Crypto: roda no proxy e nas rotas.
export const COOKIE = "aprovia_session";
const enc = new TextEncoder();

async function hmac(msg: string): Promise<string> {
  const secret = process.env.AUTH_SECRET || "";
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function makeToken(days = 14): Promise<string> {
  const exp = Date.now() + days * 86400000;
  return `${exp}.${await hmac(String(exp))}`;
}

export async function verifyToken(token: string | undefined): Promise<boolean> {
  if (!token || !process.env.AUTH_SECRET) return false;
  const [exp, sig] = token.split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const good = await hmac(exp);
  if (good.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < good.length; i++) diff |= good.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

export async function passwordOk(input: string): Promise<boolean> {
  const real = process.env.APP_PASSWORD || "";
  if (!real) return true;
  const a = await hmac(`pw:${input}`);
  const b = await hmac(`pw:${real}`);
  return a === b;
}
