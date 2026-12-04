import { config } from "../config.ts";
import { alignNeighborhood } from "./neighborhoods.ts";

export type Place = {
  label: string;
  detail: string;
  lat: number;
  lng: number;
  street: string;
  number: string;
  area: string;
  city: string;
  state: string;
  cep: string;
  exactNumber: boolean;
};

type PostalRecord = {
  cep: string;
  street: string;
  area: string;
  city: string;
  state: string;
  range: NumberRange | null;
};

type NumberRange = { min: number; max: number; side: "even" | "odd" | "both" };

type GeoHit = {
  lat?: number;
  lon?: number;
  street?: string;
  housenumber?: string;
  city?: string;
  state?: string;
  state_code?: string;
  postcode?: string;
  result_type?: string;
};

const STATE_CODE: Record<string, string> = {
  acre: "AC", alagoas: "AL", amapa: "AP", amazonas: "AM", bahia: "BA", ceara: "CE",
  "distrito federal": "DF", "espirito santo": "ES", goias: "GO", maranhao: "MA",
  "mato grosso": "MT", "mato grosso do sul": "MS", "minas gerais": "MG", para: "PA",
  paraiba: "PB", parana: "PR", pernambuco: "PE", piaui: "PI", "rio de janeiro": "RJ",
  "rio grande do norte": "RN", "rio grande do sul": "RS", rondonia: "RO", roraima: "RR",
  "santa catarina": "SC", "sao paulo": "SP", sergipe: "SE", tocantins: "TO",
};

const stateOfCity = new Map<string, string>();

