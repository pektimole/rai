// Page counter: one number per page per day. No IP, no cookie, no user agent, no profile.
import { getStore } from "@netlify/blobs";

const PAGES = new Set(["/", "/check", "/ledger", "/own", "/guide", "/open", "/legal"]);

export default async (req) => {
  if (req.method !== "POST") return new Response(null, { status: 405 });
  let p = "/";
  try { p = String((JSON.parse(await req.text()) || {}).p || "/"); } catch (e) {}
  p = p.replace(/\.html$/, "").replace(/\/+$/, "") || "/";
  if (p === "/index") p = "/";
  if (!PAGES.has(p)) return new Response(null, { status: 204 });
  const day = new Date().toISOString().slice(0, 10);
  const store = getStore({ name: "visits", consistency: "strong" });
  const key = `${day}|${p}`;
  const cur = parseInt((await store.get(key)) || "0", 10) || 0;
  await store.set(key, String(cur + 1));
  return new Response(null, { status: 204 });
};

export const config = { path: "/api/hit" };
