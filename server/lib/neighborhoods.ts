type NodePoint = { name: string; lat: number; lng: number };
type LatLng = { lat: number; lng: number };

const ENDPOINT = "https://overpass.openstreetmap.fr/api/interpreter";
const MAX_KM = 1.5;
const cache = new Map<string, { at: number; nodes: NodePoint[] }>();
const CACHE_MS = 6 * 60 * 60 * 1000;

function km(a: LatLng, b: LatLng) {
  const r = 6371;
  const p = Math.PI / 180;
  const x = (b.lat - a.lat) * p;
  const y = (b.lng - a.lng) * p;
  const h = Math.sin(x / 2) ** 2 + Math.cos(a.lat * p) * Math.cos(b.lat * p) * Math.sin(y / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(h));
}

function nearest(point: LatLng, nodes: NodePoint[]) {
  let best: { name: string; km: number } | null = null;
  for (const node of nodes) {
    const distance = km(point, node);
    if (!best || distance < best.km) best = { name: node.name, km: distance };
  }
  return best && best.km <= MAX_KM ? best : null;
}

async function overpass(query: string) {
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": "obra-agil/1.0 (neighborhood alignment)",
    },
    body: `data=${encodeURIComponent(query)}`,
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) return null;
  return (await response.json()) as { elements?: { lat?: number; lon?: number; tags?: { name?: string; place?: string }; geometry?: { lat: number; lon: number }[] }[] };
}

async function nodesAround(lat: number, lng: number) {
  const key = `${lat.toFixed(1)},${lng.toFixed(1)}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.nodes;
  const pad = 0.12;
  const query = `[out:json][timeout:20];node["place"~"^(suburb|neighbourhood)$"](${lat - pad},${lng - pad},${lat + pad},${lng + pad});out;`;
  const data = await overpass(query).catch(() => null);
  const nodes = (data?.elements ?? [])
    .filter((item) => item.tags?.name && item.lat != null && item.lon != null)
    .map((item) => ({ name: item.tags!.name!.trim(), lat: item.lat!, lng: item.lon! }));
  cache.set(key, { at: Date.now(), nodes });
  return nodes;
}

function closestOnStreet(target: LatLng, geometry: { lat: number; lon: number }[]) {
  let best: { lat: number; lng: number; km: number } | null = null;
  for (let index = 1; index < geometry.length; index += 1) {
    const a = geometry[index - 1]!;
    const b = geometry[index]!;
    const dx = b.lon - a.lon;
    const dy = b.lat - a.lat;
    const denom = dx * dx + dy * dy;
    const t = denom === 0 ? 0 : Math.max(0, Math.min(1, ((target.lng - a.lon) * dx + (target.lat - a.lat) * dy) / denom));
    const point = { lat: a.lat + t * dy, lng: a.lon + t * dx };
    const distance = km(target, point);
    if (!best || distance < best.km) best = { ...point, km: distance };
  }
  return best;
}

async function snapToNeighborhood(street: string, bias: string, nodes: NodePoint[]) {
  const target = nodes.find((node) => node.name.localeCompare(bias, "pt-BR", { sensitivity: "base" }) === 0);
  if (!target) return null;
  const safe = street.replace(/["\\]/g, "").slice(0, 80);
  if (safe.length < 3) return null;
  const pad = 0.06;
  const query = `[out:json][timeout:20];way["name"="${safe}"]["highway"](${target.lat - pad},${target.lng - pad},${target.lat + pad},${target.lng + pad});out geom;`;
  const data = await overpass(query).catch(() => null);
  let best: { lat: number; lng: number; km: number } | null = null;
  for (const way of data?.elements ?? []) {
    const hit = closestOnStreet(target, way.geometry ?? []);
    if (hit && (!best || hit.km < best.km)) best = hit;
  }
  if (!best || best.km > 1.2) return null;
  return { lat: best.lat, lng: best.lng };
}

export async function alignNeighborhood(input: { lat: number; lng: number; street?: string; bias?: string }) {
  const nodes = await nodesAround(input.lat, input.lng).catch(() => []);
  const snapped = input.street && input.bias ? await snapToNeighborhood(input.street, input.bias, nodes).catch(() => null) : null;
  const point = snapped ?? { lat: input.lat, lng: input.lng };
  const named = nearest(point, nodes);
  return { name: named?.name ?? null, lat: point.lat, lng: point.lng };
}
