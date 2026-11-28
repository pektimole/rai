// Read-only page counts per day. Contains no personal data.
import { getStore } from "@netlify/blobs";

export default async () => {
  const store = getStore({ name: "visits", consistency: "strong" });
  const { blobs } = await store.list();
  const days = {};
  const totals = {};
  for (const { key } of blobs) {
    const [day, page] = key.split("|");
    const n = parseInt((await store.get(key)) || "0", 10) || 0;
    (days[day] ||= {})[page] = n;
    totals[page] = (totals[page] || 0) + n;
  }
  return Response.json({ totals, days }, { headers: { "Cache-Control": "no-store" } });
};

export const config = { path: "/api/stats" };
