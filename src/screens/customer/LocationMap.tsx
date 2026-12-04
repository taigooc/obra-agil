import { useEffect, useRef, useState, type FormEvent } from "react";
import { LocateFixed, MapPin } from "lucide-react";
import { currentPosition, formatCep, locateAddress, lookupCep, reverseGeocode, splitLabel, streetLine, type Address, type LatLng, type Place } from "../../lib/geo.ts";
import { useNav, usePageState } from "../../lib/nav.tsx";
import { originOf, useDB, useMe } from "../../lib/store.ts";
import { MapView, type MapHandle } from "../../ui/MapView.tsx";
import { chooseAddress } from "./Explore.tsx";

function foldStreet(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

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
  const [uf, setUf] = useState("");
  const [found, setFound] = useState<Place[]>([]);
  const [hint, setHint] = useState("");
  const [looking, setLooking] = useState(false);
  const placeToken = useRef(0);
  const placeTimer = useRef(0);
  const skipCep = useRef("");
  const mapRef = useRef<MapHandle>(null);

  useEffect(() => {
    if (active) document.title = "Endereço · Obi Ágil";
  }, [active]);

  function applyPlace(place: Place, keepNumber = false, move = true) {
    if (place.lat && place.lng) setDraft(place);
    if (move && place.lat && place.lng) mapRef.current?.movePin(place);
    if (place.street) setStreet(place.street);
    if (place.area) setArea(place.area);
    if (place.city) setCity(place.city);
    if (place.state) setUf(place.state);
    if (place.cep) {
      const formatted = formatCep(place.cep);
      if (formatted !== cep) skipCep.current = formatted;
      setCep(formatted);
    }
    if (place.number) setNumber(place.number);
    else if (!keepNumber) setNumber("");
    setHint(place.number || !keepNumber ? "" : "O mapa não marca esse número. Ele fica salvo no endereço e o pino fica na rua.");
  }

  useEffect(() => {
    const digits = cep.replace(/\D/g, "");
    if (skipCep.current.replace(/\D/g, "") === digits) {
      skipCep.current = "";
      return;
    }
    if (digits.length !== 8) return;
    const controller = new AbortController();
    void lookupCep(digits, controller.signal)
      .then((place) => {
        if (!place || controller.signal.aborted) return;
        applyPlace({ ...place, number: number.trim() || place.number }, Boolean(number.trim()));
      })
      .catch(() => {});
    return () => controller.abort();
  }, [cep]); // eslint-disable-line react-hooks/exhaustive-deps

  function previewOrigin(point: LatLng) {
    window.clearTimeout(placeTimer.current);
    placeTimer.current = window.setTimeout(() => {
      const token = ++placeToken.current;
      void reverseGeocode(point)
        .catch(() => null)
        .then((place) => {
          if (token !== placeToken.current || !place) return;
          const sameStreet = foldStreet(place.street) === foldStreet(street);
          applyPlace(place, sameStreet && Boolean(number.trim()) && !place.number, false);
        });
    }, 350);
  }

  async function confirm(address: Address) {
    await chooseAddress(address);
    nav.pop();
  }

  function currentAddress(): Address | null {
    const parts = splitLabel(street.trim());
    const streetName = parts.number ? parts.street : street.trim();
    const house = number.trim() || parts.number;
    if (!streetName && !draft) return null;
    const label = streetLine(streetName || draft?.label || "", house);
    const detail = [area.trim(), city.trim()].filter(Boolean).join(", ") || draft?.detail || "";
    const point = draft ?? origin;
    return { label, detail, lat: point.lat, lng: point.lng };
  }

  async function searchAddress(event: FormEvent) {
    event.preventDefault();
    const next = currentAddress();
    if (!next) return;
    setLooking(true);
    setHint("");
    try {
      const results = await locateAddress({ cep, street, number, area, city, state: uf });
      setFound(results);
      const match = results[0];
      if (results.length === 1 && match) {
        if (number.trim() && !match.exactNumber) setHint("O mapa não marca esse número. Ele fica salvo no endereço e o pino fica na rua.");
        await confirm(match);
        return;
      }
      if (!results.length) await confirm(next);
    } catch {
      setFound([]);
      await confirm(next);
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
            <label className="text-[12px] font-semibold text-muted-foreground">
              Cidade
              <input value={city} onChange={(event) => setCity(event.target.value)} className="mt-1 h-9 w-full rounded-lg border border-black/10 px-2 text-[14px] font-medium text-foreground outline-none focus:border-primary" />
            </label>
            <label className="text-[12px] font-semibold text-muted-foreground">
              UF
              <input value={uf} maxLength={2} onChange={(event) => setUf(event.target.value.replace(/[^a-zA-Z]/g, "").slice(0, 2).toUpperCase())} className="mt-1 h-9 w-full rounded-lg border border-black/10 px-2 text-[14px] font-medium text-foreground uppercase outline-none focus:border-primary" />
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
          {hint ? <p className="mt-2 text-[12px] leading-5 text-muted-foreground">{hint}</p> : null}
          <p className="mt-2 text-[12px] text-muted-foreground">O CEP completa a rua e o bairro. O número informado é guardado mesmo quando o mapa não tem a porta.</p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Busca por <a className="underline" href="https://www.geoapify.com/" target="_blank" rel="noreferrer">Geoapify</a>. CEP por ViaCEP.
          </p>
        </form>
      </div>
    </div>
  );
}
