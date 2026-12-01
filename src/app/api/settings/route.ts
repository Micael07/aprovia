import { handle } from "@/server/http";
import { getSettings, saveSettings } from "@/server/config";
import { HttpError } from "@/server/service";

export const GET = handle(async () => getSettings());

export const PUT = handle(async (req: Request) => {
  const b = await req.json();
  const w = b.weights;
  if (w && Math.round(Number(w.price) + Number(w.delivery) + Number(w.payment)) !== 100) throw new HttpError(400, "Os pesos precisam somar 100%.");
  return saveSettings(b);
});
