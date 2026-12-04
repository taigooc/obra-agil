import { useMemo, useState, type ReactNode } from "react";
import { Clock, Heart, MapPin, Phone, Share, Star, Truck } from "lucide-react";
import { errorMessage } from "../../lib/api.ts";
import { categoryLabel } from "../../lib/catalog.ts";
import { brlShort, formatPhone, plural, timeAgo } from "../../lib/format.ts";
import { directionsUrl, distanceKm, formatKm } from "../../lib/geo.ts";
import { isNativeShell, postNative } from "../../lib/native.ts";
import { useNav } from "../../lib/nav.tsx";
import { actions, businessOf, getDB, isFavorite, isOpen, originOf, retry, useDB, useMe, useRequest } from "../../lib/store.ts";
import { toast } from "../../lib/toast.ts";
import type { Review } from "../../lib/types.ts";
import { ListingRow } from "../../ui/cards.tsx";
import { Avatar, BizLogo, Button, EmptyState, GlassButton, Group, Img, Rating, Row, Segmented, Spinner } from "../../ui/controls.tsx";
import { MapView } from "../../ui/MapView.tsx";
import { Page } from "../../ui/Page.tsx";

type Tab = "items" | "about" | "reviews";

export async function shareLink(title: string) {
  const url = window.location.href;
  if (isNativeShell()) {
    postNative({ type: "share", title: `${title} na Obi Ágil` });
    return;
  }
  try {
    if (navigator.share) {
      await navigator.share({ title, url });
      return;
    }
    await navigator.clipboard.writeText(url);
    toast("Link copiado");
  } catch {
    // Share sheet dismissed.
  }
}

export async function toggleSaved(kind: "item" | "business", id: string) {
  if (!getDB().me) {
    actions.askAuth();
    return;
  }
  try {
    const saved = await actions.toggleFavorite(kind, id);
    toast(saved ? (kind === "item" ? "Equipamento salvo" : "Loja salva") : "Removido dos salvos", "info");
  } catch (error) {
    toast(errorMessage(error), "error");
  }
}

export function PageLoading({ title, status, retryKey }: { title: string; status: string; retryKey: string }) {
  return (
    <Page title={title}>
      {status === "error" ? (
        <EmptyState
          mood="sad"
          title="Não encontrado"
          text="Pode ter sido removido, ou a conexão caiu."
          action={
            <Button size="md" onClick={() => retry(retryKey)}>
              Tentar de novo
            </Button>
          }
        />
      ) : (
        <div className="grid h-60 place-items-center text-muted-foreground" aria-label="Carregando">
          <Spinner className="size-7" />
        </div>
      )}
    </Page>
  );
}

