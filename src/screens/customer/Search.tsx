import { useEffect, useState } from "react";
import { categoryLabel, departmentOf, departments } from "../../lib/catalog.ts";
import { useNav } from "../../lib/nav.tsx";
import { actions, originOf, useDB, useMe, type CatalogTemplate, type Listing } from "../../lib/store.ts";
import { ListingRow } from "../../ui/cards.tsx";
import { Button, Chip, EmptyState, Group, SearchField, Segmented } from "../../ui/controls.tsx";
import { CatalogGrid, CategoryRail, FilterBlock, MarketColumns, ProductGrid, StoreStrip } from "../../ui/market.tsx";
import { Page } from "../../ui/Page.tsx";

type Sort = "near" | "price" | "rating";

function CatalogNote({ template }: { template: CatalogTemplate }) {
  return (
    <div className="mt-4 rounded-lg border border-black/8 bg-white p-3">
      <p className="text-[15px] font-semibold">{template.name}</p>
      <p className="text-[12px] text-muted-foreground">{template.category} · {template.kind === "service" ? "serviço" : "aluguel"}</p>
      {template.description && !/ajuste o preço/i.test(template.description) ? <p className="mt-2 text-[13px] leading-5">{template.description}</p> : null}
      <p className="mt-2 text-[12px] leading-5 text-muted-foreground">Este item está no catálogo. Ele fica disponível para alugar ou contratar quando uma loja publica o anúncio.</p>
    </div>
  );
}

