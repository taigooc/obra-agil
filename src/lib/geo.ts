import { isNativeShell, requestNative } from "./native.ts";

export type LatLng = { lat: number; lng: number };
export type Address = LatLng & { label: string; detail: string };

export const DEFAULT_ADDRESS: Address = {
  label: "Avenida Paulista, 1578",
  detail: "Bela Vista, São Paulo",
  lat: -23.5614,
  lng: -46.6559,
};

export const presetPlaces: Address[] = [
  DEFAULT_ADDRESS,
  { label: "Rua dos Pinheiros, 870", detail: "Pinheiros, São Paulo", lat: -23.5657, lng: -46.683 },
  { label: "Rua Domingos de Morais, 2200", detail: "Vila Mariana, São Paulo", lat: -23.5935, lng: -46.6365 },
  { label: "Avenida Ibirapuera, 3100", detail: "Moema, São Paulo", lat: -23.6036, lng: -46.666 },
  { label: "Rua Voluntários da Pátria, 300", detail: "Botafogo, Rio de Janeiro", lat: -22.9519, lng: -43.1846 },
  { label: "Avenida do Contorno, 6000", detail: "Savassi, Belo Horizonte", lat: -19.9381, lng: -43.9339 },
  { label: "Rua Comendador Araújo, 500", detail: "Batel, Curitiba", lat: -25.4405, lng: -49.286 },
];

export function distanceKm(a: LatLng, b: LatLng) {
  const r = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(h));
}

export function formatKm(km: number) {
  if (km < 1) return `${Math.max(100, Math.round((km * 1000) / 50) * 50)} m`;
  return `${km.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km`;
}

export function offsetPoint(origin: LatLng, northKm: number, eastKm: number): LatLng {
  return {
    lat: origin.lat + northKm / 111.32,
    lng: origin.lng + eastKm / (111.32 * Math.cos((origin.lat * Math.PI) / 180)),
  };
}

export type Place = Address & {
  street: string;
  number: string;
  area: string;
  city: string;
  state: string;
  cep: string;
  /** The map has this exact door number. Otherwise the pin marks the street and the typed number is kept. */
  exactNumber: boolean;
};

export function formatCep(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  return digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits;
}

export function splitLabel(label: string) {
  const match = label.trim().match(/^(.*?)[,\s]+(\d{1,6}[A-Za-z]?)$/);
  if (!match?.[1] || !match[2]) return { street: label.trim(), number: "" };
  return { street: match[1].trim(), number: match[2] };
}

export function streetLine(street: string, house: string) {
  const name = street.trim();
  const number = house.trim();
  if (!name) return number;
  if (!number || name.includes(number)) return name;
  return `${name}, ${number}`;
}

async function geoGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api${path}`, {
    signal,
    headers: { Accept: "application/json", "X-Requested-With": "obra-agil" },
  });
  if (!response.ok) throw new Error("geo failed");
  return (await response.json()) as T;
}

export async function lookupCep(cep: string, signal?: AbortSignal): Promise<Place | null> {
  const data = await geoGet<{ place: Place | null }>(`/geo/cep?cep=${encodeURIComponent(cep)}`, signal);
  return data.place;
}

export async function locateAddress(
  input: { cep?: string; street?: string; number?: string; area?: string; city?: string; state?: string },
  signal?: AbortSignal,
): Promise<Place[]> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(input)) if (value?.trim()) params.set(key, value.trim());
  const data = await geoGet<{ results: Place[] }>(`/geo/locate?${params}`, signal);
  return data.results;
}

export async function searchPlaces(query: string, signal?: AbortSignal): Promise<Place[]> {
  const data = await geoGet<{ results: Place[] }>(`/geo/search?q=${encodeURIComponent(query)}`, signal);
  return data.results;
}

export async function reverseGeocode(point: LatLng): Promise<Place> {
  return geoGet<Place>(`/geo/reverse?lat=${point.lat}&lng=${point.lng}`);
}


export function withLabel(address: Address): Address {
  if (address.label.trim()) return address;
  return { ...address, label: address.detail.split(",")[0]?.trim() || "Localização atual" };
}

export function currentPosition(): Promise<LatLng> {
  if (isNativeShell()) {
    return requestNative<LatLng>({ type: "locate" }, "location").then(({ lat, lng }) => ({ lat, lng }));
  }
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("unsupported"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({ lat: position.coords.latitude, lng: position.coords.longitude }),
      reject,
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  });
}

export function directionsUrl(point: LatLng) {
  return `https://www.google.com/maps/dir/?api=1&destination=${point.lat},${point.lng}`;
}