export function BusinessScreen({ id, initialTab = "items" }: { id: string; initialTab?: Tab }) {
  const db = useDB();
  const me = useMe();
  const nav = useNav();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [category, setCategory] = useState("all");
  const [kind, setKind] = useState<"all" | "product" | "service">("all");
  const [sort, setSort] = useState<"recent" | "price" | "name">("recent");
  const key = `business:${id}`;
  const status = useRequest(key, () => actions.loadBusiness(id));
  const business = businessOf(db, id);
  const items = useMemo(
    () =>
      Object.values(db.items)
        .filter((i) => i.businessId === id)
        .sort((a, b) => Number(b.available) - Number(a.available) || b.createdAt - a.createdAt),
    [db.items, id],
  );
  const reviews = db.reviews[id] ?? [];
  const itemCategories = [...new Set(items.map((item) => item.category))];
  const visible = items
    .filter((item) => category === "all" || item.category === category)
    .filter((item) => kind === "all" || item.kind === kind)
    .sort((a, b) => {
      if (sort === "price") return a.price - b.price;
      if (sort === "name") return a.name.localeCompare(b.name, "pt-BR");
      return Number(b.available) - Number(a.available) || b.createdAt - a.createdAt;
    });

  if (!business) return <PageLoading title="Loja" status={status} retryKey={key} />;

  const own = me.businessId === business.id;
  const km = own ? 0 : distanceKm(originOf(db, me), business.address);
  const saved = isFavorite(db, business.id);
  const open = isOpen(business);

  return (
    <Page
      title={business.name}
      desktopHeader={false}
      hero={
        <div className="relative h-[300px] lg:hidden">
          <Img src={business.cover} alt={`Foto de ${business.name}`} className="size-full" />
          <div aria-hidden="true" className="scrim-image absolute inset-0" />
        </div>
      }
      actions={
        <>
          {own ? null : (
            <GlassButton label={saved ? "Remover dos salvos" : "Salvar loja"} pressed={saved} onClick={() => void toggleSaved("business", business.id)}>
              <Heart className={saved ? "fill-badge text-badge" : ""} aria-hidden="true" />
            </GlassButton>
          )}
          <GlassButton label="Compartilhar" onClick={() => shareLink(business.name)}>
            <Share aria-hidden="true" />
          </GlassButton>
        </>
      }
    >
      <div className="hidden lg:grid lg:grid-cols-[minmax(180px,210px)_minmax(0,1fr)] lg:items-start lg:gap-5 lg:pt-4 xl:gap-8">
        <aside className="sticky top-3 max-h-[calc(100dvh-7rem)] overflow-y-auto text-[13px] leading-5">
          <div className="flex items-center gap-2">
            <BizLogo business={business} size={40} />
            <div className="min-w-0">
              <p className="truncate font-bold">{business.name}</p>
              <p className="truncate text-[12px] text-muted-foreground">{own ? "Sua loja" : formatKm(km)}</p>
            </div>
          </div>
          {business.tagline ? <p className="mt-2 text-[12px] text-muted-foreground">{business.tagline}</p> : null}
          <p className={`mt-2 text-[12px] font-semibold ${open ? "text-success" : "text-destructive"}`}>{open ? `Aberto até ${business.closes}` : `Abre às ${business.opens}`}</p>
          <div className="mt-3 flex gap-2">
            {own ? null : (
              <GlassButton label={saved ? "Remover dos salvos" : "Salvar loja"} pressed={saved} onClick={() => void toggleSaved("business", business.id)}>
                <Heart className={saved ? "fill-badge text-badge" : ""} aria-hidden="true" />
              </GlassButton>
            )}
            <GlassButton label="Compartilhar" onClick={() => shareLink(business.name)}>
              <Share aria-hidden="true" />
            </GlassButton>
          </div>
          <div className="mt-4 border-t border-black/8 pt-3">
            <p className="mb-1 text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">Anúncios</p>
            <FilterLink selected={tab === "items" && category === "all"} onClick={() => { setTab("items"); setCategory("all"); }}>Todos ({items.length})</FilterLink>
            {itemCategories.map((id) => (
              <FilterLink key={id} selected={tab === "items" && category === id} onClick={() => { setTab("items"); setCategory(id); }}>
                {categoryLabel(id) === "Buscar" ? id : categoryLabel(id)}
              </FilterLink>
            ))}
          </div>
          <div className="mt-4 border-t border-black/8 pt-3">
            <p className="mb-1 text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">Tipo</p>
            <FilterLink selected={kind === "all"} onClick={() => { setTab("items"); setKind("all"); }}>Tudo</FilterLink>
            <FilterLink selected={kind === "product"} onClick={() => { setTab("items"); setKind("product"); }}>Aluguel</FilterLink>
            <FilterLink selected={kind === "service"} onClick={() => { setTab("items"); setKind("service"); }}>Serviços</FilterLink>
          </div>
          <div className="mt-4 border-t border-black/8 pt-3">
            <FilterLink selected={tab === "about"} onClick={() => setTab("about")}>Sobre a loja</FilterLink>
            <FilterLink selected={tab === "reviews"} onClick={() => setTab("reviews")}>Avaliações ({business.reviewCount})</FilterLink>
          </div>
        </aside>
        <div className="min-w-0">
          {tab === "items" ? (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <div>
                  <h1 className="text-[22px] leading-7 font-bold tracking-[-0.02em]">{business.name}</h1>
                  <p className="text-[13px] text-muted-foreground">{visible.length} {visible.length === 1 ? "anúncio" : "anúncios"}</p>
                </div>
                <label className="text-[12px] text-muted-foreground">
                  Ordenar por{" "}
                  <select value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} className="ml-1 h-8 rounded-md border border-black/10 bg-white px-2 text-[13px] font-semibold text-foreground">
                    <option value="recent">Mais recentes</option>
                    <option value="price">Menor preço</option>
                    <option value="name">Nome</option>
                  </select>
                </label>
              </div>
              {visible.length ? (
                <div className="mt-3 grid grid-cols-2 gap-3 xl:grid-cols-3 2xl:grid-cols-5">
                  {visible.map((item) => (
                    <button key={item.id} type="button" onClick={() => nav.push("item", { id: item.id })} className="flex cursor-pointer flex-col overflow-hidden rounded-lg border border-black/8 bg-white text-left hover:border-primary/40">
                      <Img src={item.image} alt="" className="aspect-square" />
                      <span className="flex flex-col gap-0.5 p-2">
                        <span className="text-[16px] leading-5 font-bold text-primary">{brlShort(item.price)}</span>
                        <span className="text-[11px] text-muted-foreground">{item.kind === "service" ? "serviço" : "por dia"}</span>
                        <span className="line-clamp-2 min-h-8 text-[13px] leading-4">{item.name}</span>
                        {item.available ? null : <span className="text-[11px] font-semibold text-destructive">Indisponível</span>}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="mt-6 text-[13px] text-muted-foreground">Nenhum anúncio com esses filtros.</p>
              )}
            </>
          ) : null}
          {tab === "about" ? <AboutPanel business={business} /> : null}
          {tab === "reviews" ? <ReviewsPanel business={business} reviews={reviews} /> : null}
        </div>
      </div>
      <div className="relative -mx-4 -mt-10 rounded-t-[34px] bg-background px-4 pt-1 lg:hidden">
        <BizLogo business={business} size={78} className="-mt-10 ring-4 ring-background elev-2" />
        <h1 className="mt-3 type-title1">{business.name}</h1>
        {business.tagline ? <p className="type-subhead text-muted-foreground">{business.tagline}</p> : null}
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 type-subhead">
          <Rating value={business.rating} count={business.reviewCount} />
          {own ? null : <span className="text-muted-foreground">{formatKm(km)}</span>}
          <span className={open ? "font-semibold text-success" : "font-semibold text-destructive"}>
            {open ? `Aberto até ${business.closes}` : `Abre às ${business.opens}`}
          </span>
        </div>
        {own ? (
          <p className="mt-3 rounded-[16px] bg-tint px-3 py-2 type-footnote font-semibold text-primary">É assim que os clientes veem a sua loja.</p>
        ) : null}
      </div>

      <Segmented
        label="Seções da loja"
        className="mt-5 lg:hidden"
        value={tab}
        onChange={setTab}
        options={[
          { value: "items", label: `Itens (${items.length})` },
          { value: "about", label: "Sobre" },
          { value: "reviews", label: "Avaliações" },
        ]}
      />

      {tab === "items" ? (
        items.length ? (
          <>
            <Group className="mt-4 lg:hidden">
              {items.map((item) => (
                <ListingRow key={item.id} item={item} business={business} showBusiness={false} onClick={() => nav.push("item", { id: item.id })} />
              ))}
            </Group>
          </>
        ) : status === "loading" ? (
          <div className="grid h-40 place-items-center text-muted-foreground">
            <Spinner />
          </div>
        ) : (
          <EmptyState mood="think" title="Estoque vazio" text="Esta loja ainda não cadastrou equipamentos." />
        )
      ) : null}

      {tab === "about" ? (
        <div className="lg:hidden">
          {business.about ? <p className="mt-5 rounded-[22px] bg-card p-4 type-body">{business.about}</p> : null}
          <Group>
            <Row icon={MapPin} tone="orange" title={business.address.label} subtitle={business.address.detail} chevron href={directionsUrl(business.address)} />
            {business.phone ? <Row icon={Phone} tone="green" title={`+55 ${formatPhone(business.phone)}`} href={`tel:+55${business.phone}`} /> : null}
            <Row icon={Clock} tone="blue" title="Horário" value={business.opens === "00:00" && business.closes === "23:59" ? "24 horas" : `${business.opens} às ${business.closes}`} />
            <Row icon={Truck} tone="indigo" title="Entrega" value={`Até ${business.radiusKm} km · ${brlShort(business.deliveryFee)}`} />
          </Group>
          <div className="mt-4 h-[180px] overflow-hidden rounded-[22px]">
            <MapView center={business.address} interactive={false} zoom={15} label={`Mapa com ${business.name}`} className="size-full" />
          </div>
        </div>
      ) : null}

      {tab === "reviews" ? (
        <div className="lg:hidden">
          <div className="mt-5 flex items-center gap-4 rounded-[22px] bg-card p-4">
            <span className="type-large">{business.rating ? business.rating.toLocaleString("pt-BR", { minimumFractionDigits: 1 }) : "–"}</span>
            <span>
              <span className="flex gap-0.5" role="img" aria-label={`Nota ${business.rating.toLocaleString("pt-BR")} de 5`}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star key={n} className={`size-4 ${n <= Math.round(business.rating) ? "fill-star text-star" : "text-border"}`} aria-hidden="true" />
                ))}
              </span>
              <span className="mt-1 block type-footnote text-muted-foreground">{plural(business.reviewCount, "avaliação", "avaliações")}</span>
            </span>
          </div>
          {reviews.length ? (
            <div className="mt-3 flex flex-col gap-2.5">
              {reviews.map((review) => (
                <article key={review.id} className="rounded-[22px] bg-card p-4">
                  <div className="flex items-center gap-3">
                    <Avatar name={review.author} src={review.authorPhoto} size={36} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate type-headline">{review.author}</p>
                      <p className="type-footnote text-muted-foreground">{timeAgo(review.at)}</p>
                    </div>
                    <Rating value={review.stars} className="type-subhead" />
                  </div>
                  {review.text ? <p className="mt-2.5 type-body">{review.text}</p> : null}
                </article>
              ))}
            </div>
          ) : (
            <EmptyState mood="idle" title="Sem avaliações ainda" text="As avaliações aparecem depois do primeiro aluguel." />
          )}
        </div>
      ) : null}
    </Page>
  );
}

