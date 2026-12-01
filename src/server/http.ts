import { NextResponse } from "next/server";
import { HttpError } from "./service";

export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response | object>) {
  return async (...args: A): Promise<Response> => {
    try {
      const r = await fn(...args);
      return r instanceof Response ? r : NextResponse.json(r);
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
      console.error(e);
      return NextResponse.json({ error: "Erro interno. Tente novamente." }, { status: 500 });
    }
  };
}

export const originOf = (req: Request) => {
  const h = req.headers;
  const host = h.get("x-forwarded-host") || h.get("host");
  const proto = h.get("x-forwarded-proto") || "http";
  return host ? `${proto}://${host}` : new URL(req.url).origin;
};

export const idOf = async (ctx: { params: Promise<{ id: string }> }) => {
  const n = Number((await ctx.params).id);
  if (!Number.isInteger(n)) throw new HttpError(400, "Identificador inválido");
  return n;
};

export function fileResponse(buf: Buffer, name: string, mime: string) {
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": mime,
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