export function SearchScreen({ category, query: initialQuery = "" }: { category?: string; query?: string }) {
  const db = useDB();
  const me = useMe();
  const nav = useNav();
  const department = departmentOf(category);
  const [query, setQuery] = useState(initialQuery);
  const [selected, setSelected] = useState<string>(department ? department.id : "all");
  const [exact, setExact] = useState<string | undefined>(department || !category ? undefined : category);
  const [sort, setSort] = useState<Sort>("near");
  const [kind, setKind] = useState<"all" | "product" | "service">("all");
  const [results, setResults] = useState<Listing[] | null>(null);
  const [templates, setTemplates] = useState<CatalogTemplate[] | null>(null);
  const [picked, setPicked] = useState<CatalogTemplate | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const origin = originOf(db, me);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(
      async () => {
        try {
          const group = departmentOf(selected);
          const filters = {
            q: query,
            category: group ? undefined : exact,
            categories: group?.categories,
            kind: kind === "all" ? undefined : kind,
          };
          const [found, catalog] = await Promise.all([
            actions.search(origin, { ...filters, sort }, controller.signal),
            actions.catalog({ ...filters, limit: 48 }).catch(() => ({ templates: [] })),
          ]);
          if (controller.signal.aborted) return;
          setResults(found.sort((a, b) => Number(b.item.available) - Number(a.item.available)));
          setTemplates(catalog.templates);
          setPicked((current) => (current && catalog.templates.some((item) => item.id === current.id) ? current : null));
          setFailed(false);
        } catch {
          if (!controller.signal.aborted) setFailed(true);
        }
      },
      query ? 300 : 0,
    );
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query, selected, exact, sort, kind, origin.lat, origin.lng, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  const openTemplate = (template: CatalogTemplate) => {
    setPicked((current) => (current?.id === template.id ? null : template));
  };

  const browsing = !query.trim() && selected === "all" && !exact;
  const title = departmentOf(selected)?.label ?? (exact ? categoryLabel(exact) : "Resultados");
  const remember = () => {
    if (query.trim()) void actions.addRecent(query).catch(() => {});
  };

  const openItem = (id: string) => {
    remember();
    nav.push("item", { id });
  };

  return (
    <Page title={title} desktopHeader={false}>
      <MarketColumns
        rail={
          <CategoryRail
            selected={selected}
            onSelect={(id) => {
              setSelected(id);
              setExact(undefined);
              if (id === "all") setKind("all");
            }}
          >
            <FilterBlock title="Tipo">
              {(
                [
                  ["all", "Tudo"],
                  ["product", "Aluguel"],
                  ["service", "Serviços"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setKind(value)}
                  className={`block w-full cursor-pointer py-[3px] text-left hover:text-primary ${kind === value ? "font-semibold text-primary" : ""}`}
                >
                  {label}
                </button>
              ))}
            </FilterBlock>
            <FilterBlock title="Ordenar">
              {(
                [
                  ["near", "Mais perto"],
                  ["price", "Menor preço"],
                  ["rating", "Avaliação"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setSort(value)}
                  className={`block w-full cursor-pointer py-[3px] text-left hover:text-primary ${sort === value ? "font-semibold text-primary" : ""}`}
                >
                  {label}
                </button>
              ))}
            </FilterBlock>
          </CategoryRail>
        }
      >
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="text-[20px] leading-6 font-bold tracking-[-0.02em]">{title}</h1>
          <p className="text-[12px] text-muted-foreground">
            {results ? `${results.length} ${results.length === 1 ? "anúncio" : "anúncios"}` : "Buscando"}
            {templates ? ` · ${templates.length} no catálogo` : ""} · {origin.label}
          </p>
        </div>
        <form
          className="mt-2"
          onSubmit={(event) => {
            event.preventDefault();
            remember();
          }}
        >
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar nesta categoria"
            className="h-8 w-full rounded-md border border-black/10 bg-white px-3 text-[13px] outline-none focus:border-primary"
          />
        </form>
        {results?.length ? <div className="mt-3"><StoreStrip businesses={results.map((listing) => listing.business)} onOpen={(id) => nav.push("business", { id })} /></div> : null}
        {failed ? (
          <p className="mt-6 text-[13px] text-muted-foreground">Não deu para buscar. Tente de novo.</p>
        ) : results === null ? (
          <div className="mt-3 grid grid-cols-4 gap-3" aria-label="Buscando">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="aspect-[3/4] rounded-lg shimmer" />
            ))}
          </div>
        ) : results.length ? (
          <ProductGrid listings={results} onOpen={openItem} />
        ) : (
          <p className="mt-6 text-[13px] text-muted-foreground">Nenhum anúncio publicado com esses filtros.</p>
        )}
        {picked ? <CatalogNote template={picked} /> : null}
        {templates?.length ? (
          <>
            <h2 className="mt-6 text-[15px] font-bold">Catálogo</h2>
            <CatalogGrid templates={templates} selectedId={picked?.id} onOpen={openTemplate} />
          </>
        ) : null}
      </MarketColumns>
      <div className="lg:hidden">
      <SearchField value={query} onChange={setQuery} placeholder="Betoneira, encanador, vestido…" autoFocus={!category} onSubmit={remember} />
      <Segmented
        className="mt-3"
        label="Tipo"
        value={kind}
        onChange={setKind}
        options={[
          { value: "all", label: "Tudo" },
          { value: "product", label: "Aluguel" },
          { value: "service", label: "Serviços" },
        ]}
      />

      <div className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0">
        <Chip selected={selected === "all" && !exact} onClick={() => { setSelected("all"); setExact(undefined); setKind("all"); }}>
          Tudo
        </Chip>
        {departments.map((c) => (
          <Chip key={c.id} selected={selected === c.id} onClick={() => { setSelected(c.id); setExact(undefined); }}>
            {c.label}
          </Chip>
        ))}
      </div>

      {browsing && me.recentSearches.length ? (
        <section className="mt-6">
          <div className="flex items-baseline justify-between px-1">
            <h2 className="type-title3">Buscas recentes</h2>
            <button type="button" onClick={() => void actions.clearRecent().catch(() => {})} className="cursor-pointer type-body text-primary">
              Limpar
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {me.recentSearches.map((term) => (
              <Chip key={term} onClick={() => setQuery(term)}>
                {term}
              </Chip>
            ))}
          </div>
        </section>
      ) : null}

      <Segmented
        label="Ordenar"
        className="mt-6"
        value={sort}
        onChange={setSort}
        options={[
          { value: "near", label: "Mais perto" },
          { value: "price", label: "Menor preço" },
          { value: "rating", label: "Avaliação" },
        ]}
      />

      {failed ? (
        <EmptyState
          mood="sad"
          title="Não deu para buscar"
          text="Confira a internet e tente de novo."
          action={
            <Button size="md" onClick={() => setAttempt((n) => n + 1)}>
              Tentar de novo
            </Button>
          }
        />
      ) : results === null ? (
        <div className="mt-4 flex flex-col gap-2" aria-label="Buscando">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-[86px] rounded-[22px] shimmer" />
          ))}
        </div>
      ) : !results.length && !templates?.length ? (
        <EmptyState mood="think" title="Não achei nada" text={browsing ? "Ainda não há anúncios perto desse endereço." : "Tente outro nome, outro tipo ou outra categoria."} />
      ) : (
        <>
          {results.length ? (
            <Group className="mt-4" footer={`${results.length} ${results.length === 1 ? "anúncio" : "anúncios"} perto de ${origin.label}`}>
              {results.map((l) => (
                <ListingRow
                  key={l.item.id}
                  item={l.item}
                  business={l.business}
                  km={l.km}
                  onClick={() => {
                    remember();
                    nav.push("item", { id: l.item.id });
                  }}
                />
              ))}
            </Group>
          ) : (
            <p className="mt-4 text-[13px] text-muted-foreground">Nenhum anúncio publicado com esses filtros.</p>
          )}
          {picked ? <CatalogNote template={picked} /> : null}
          {templates?.length ? (
            <Group className="mt-4" title="Catálogo" footer="Uma loja publica o anúncio para alugar ou contratar.">
              {templates.map((template) => (
                <button key={template.id} type="button" onClick={() => openTemplate(template)} className="flex w-full cursor-pointer items-center gap-3 border-b border-separator px-4 py-3 text-left last:border-b-0">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[11px] font-semibold text-primary">{template.kind === "service" ? "Serviço" : "Aluguel"}</span>
                    <span className="block type-subhead">{template.name}</span>
                    <span className="block truncate type-footnote text-muted-foreground">{template.category}{template.image ? "" : " · sem foto"}</span>
                  </span>
                </button>
              ))}
            </Group>
          ) : null}
        </>
      )}
      </div>
    </Page>
  );
}