function FilterLink({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={`block w-full cursor-pointer truncate py-[3px] text-left hover:text-primary ${selected ? "font-semibold text-primary" : ""}`}>
      {children}
    </button>
  );
}

function AboutPanel({ business }: { business: NonNullable<ReturnType<typeof businessOf>> }) {
  return (
    <div>
      <h1 className="text-[22px] leading-7 font-bold">Sobre {business.name}</h1>
      {business.about ? <p className="mt-3 max-w-2xl text-[14px] leading-6 text-muted-foreground">{business.about}</p> : null}
      <Group>
        <Row icon={MapPin} tone="orange" title={business.address.label} subtitle={business.address.detail} chevron href={directionsUrl(business.address)} />
        {business.phone ? <Row icon={Phone} tone="green" title={`+55 ${formatPhone(business.phone)}`} href={`tel:+55${business.phone}`} /> : null}
        <Row icon={Clock} tone="blue" title="Horário" value={business.opens === "00:00" && business.closes === "23:59" ? "24 horas" : `${business.opens} às ${business.closes}`} />
        <Row icon={Truck} tone="indigo" title="Entrega" value={`Até ${business.radiusKm} km · ${brlShort(business.deliveryFee)}`} />
      </Group>
      <div className="mt-4 h-[220px] overflow-hidden rounded-2xl">
        <MapView center={business.address} interactive={false} zoom={15} label={`Mapa com ${business.name}`} className="size-full" />
      </div>
    </div>
  );
}

