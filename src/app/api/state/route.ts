import { handle, originOf } from "@/server/http";
import { getSettings, integrations } from "@/server/config";
import { loadCompanyDocs, loadEvents, loadRequests, loadSuppliers } from "@/server/data";
import { refreshTimeBased } from "@/server/service";
import { todayISO } from "@/lib/format";
import type { StateDTO } from "@/lib/types";

export const dynamic = "force-dynamic";

export const GET = handle(async (req: Request) => {
  await refreshTimeBased();
  const [requests, suppliers, docs, events, settings] = await Promise.all([
    loadRequests(),
    loadSuppliers(),
    loadCompanyDocs(),
    loadEvents(40),
    getSettings(),
  ]);
  const state: StateDTO = {
    requests: requests.sort((a, b) => Number(b.sapNumber) - Number(a.sapNumber)),
    suppliers,
    docs,
    events,
    settings,
    integrations: integrations(originOf(req)),
    now: new Date().toISOString(),
    today: todayISO(),
  };
  return state;
});
