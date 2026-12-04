import type { ReactNode } from "react";
import { departments } from "../lib/catalog.ts";
import { brlShort } from "../lib/format.ts";
import type { CatalogTemplate, Listing } from "../lib/store.ts";
import type { Business } from "../lib/types.ts";
import { priceUnitLabel } from "./cards.tsx";
import { Avatar, Img } from "./controls.tsx";

export function MarketColumns({ rail, children }: { rail: ReactNode; children: ReactNode }) {
  return (
    <div className="hidden lg:grid lg:grid-cols-[188px_minmax(0,1fr)] lg:items-start lg:gap-6 lg:pt-3">
      {rail}
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function CategoryRail({
  selected,
  onSelect,
  children,
}: {
  selected: string;
  onSelect: (id: string) => void;
  children?: ReactNode;
}) {
  return (
    <aside className="sticky top-3 max-h-[calc(100dvh-7rem)] overflow-y-auto text-[13px] leading-5">
      <p className="mb-1 text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">Categorias</p>
      <RailButton selected={selected === "all"} onClick={() => onSelect("all")}>
        Tudo
      </RailButton>
      {departments.map((department) => (
        <RailButton key={department.id} selected={selected === department.id} onClick={() => onSelect(department.id)}>
          {department.label}
        </RailButton>
      ))}
      {children}
    </aside>
  );
}

function RailButton({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-current={selected ? "true" : undefined}
      onClick={onClick}
      className={`block w-full cursor-pointer truncate py-[3px] text-left hover:text-primary ${selected ? "font-semibold text-primary" : "text-[#171717]"}`}
    >
      {children}
    </button>
  );
}

export function FilterBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-4 border-t border-black/8 pt-3">
      <p className="mb-1 text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">{title}</p>
      {children}
    </div>
  );
}

export function StoreStrip({ businesses, onOpen }: { businesses: Business[]; onOpen: (id: string) => void }) {
  const unique = businesses.filter((business, index) => businesses.findIndex((item) => item.id === business.id) === index).slice(0, 12);
  if (!unique.length) return null;
  return (
    <div className="flex gap-3 overflow-x-auto pb-1">
      {unique.map((business) => (
        <button key={business.id} type="button" onClick={() => onOpen(business.id)} className="flex w-[72px] shrink-0 cursor-pointer flex-col items-center gap-1">
          <Avatar name={business.name} src={business.logo} size={52} />
          <span className="line-clamp-2 w-full text-center text-[11px] leading-tight font-medium">{business.name}</span>
        </button>
      ))}
    </div>
  );
}

export function ProductGrid({ listings, onOpen }: { listings: Listing[]; onOpen: (id: string) => void }) {
  return (
    <div className="mt-3 grid grid-cols-3 gap-3 xl:grid-cols-4 2xl:grid-cols-5">
      {listings.map((listing) => (
        <button
          key={listing.item.id}
          type="button"
          onClick={() => onOpen(listing.item.id)}
          className="flex cursor-pointer flex-col overflow-hidden rounded-lg border border-black/8 bg-white text-left hover:border-primary/40"
        >
          <Img src={listing.item.image} alt="" className="aspect-[4/3]" />
          <span className="flex flex-col gap-0.5 p-2">
            <span className="text-[15px] leading-5 font-bold text-primary">{brlShort(listing.item.price)}</span>
            <span className="text-[11px] text-muted-foreground">{priceUnitLabel(listing.item)}</span>
            <span className="line-clamp-2 min-h-8 text-[13px] leading-4">{listing.item.name}</span>
            <span className="truncate text-[11px] text-muted-foreground">{listing.business.name}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

export function CatalogGrid({ templates, selectedId, onOpen }: { templates: CatalogTemplate[]; selectedId?: string; onOpen: (template: CatalogTemplate) => void }) {
  return (
    <div className="mt-3 grid grid-cols-3 gap-3 xl:grid-cols-4 2xl:grid-cols-5">
      {templates.map((template) => (
        <button
          key={template.id}
          type="button"
          aria-pressed={selectedId === template.id}
          onClick={() => onOpen(template)}
          className={`flex cursor-pointer flex-col overflow-hidden rounded-lg border bg-white text-left hover:border-primary/40 ${selectedId === template.id ? "border-primary" : "border-black/8"}`}
        >
          {template.image ? (
            <Img src={template.image} alt="" fit="contain" className="aspect-[4/3] bg-white" />
          ) : (
            <span className="grid aspect-[4/3] place-items-center bg-[#f4f4f5] px-2 text-center text-[11px] font-semibold text-muted-foreground">Sem foto</span>
          )}
          <span className="flex flex-col gap-0.5 p-2">
            <span className="text-[11px] font-semibold text-primary">{template.kind === "service" ? "Serviço" : "Aluguel"} · catálogo</span>
            <span className="line-clamp-2 min-h-8 text-[13px] leading-4">{template.name}</span>
            <span className="truncate text-[11px] text-muted-foreground">{template.category}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
