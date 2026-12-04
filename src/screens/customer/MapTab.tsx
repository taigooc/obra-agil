import { useEffect, useMemo, useRef, useState } from "react";
import { LocateFixed, Search, X } from "lucide-react";
import { categoryLabel } from "../../lib/catalog.ts";
import { brlShort, fold, formatPhone, initials } from "../../lib/format.ts";
import { formatKm } from "../../lib/geo.ts";
import { useNav, usePageState } from "../../lib/nav.tsx";
import { isOpen, originOf, useDB, useMe, useNearby } from "../../lib/store.ts";
import { Img, Rating } from "../../ui/controls.tsx";
import { MapView, type MapHandle, type MapMarker } from "../../ui/MapView.tsx";

export function MapTab() {
  const db = useDB();
  const me = useMe();
  const nav = useNav();
  const { active } = usePageState();
  const origin = originOf(db, me);
  const { near, all } = useNearby(origin);
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const mapRef = useRef<MapHandle>(null);
  const picked = near.find((item) => item.business.id === selected) ?? null;

  useEffect(() => {
    if (active) document.title = "Mapa · Obi Ágil";
  }, [active]);

  const folded = fold(query.trim());
  const matches = useMemo(() => {
    if (!folded) return near;
    const byItem = new Set(all.filter((listing) => fold(`${listing.item.name} ${listing.item.description}`).includes(folded)).map((listing) => listing.business.id));
    return near.filter(({ business }) => {
      const text = fold(`${business.name} ${business.tagline} ${business.about} ${categoryLabel(business.category)} ${business.address.label}`);
      return text.includes(folded) || byItem.has(business.id);
    });
  }, [all, folded, near]);

  const markers = useMemo<MapMarker[]>(
    () =>
      matches.map(({ business }) => ({
        id: business.id,
        lat: business.address.lat,
        lng: business.address.lng,
        label: business.name,
        short: initials(business.name),
      })),
    [matches],
  );

  function selectFromMap(id: string) {
    setSelected((current) => (current === id ? null : id));
    mapRef.current?.focus(id);
  }

  return (
    <div className={`absolute inset-0 overflow-hidden bg-background ${active ? "vt-page" : ""}`}>
      <h1 className="sr-only">Mapa de lojas e serviços</h1>
      <MapView
        ref={mapRef}
        center={origin}
        markers={markers}
        selectedId={selected}
        onSelect={selectFromMap}
        onBackground={() => setSelected(null)}
        fit
        label="Mapa de lojas e serviços"
        className="absolute inset-0"
      />
      <div className="absolute top-3 left-3 z-10 flex w-[min(100%-1.5rem,420px)] flex-col items-start gap-2 lg:left-5" style={{ marginTop: "var(--safe-top)" }}>
        <div className="flex w-full items-center gap-2">
          <p className="glass min-w-0 max-w-[58%] truncate rounded-full px-3 py-2 text-[13px] font-semibold">Lojas e serviços perto de você</p>
          <form
            role="search"
            className="glass flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full px-3"
            onSubmit={(event) => {
              event.preventDefault();
              const first = matches[0];
              if (!first) return;
              setSelected(first.business.id);
              mapRef.current?.focus(first.business.id);
            }}
          >
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar loja ou serviço"
              aria-label="Buscar loja ou serviço"
              className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-muted-foreground"
            />
          </form>
        </div>
        {picked ? (
          <article className="relative w-full rounded-2xl border border-black/8 bg-white text-left shadow-lg">
            <button
              type="button"
              aria-label="Fechar"
              onClick={() => setSelected(null)}
              className="absolute top-2 right-2 z-10 grid size-8 cursor-pointer place-items-center rounded-full bg-white/95 text-foreground shadow-sm"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => nav.push("business", { id: picked.business.id })} className="block max-h-[calc(100dvh-7rem)] w-full cursor-pointer overflow-y-auto text-left">
            <Img src={picked.business.cover} alt="" className="aspect-[16/7] w-full" />
            <span className="block p-3">
              <span className="block text-[18px] leading-6 font-bold">{picked.business.name}</span>
              {picked.business.tagline ? <span className="mt-1 block text-[13px] text-muted-foreground">{picked.business.tagline}</span> : null}
              {picked.business.about ? <span className="mt-2 line-clamp-3 block text-[13px] leading-5">{picked.business.about}</span> : null}
              <span className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted-foreground">
                <Rating value={picked.business.rating} count={picked.business.reviewCount} />
                <span>{formatKm(picked.km)}</span>
                <span>{categoryLabel(picked.business.category)}</span>
                <span>{picked.business.offers === "service" ? "Serviços" : picked.business.offers === "both" ? "Aluguel e serviços" : "Aluguel"}</span>
              </span>
              <span className="mt-2 block text-[12px]">
                <span className={isOpen(picked.business) ? "font-semibold text-success" : "font-semibold text-destructive"}>
                  {isOpen(picked.business) ? `Aberto até ${picked.business.closes}` : `Abre às ${picked.business.opens}`}
                </span>
                <span className="text-muted-foreground"> · Entrega {brlShort(picked.business.deliveryFee)} · até {picked.business.radiusKm} km</span>
              </span>
              <span className="mt-1 block truncate text-[12px] text-muted-foreground">{picked.business.address.label}</span>
              {picked.business.phone ? <span className="mt-1 block text-[12px] font-semibold">{formatPhone(picked.business.phone)}</span> : null}
            </span>
            </button>
          </article>
        ) : null}
      </div>
      <button
        type="button"
        aria-label="Centralizar no meu endereço"
        onClick={() => mapRef.current?.recenter()}
        className="glass absolute right-3 z-10 grid size-11 cursor-pointer place-items-center rounded-full text-primary lg:right-5"
        style={{ bottom: "calc(max(16px, var(--safe-bottom)) + 16px)" }}
      >
        <LocateFixed className="size-[21px]" aria-hidden="true" />
      </button>
    </div>
  );
}