function ReviewsPanel({ business, reviews }: { business: NonNullable<ReturnType<typeof businessOf>>; reviews: Review[] }) {
  return (
    <div>
      <h1 className="text-[22px] leading-7 font-bold">Avaliações</h1>
      <div className="mt-3 flex items-center gap-4">
        <span className="text-[32px] font-bold">{business.rating ? business.rating.toLocaleString("pt-BR", { minimumFractionDigits: 1 }) : "–"}</span>
        <span>
          <Rating value={business.rating} count={business.reviewCount} />
          <span className="mt-1 block text-[12px] text-muted-foreground">{plural(business.reviewCount, "avaliação", "avaliações")}</span>
        </span>
      </div>
      {reviews.length ? (
        <div className="mt-4 grid gap-3 xl:grid-cols-2">
          {reviews.map((review) => (
            <article key={review.id} className="rounded-xl border border-black/8 bg-white p-3">
              <div className="flex items-center gap-2">
                <Avatar name={review.author} src={review.authorPhoto} size={32} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold">{review.author}</p>
                  <p className="text-[11px] text-muted-foreground">{timeAgo(review.at)}</p>
                </div>
                <Rating value={review.stars} />
              </div>
              {review.text ? <p className="mt-2 text-[13px] leading-5">{review.text}</p> : null}
            </article>
          ))}
        </div>
      ) : (
        <p className="mt-4 text-[13px] text-muted-foreground">As avaliações aparecem depois do primeiro aluguel.</p>
      )}
    </div>
  );
}
