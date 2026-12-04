import { useEffect, useRef, useState, type FormEvent } from "react";
import { LocateFixed, MapPin } from "lucide-react";
import { currentPosition, reverseGeocode, searchPlaces, type Address, type LatLng } from "../../lib/geo.ts";
import { useNav, usePageState } from "../../lib/nav.tsx";
import { originOf, useDB, useMe } from "../../lib/store.ts";
import { MapView, type MapHandle } from "../../ui/MapView.tsx";
import { chooseAddress } from "./Explore.tsx";

export function LocationMap() {
  const db = useDB();
  const me = useMe();
  const nav = useNav();
  const { active } = usePageState();
  const origin = originOf(db, me);
  const [draft, setDraft] = useState<Address | null>(null);
  const [cep, setCep] = useState("");
  const [street, setStreet] = useState("");
  const [number, setNumber] = useState("");
  const [area, setArea] = useState("");
  const [city, setCity] = useState("");
  const [found, setFound] = useState<Address[]>([]);
  const [looking, setLooking] = useState(false);
  const placeToken = useRef(0);
  const placeTimer = useRef(0);
  const mapRef = useRef<MapHandle>(null);

  useEffect(() => {
    if (active) document.title = "Endereço · Obi Ágil";
  }, [active]);

  useEffect(() => {
    const digits = cep.replace(/\D/g, "");
    if (digits.length !== 8) return;
    const controller = new AbortController();
    void fetch(`https://brasilapi.com.br/api/cep/v1/${digits}`, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { street?: string; neighborhood?: string; city?: string } | null) => {
        if (!data) return;
        if (data.street) setStreet(data.street);
        if (data.neighborhood) setArea(data.neighborhood);
        if (data.city) setCity(data.city);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [cep]);

  function previewOrigin(point: LatLng) {
    window.clearTimeout(placeTimer.current);
    placeTimer.current = window.setTimeout(() => {
      const token = ++placeToken.current;
      void reverseGeocode(point)
        .catch(() => ({ label: "Ponto no mapa", detail: "", lat: point.lat, lng: point.lng }))
        .then((address) => {
          if (token !== placeToken.current) return;
          const next = { ...address, lat: point.lat, lng: point.lng };
          setDraft(next);
          setStreet(next.label);
          setNumber("");
          setArea("");
          setCity(next.detail);
        });
    }, 350);
  }

  async function confirm(address: Address) {
    await chooseAddress(address);
    nav.pop();
  }

  async function searchAddress(event: FormEvent) {
    event.preventDefault();
    const query = [street, number, area, city, cep].map((part) => part.trim()).filter(Boolean).join(", ");
    if (draft && street.trim() === draft.label) {
      await confirm(draft);
      return;
    }
    if (query.length < 3) return;
    setLooking(true);
    try {
      const results = await searchPlaces(query);
      setFound(results);
      if (results.length === 1) await confirm(results[0]);
    } catch {
      setFound([]);
    } finally {
      setLooking(false);
    }
  }

  async function useGps() {
    try {
      const point = await currentPosition();
      mapRef.current?.movePin(point);
      previewOrigin(point);
    } catch {
      setFound([]);
    }
  }

  return (
    <div className={`absolute inset-0 overflow-hidden bg-background ${active ? "vt-page" : ""}`}>
      <h1 className="sr-only">Alterar endereço</h1>
      <MapView ref={mapRef} center={origin} onOrigin={previewOrigin} zoom={15} label="Mapa para escolher o endereço" className="absolute inset-0" />
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 px-3 lg:px-5" style={{ paddingTop: "calc(var(--safe-top) + 10px)" }}>
        <div className="pointer-events-auto flex items-center gap-2">
          <button type="button" onClick={() => nav.pop()} className="glass inline-flex h-9 shrink-0 items-center rounded-full px-3 text-[13px] font-semibold">
            {"< voltar"}
          </button>
          <p className="glass inline-flex h-10 min-w-0 items-center gap-2 rounded-full px-3">
            <MapPin className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate text-[14px] font-semibold">{origin.label}</span>
          </p>
        </div>
        <form onSubmit={(event) => void searchAddress(event)} className="pointer-events-auto mt-2 max-h-[calc(100dvh-5.5rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-black/8 bg-white p-3 shadow-lg">
          <div className="grid grid-cols-2 gap-2">
            <label className="col-span-2 text-[12px] font-semibold text-muted-foreground">
              CEP
              <input
                value={cep}
                inputMode="numeric"
                autoComplete="postal-code"
                placeholder="00000-000"
                onChange={(event) => {
                  const digits = event.target.value.replace(/\D/g, "").slice(0, 8);
                  setCep(digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits);
                }}
                className="mt-1 h-9 w-full rounded-lg border border-black/10 px-2 text-[14px] font-medium text-foreground outline-none focus:border-primary"
              />
            </label>
            <label className="col-span-2 text-[12px] font-semibold text-muted-foreground">
              Rua
              <input value={street} onChange={(event) => setStreet(event.target.value)} className="mt-1 h-9 w-full rounded-lg border border-black/10 px-2 text-[14px] font-medium text-foreground outline-none focus:border-primary" />
            </label>
            <label className="text-[12px] font-semibold text-muted-foreground">
              Número
              <input value={number} onChange={(event) => setNumber(event.target.value)} className="mt-1 h-9 w-full rounded-lg border border-black/10 px-2 text-[14px] font-medium text-foreground outline-none focus:border-primary" />
            </label>
            <label className="text-[12px] font-semibold text-muted-foreground">
              Bairro
              <input value={area} onChange={(event) => setArea(event.target.value)} className="mt-1 h-9 w-full rounded-lg border border-black/10 px-2 text-[14px] font-medium text-foreground outline-none focus:border-primary" />
            </label>
            <label className="col-span-2 text-[12px] font-semibold text-muted-foreground">
              Cidade
              <input value={city} onChange={(event) => setCity(event.target.value)} className="mt-1 h-9 w-full rounded-lg border border-black/10 px-2 text-[14px] font-medium text-foreground outline-none focus:border-primary" />
            </label>
          </div>
          <button type="button" onClick={() => void useGps()} className="mt-2 flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#f4f4f5] px-3 text-[13px] font-semibold">
            <LocateFixed className="size-4 text-primary" aria-hidden="true" />
            Usar minha localização atual
          </button>
          <button type="submit" className="mt-2 h-9 w-full cursor-pointer rounded-full bg-primary text-[13px] font-semibold text-white">
            {looking ? "Buscando…" : "Usar este endereço"}
          </button>
          {found.length > 1 ? (
            <div className="mt-2 max-h-36 overflow-y-auto">
              {found.map((address) => (
                <button
                  key={`${address.label}-${address.lat}`}
                  type="button"
                  onClick={() => void confirm(address)}
                  className="block w-full cursor-pointer truncate py-1.5 text-left text-[13px] hover:text-primary"
                >
                  {address.label}
                  {address.detail ? ` · ${address.detail}` : ""}
                </button>
              ))}
            </div>
          ) : null}
          <p className="mt-2 text-[12px] text-muted-foreground">Arraste o pino e confirme. Este mapa não mostra as lojas.</p>
        </form>
      </div>
    </div>
  );
}