function fold(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

function formatCep(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  return digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits;
}

function streetLine(street: string, house: string) {
  const name = street.trim();
  const number = house.trim();
  if (!name) return number;
  if (!number || name.includes(number)) return name;
  return `${name}, ${number}`;
}

function stateCode(value: string | undefined) {
  if (!value) return "";
  const clean = value.replace(/^BR-/, "").trim();
  if (/^[A-Za-z]{2}$/.test(clean)) return clean.toUpperCase();
  return STATE_CODE[fold(clean)] || "";
}

function parseRange(complement: string): NumberRange | null {
  const text = fold(complement);
  const nums = [...text.matchAll(/\d+/g)].map((item) => Number(item[0]));
  if (!nums.length) return null;
  const side = text.includes("lado par") ? "even" : text.includes("lado impar") ? "odd" : "both";
  if (text.startsWith("ate") || text.includes(" ate ")) return { min: 1, max: Math.max(...nums), side };
  if (text.includes("ao fim") || text.includes("o fim")) return { min: Math.min(...nums), max: Number.POSITIVE_INFINITY, side };
  return { min: Math.min(...nums), max: Math.max(...nums), side };
}

function inRange(house: number, range: NumberRange) {
  if (house < range.min || house > range.max) return false;
  if (range.side === "even") return house % 2 === 0;
  if (range.side === "odd") return house % 2 === 1;
  return true;
}

async function viaCep(cep: string): Promise<PostalRecord | null> {
  const response = await fetch(`https://viacep.com.br/ws/${cep}/json/`, {
    headers: { Accept: "application/json", "User-Agent": "obra-agil/1.0" },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) return null;
  const data = (await response.json()) as { erro?: boolean; cep?: string; logradouro?: string; bairro?: string; localidade?: string; uf?: string; complemento?: string };
  if (data.erro || !data.cep) return null;
  return {
    cep: data.cep,
    street: data.logradouro?.trim() || "",
    area: data.bairro?.trim() || "",
    city: data.localidade?.trim() || "",
    state: data.uf?.trim() || "",
    range: parseRange(data.complemento || ""),
  };
}

async function viaCepStreet(state: string, city: string, street: string): Promise<PostalRecord[]> {
  const response = await fetch(`https://viacep.com.br/ws/${state}/${encodeURIComponent(city)}/${encodeURIComponent(street)}/json/`, {
    headers: { Accept: "application/json", "User-Agent": "obra-agil/1.0" },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) return [];
  const data = (await response.json()) as { cep?: string; logradouro?: string; bairro?: string; localidade?: string; uf?: string; complemento?: string }[];
  if (!Array.isArray(data)) return [];
  return data.filter((item) => item.cep).map((item) => ({
    cep: item.cep || "",
    street: item.logradouro?.trim() || street,
    area: item.bairro?.trim() || "",
    city: item.localidade?.trim() || city,
    state: item.uf?.trim() || state,
    range: parseRange(item.complemento || ""),
  }));
}

async function geoapify(params: URLSearchParams): Promise<GeoHit[]> {
  const key = config.geoapifyKey;
  if (!key) return [];
  params.set("apiKey", key);
  params.set("lang", "pt");
  params.set("format", "json");
  params.set("filter", "countrycode:br");
  const response = await fetch(`https://api.geoapify.com/v1/geocode/search?${params}`, {
    headers: { Accept: "application/json", "User-Agent": "obra-agil/1.0" },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) return [];
  const data = (await response.json()) as { results?: GeoHit[] };
  return data.results ?? [];
}

function fromHit(hit: GeoHit, typedNumber = ""): Place {
  const street = hit.street?.trim() || "";
  const foundNumber = hit.housenumber?.trim() || "";
  const number = foundNumber || typedNumber;
  const city = hit.city?.trim() || "";
  const state = stateCode(hit.state_code || hit.state);
  const exact = Boolean(foundNumber) && (!typedNumber || foundNumber.replace(/\D/g, "") === typedNumber.replace(/\D/g, ""));
  return {
    street,
    number,
    area: "",
    city,
    state,
    cep: formatCep(hit.postcode || ""),
    exactNumber: exact,
    label: streetLine(street, number) || city || "Localização atual",
    detail: city,
    lat: hit.lat ?? 0,
    lng: hit.lon ?? 0,
  };
}

async function geocodeText(text: string, house = "") {
  const params = new URLSearchParams({ text, limit: "5" });
  return (await geoapify(params)).map((hit) => fromHit(hit, house)).filter((place) => place.lat !== 0);
}

async function resolveState(city: string) {
  const key = fold(city);
  const known = stateOfCity.get(key);
  if (known) return known;
  const [hit] = await geocodeText(`${city}, Brasil`);
  if (hit?.state) stateOfCity.set(key, hit.state);
  return hit?.state || "";
}

async function pointFor(record: PostalRecord, house: string) {
  const text = [streetLine(record.street, house), record.area, record.city, record.state, record.cep].filter(Boolean).join(", ");
  const [hit] = await geocodeText(text, house);
  if (!hit) return null;
  return { lat: hit.lat, lng: hit.lng, exact: hit.exactNumber };
}

function postalPlace(record: PostalRecord, point: { lat: number; lng: number } | null, house: string, exact: boolean): Place {
  return {
    street: record.street,
    number: house,
    area: record.area,
    city: record.city,
    state: record.state,
    cep: formatCep(record.cep),
    exactNumber: exact,
    label: streetLine(record.street, house),
    detail: [record.area, record.city].filter(Boolean).join(", "),
    lat: point?.lat ?? 0,
    lng: point?.lng ?? 0,
  };
}

async function mapped(place: Place, bias = "") {
  if (!place.lat || !place.lng) return place;
  const aligned = await alignNeighborhood({ lat: place.lat, lng: place.lng, street: place.street, bias }).catch(() => null);
  if (!aligned) return { ...place, area: "" };
  const area = aligned.name || "";
  return { ...place, area, lat: aligned.lat, lng: aligned.lng, detail: [area, place.city].filter(Boolean).join(", ") };
}

export function readAddressQuery(query: string) {
  const cep = query.match(/\d{5}-?\d{3}/)?.[0]?.replace(/\D/g, "") ?? "";
  const text = query.replace(/\d{5}-?\d{3}/, " ").replace(/\s+/g, " ").trim();
  const parts = text.split(",").map((part) => part.trim()).filter(Boolean);
  let number = "";
  const words: string[] = [];
  for (const part of parts.length ? parts : [text]) {
    if (/^\d{1,6}[A-Za-z]?$/.test(part)) number = number || part;
    else if (part) words.push(part);
  }
  if (!number) {
    const inline = text.match(/^(.*\D)\s+(\d{1,6}[A-Za-z]?)(?:\s+(.+))?$/);
    if (inline?.[1] && inline[2]) return { cep, number: inline[2], street: inline[1].trim(), area: "", city: inline[3]?.trim() || "" };
  }
  return {
    cep,
    number,
    street: words[0] || "",
    area: words.length > 2 ? words.slice(1, -1).join(", ") : "",
    city: words.length > 1 ? words[words.length - 1] || "" : "",
  };
}

export async function lookupCep(cep: string): Promise<Place | null> {
  const digits = cep.replace(/\D/g, "");
  if (digits.length !== 8) return null;
  const record = await viaCep(digits);
  if (!record) return null;
  const point = await pointFor(record, "");
  return mapped(postalPlace(record, point, "", point?.exact ?? false));
}

export async function locateAddress(input: { cep?: string; street?: string; number?: string; area?: string; city?: string; state?: string }): Promise<Place[]> {
  const house = input.number?.trim() || "";
  const houseValue = Number(house.replace(/\D/g, ""));
  const record = input.cep ? await viaCep(input.cep) : null;
  let state = (input.state || record?.state || "").toUpperCase();
  let city = input.city?.trim() || record?.city || "";
  const street = input.street?.trim() || record?.street || "";
  if (!state && city) state = await resolveState(city).catch(() => "");
  let rows: PostalRecord[] = [];
  if (street && city && state) rows = await viaCepStreet(state, city, street).catch(() => []);
  if (houseValue && rows.some((item) => item.range && inRange(houseValue, item.range))) rows = rows.filter((item) => item.range && inRange(houseValue, item.range));
  else if (!rows.length && record) rows = [record];
  const places: Place[] = [];
  for (const item of rows.slice(0, 4)) {
    const point = await pointFor(item, house);
    if (!point) continue;
    places.push(await mapped(postalPlace(item, point, house, point.exact), house ? item.area : ""));
  }
  const ready = places.filter((place) => place.lat !== 0);
  if (ready.length) return ready;
  const typed = [streetLine(street, house), input.area, city, state, input.cep].filter(Boolean).join(", ");
  if (typed.length < 3) return [];
  const hits = await geocodeText(typed, house).catch(() => []);
  return Promise.all(hits.map((hit) => mapped(hit, input.area || "")));
}

export async function searchPlaces(query: string) {
  const read = readAddressQuery(query);
  const located = await locateAddress(read).catch(() => []);
  const seen = new Set<string>();
  const unique = located.filter((item) => {
    const key = `${item.label}|${item.cep}|${item.detail}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return item.lat !== 0;
  });
  if (unique.length) return unique;
  const hits = await geocodeText(query, read.number).catch(() => []);
  return Promise.all(hits.map((hit) => mapped(hit, read.area)));
}

async function nominatimReverse(lat: number, lng: number): Promise<GeoHit | null> {
  const response = await fetch(
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=18&accept-language=pt-BR&lat=${lat}&lon=${lng}`,
    { headers: { Accept: "application/json", "User-Agent": "obra-agil/1.0 (address check)" }, signal: AbortSignal.timeout(8_000) },
  );
  if (!response.ok) return null;
  const data = (await response.json()) as { address?: Record<string, string | undefined> };
  const parts = data.address ?? {};
  const state = (parts["ISO3166-2-lvl4"] || "").replace("BR-", "") || STATE_CODE[fold(parts.state || "")] || "";
  return {
    lat,
    lon: lng,
    street: parts.road || parts.pedestrian || parts.footway || "",
    housenumber: parts.house_number || "",
    city: parts.city || parts.town || parts.village || parts.municipality || "",
    state_code: state,
    postcode: parts.postcode || "",
  };
}

export async function reversePlace(lat: number, lng: number): Promise<Place> {
  const params = new URLSearchParams({ lat: String(lat), lon: String(lng), limit: "1" });
  const key = config.geoapifyKey;
  let hit: GeoHit | undefined;
  if (key) {
    params.set("apiKey", key);
    params.set("lang", "pt");
    params.set("format", "json");
    const response = await fetch(`https://api.geoapify.com/v1/geocode/reverse?${params}`, {
      headers: { Accept: "application/json", "User-Agent": "obra-agil/1.0" },
      signal: AbortSignal.timeout(8_000),
    });
    if (response.ok) hit = ((await response.json()) as { results?: GeoHit[] }).results?.[0];
  }
  if (!hit?.street) hit = (await nominatimReverse(lat, lng).catch(() => null)) ?? hit;
  const base = hit
    ? { ...fromHit(hit), lat, lng }
    : { label: "Ponto no mapa", detail: "", lat, lng, street: "", number: "", area: "", city: "", state: "", cep: "", exactNumber: false };
  const place = await mapped(base);
  if (place.street && place.city && place.state) {
    const rows = await viaCepStreet(place.state, place.city, place.street).catch(() => []);
    const house = Number(place.number.replace(/\D/g, ""));
    const byNumber = house ? rows.find((item) => item.range && inRange(house, item.range)) : undefined;
    const byArea = rows.find((item) => fold(item.area) === fold(place.area));
    const chosen = byNumber || byArea || (rows.length === 1 ? rows[0] : undefined);
    if (chosen) {
      place.cep = formatCep(chosen.cep);
      if (!place.area) place.area = chosen.area;
      place.detail = [place.area, place.city].filter(Boolean).join(", ");
    }
  }
  place.label = streetLine(place.street, place.number) || place.label;
  return place;
}
