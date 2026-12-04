import { useEffect, useState } from "react";
import { Barcode, Check, ChevronLeft, ChevronRight, CreditCard, Heart, MapPin, Navigation, QrCode, Share, Star, Store, Wallet } from "lucide-react";
import { ApiError, errorMessage } from "../../lib/api.ts";
import { addDays, brl, brlShort, dateLabel, isoDay, parseDay, formatCpf, isValidCpf, isValidEmail, plural, timeAgo } from "../../lib/format.ts";
import { directionsUrl, distanceKm, formatKm, type Address } from "../../lib/geo.ts";
import { cardErrorMessage, useMercadoPago } from "../../lib/mercadopago.ts";
import { useDesktop } from "../../lib/desktop.ts";
import { useNav } from "../../lib/nav.tsx";
import { actions, businessOf, isFavorite, isGuest, itemOf, originOf, useDB, useMe, useRequest, type PlaceOrderInput } from "../../lib/store.ts";
import { toast } from "../../lib/toast.ts";
import type { Business, Installments, Item, Order } from "../../lib/types.ts";
import { SavedAddressSheet } from "../../ui/AddressPicker.tsx";
import { SuccessOverlay } from "../../ui/Celebrate.tsx";
import { Avatar, BizLogo, Button, FieldRow, GlassButton, Group, Img, Rating, Row, Segmented, SelectRow, Spinner, Stepper } from "../../ui/controls.tsx";
import { Page } from "../../ui/Page.tsx";
import { CardForm, CvvField, MethodBadge, methodDetail, methodTitle, PaymentsUnavailable } from "../../ui/PaymentForm.tsx";
import { Sheet } from "../../ui/Sheet.tsx";
import { PageLoading, shareLink, toggleSaved } from "./BusinessScreen.tsx";

type Mode = Order["mode"];
type Choice = { kind: "saved"; id: string } | { kind: "credit" } | { kind: "debit" } | { kind: "pix" } | { kind: "boleto" } | { kind: "pec" } | { kind: "account_money" };

const cardChoice = (choice: Choice) => choice.kind === "saved" || choice.kind === "credit" || choice.kind === "debit";

const round2 = (value: number) => Math.round(value * 100) / 100;

export function priceOf(item: Item, business: Business, days: number, mode: Mode, feeRate: number) {
  const rent = round2(item.price * days);
  const deliveryFee = mode === "delivery" ? business.deliveryFee : 0;
  const serviceFee = Math.round(rent * 100 * feeRate) / 100;
  return { rent, deliveryFee, serviceFee, deposit: item.deposit, total: round2(rent + deliveryFee + serviceFee + item.deposit) };
}

function CheckoutSheet({
  open,
  onClose,
  item,
  business,
  start,
  days,
  mode,
  address,
  onPlaced,
}: {
  open: boolean;
  onClose: () => void;
  item: Item;
  business: Business;
  start: string;
  days: number;
  mode: Mode;
  address: Address;
  onPlaced: (order: Order) => void;
}) {
  const db = useDB();
  const me = useMe();
  const { enabled, sdk, failed } = useMercadoPago();
  const cards = db.payments;
  const price = priceOf(item, business, days, mode, db.config?.serviceFeeRate ?? 0.05);
  const defaultChoice = (): Choice => {
    const preferred = cards.find((c) => c.isDefault) ?? cards[0];
    return preferred ? { kind: "saved", id: preferred.id } : { kind: "credit" };
  };
  const [choice, setChoice] = useState<Choice>(defaultChoice);
  const [plan, setPlan] = useState<Installments | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [count, setCount] = useState(1);
  const [bin, setBin] = useState<string | null>(null);
  const [holder, setHolder] = useState("");
  const [cpf, setCpf] = useState(me.cpf ?? "");
  const [email, setEmail] = useState(me.email ?? "");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError("");
    setCount(1);
    setChoice(defaultChoice());
    // Only when the sheet opens; later card changes keep the person's choice.
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const saved = choice.kind === "saved" ? cards.find((c) => c.id === choice.id) : undefined;
  const planBin = choice.kind === "saved" ? (saved?.firstSix ?? null) : choice.kind === "credit" || choice.kind === "debit" ? bin : null;
  const debit = choice.kind === "debit" || (choice.kind === "saved" && Boolean(saved?.paymentMethodId.startsWith("deb")));

  useEffect(() => {
    if (!open || !enabled || !planBin) {
      setPlan(null);
      return;
    }
    let alive = true;
    setPlanLoading(true);
    actions
      .installments(price.total, planBin, debit ? "debit" : "credit")
      .then((next) => {
        if (!alive) return;
        setPlan(next);
        setCount((current) => (next.options.some((o) => o.installments === current) ? current : 1));
      })
      .catch((problem) => alive && setError(errorMessage(problem)))
      .finally(() => alive && setPlanLoading(false));
    return () => {
      alive = false;
    };
  }, [open, enabled, planBin, price.total, debit]);

  const option = plan?.options.find((o) => o.installments === count);
  const needEmail = !me.email;
  const needCpf = (choice.kind === "boleto" || choice.kind === "pec" || choice.kind === "account_money") && !me.cpf;
  const card = cardChoice(choice);
  const ready = enabled && !pending && (card ? Boolean(sdk && plan && option) : true);

  async function confirm() {
    if (!ready) return;
    if (needEmail && !isValidEmail(email)) return setError("Informe um e-mail para receber o comprovante.");
    setPending(true);
    setError("");
    try {
      let payment: PlaceOrderInput["payment"] = { method: "pix" };
      let payerCpf: string | undefined;
      if (choice.kind === "saved" && saved && sdk && plan) {
        const token = await sdk.fields.createCardToken({ cardId: saved.cardId });
        if (!token?.id) throw new Error("token");
        payment = { method: "card", token: token.id, paymentMethodId: saved.paymentMethodId, issuerId: saved.issuerId, installments: count, savedCardId: saved.id };
      } else if ((choice.kind === "credit" || choice.kind === "debit") && sdk && plan) {
        if (holder.trim().length < 4) throw new Error("holder");
        if (!isValidCpf(cpf)) throw new Error("cpf");
        const token = await sdk.fields.createCardToken({ cardholderName: holder.trim(), identificationType: "CPF", identificationNumber: cpf });
        if (!token?.id) throw new Error("token");
        payment = { method: "card", token: token.id, paymentMethodId: plan.paymentMethodId, issuerId: plan.issuerId, installments: count };
        payerCpf = cpf;
      } else if (choice.kind === "boleto" || choice.kind === "pec" || choice.kind === "account_money") {
        if (!isValidCpf(me.cpf ?? cpf)) throw new Error("cpf");
        payment = { method: choice.kind };
        payerCpf = me.cpf ? undefined : cpf;
      }
      const order = await actions.placeOrder({
        itemId: item.id,
        start,
        days,
        mode,
        address: mode === "delivery" ? address : undefined,
        payment,
        payer: needEmail || (payerCpf && !me.cpf) ? { email: needEmail ? email.trim().toLowerCase() : undefined, cpf: me.cpf ? undefined : payerCpf } : undefined,
      });
      onPlaced(order);
    } catch (problem) {
      if (problem instanceof Error && problem.message === "holder") setError("Digite o nome como está no cartão.");
      else if (problem instanceof Error && problem.message === "cpf") setError(card ? "Confira o CPF do titular do cartão." : "Confira o CPF para este pagamento.");
      else setError(problem instanceof ApiError ? problem.message : cardErrorMessage(problem));
    } finally {
      setPending(false);
    }
  }

  const buttonLabel = !enabled
    ? "Pagamentos em configuração"
    : choice.kind === "pix"
      ? `Gerar Pix · ${brl(price.total)}`
      : choice.kind === "boleto"
        ? `Gerar boleto · ${brl(price.total)}`
        : choice.kind === "pec"
          ? `Gerar código · ${brl(price.total)}`
          : choice.kind === "account_money"
            ? `Pagar com saldo · ${brl(price.total)}`
            : option && option.installments > 1
              ? `Pagar ${option.installments}x de ${brl(option.installmentAmount)}`
              : `Pagar ${brl(option?.totalAmount ?? price.total)}`;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Confirmar pedido"
      large
      footer={
        <Button loading={pending} disabled={!ready} onClick={() => void confirm()}>
          {pending ? "Processando" : buttonLabel}
        </Button>
      }
    >
      <div className="flex items-center gap-3 rounded-[22px] bg-card p-3">
        <Img src={item.image} alt="" className="size-16 shrink-0 rounded-[16px]" />
        <div className="min-w-0">
          <p className="truncate type-headline">{item.name}</p>
          <p className="truncate type-footnote text-muted-foreground">{business.name}</p>
          <p className="mt-1 type-footnote font-semibold">
            {dateLabel(start)} → {dateLabel(addDays(start, days))}
          </p>
        </div>
      </div>

      <Group title="Recebimento">
        <Row
          icon={mode === "delivery" ? MapPin : Navigation}
          tone={mode === "delivery" ? "orange" : "indigo"}
          title={mode === "delivery" ? "Entrega na obra" : "Retirada na loja"}
          subtitle={(mode === "delivery" ? address : business.address).label}
        />
      </Group>

      {!enabled ? (
        <PaymentsUnavailable text="A loja ainda não pode receber pagamentos pelo app. Tente de novo mais tarde." />
      ) : (
        <>
          <Group
            title="Pagamento"
            footer={
              business.mercadoPagoConnected
                ? "O valor cai na conta Mercado Pago desta loja."
                : "Esta loja ainda não conectou o Mercado Pago. Até lá, o pagamento fica na conta da plataforma."
            }
          >
            {cards.map((method) => (
              <Row
                key={method.id}
                leading={
                  <span className="mr-3">
                    <MethodBadge brand={method.brand} />
                  </span>
                }
                title={methodTitle(method)}
                subtitle={methodDetail(method)}
                onClick={() => setChoice({ kind: "saved", id: method.id })}
                trailing={choice.kind === "saved" && choice.id === method.id ? <Selected /> : null}
              />
            ))}
            <Row
              icon={CreditCard}
              tone="blue"
              title="Cartão de crédito"
              subtitle="Visa, Mastercard, Elo, Amex, Hipercard, Cabal e Diners · até 12x"
              onClick={() => setChoice({ kind: "credit" })}
              trailing={choice.kind === "credit" ? <Selected /> : null}
            />
            <Row
              icon={CreditCard}
              tone="indigo"
              title="Cartão de débito"
              subtitle="Visa, Mastercard, Elo e Cabal · à vista"
              onClick={() => setChoice({ kind: "debit" })}
              trailing={choice.kind === "debit" ? <Selected /> : null}
            />
            <Row
              icon={QrCode}
              tone="teal"
              title="Pix"
              subtitle="Aprovação na hora · código válido por 30 min"
              onClick={() => setChoice({ kind: "pix" })}
              trailing={choice.kind === "pix" ? <Selected /> : null}
            />
            <Row
              icon={Barcode}
              tone="orange"
              title="Boleto bancário"
              subtitle="Bradesco · vence em 3 dias"
              onClick={() => setChoice({ kind: "boleto" })}
              trailing={choice.kind === "boleto" ? <Selected /> : null}
            />
            <Row
              icon={Store}
              tone="green"
              title="Lotérica"
              subtitle="Pague em dinheiro numa casa lotérica"
              onClick={() => setChoice({ kind: "pec" })}
              trailing={choice.kind === "pec" ? <Selected /> : null}
            />
            <Row
              icon={Wallet}
              tone="blue"
              title="Saldo Mercado Pago"
              subtitle="Usa o saldo da conta com o mesmo e-mail"
              onClick={() => setChoice({ kind: "account_money" })}
              trailing={choice.kind === "account_money" ? <Selected /> : null}
            />
          </Group>

          {card && !sdk ? (
            <div className="mt-4 grid h-24 place-items-center text-muted-foreground">
              {failed ? <p className="px-6 text-center type-subhead text-destructive">Não conseguimos carregar o Mercado Pago. Confira a internet.</p> : <Spinner />}
            </div>
          ) : null}

          {choice.kind === "saved" && saved && sdk ? (
            <Group title={`${saved.brand} •••• ${saved.lastFour}`} footer="Digite o código de segurança (CVV) do verso do cartão.">
              <CvvField key={saved.id} sdk={sdk} paymentMethodId={saved.paymentMethodId} />
            </Group>
          ) : null}

          {(choice.kind === "credit" || choice.kind === "debit") && sdk ? (
            <div className="mt-6">
              <CardForm sdk={sdk} holder={holder} onHolder={setHolder} cpf={cpf} onCpf={setCpf} onBin={setBin} />
            </div>
          ) : null}

          {card && sdk ? (
            <Group footer={debit ? "Débito é sempre à vista." : plan ? (option && option.rate > 0 ? `Com juros do cartão: total de ${brl(option.totalAmount)}.` : undefined) : "Digite o número do cartão para ver as parcelas."}>
              {plan ? (
                <SelectRow
                  label="Parcelas"
                  value={String(count)}
                  onChange={(value) => setCount(Number(value))}
                  options={plan.options.map((o) => ({ value: String(o.installments), label: o.label }))}
                />
              ) : (
                <Row title="Parcelas" value={planLoading ? "Calculando…" : "—"} />
              )}
            </Group>
          ) : null}

          {choice.kind === "pix" ? (
            <p className="mt-3 px-4 type-footnote text-muted-foreground">Depois de confirmar, mostramos o QR code e o Pix copia e cola. O pedido vai para a loja assim que o pagamento cair.</p>
          ) : null}
          {choice.kind === "boleto" ? (
            <p className="mt-3 px-4 type-footnote text-muted-foreground">O boleto vence em 3 dias. A loja só recebe o pedido quando o banco compensar, o que pode levar até 2 dias úteis.</p>
          ) : null}
          {choice.kind === "pec" ? (
            <p className="mt-3 px-4 type-footnote text-muted-foreground">Depois de confirmar, mostramos o código para pagar em dinheiro numa casa lotérica. O pedido vai para a loja quando o pagamento cair.</p>
          ) : null}
          {choice.kind === "account_money" ? (
            <p className="mt-3 px-4 type-footnote text-muted-foreground">O Mercado Pago cobra o saldo da conta com este e-mail. Se não houver saldo, o pagamento é recusado.</p>
          ) : null}
          {needCpf ? (
            <Group title="Pagador" footer="O boleto, a lotérica e o saldo do Mercado Pago exigem o CPF do pagador.">
              <FieldRow label="CPF" inputMode="numeric" placeholder="000.000.000-00" value={formatCpf(cpf)} onChange={(e) => setCpf(e.target.value.replace(/\D/g, "").slice(0, 11))} />
            </Group>
          ) : null}

          {needEmail ? (
            <Group title="Comprovante" footer="O Mercado Pago envia o comprovante para este e-mail.">
              <FieldRow label="E-mail" type="email" inputMode="email" autoComplete="email" placeholder="voce@email.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Group>
          ) : null}
        </>
      )}

      <Group title="Resumo" footer={price.deposit ? `A caução de ${brl(price.deposit)} é estornada quando a loja confirma a devolução.` : undefined}>
        <Row title={`Aluguel (${days} × ${brlShort(item.price)})`} value={brl(price.rent)} />
        {price.deliveryFee ? <Row title="Entrega" value={brl(price.deliveryFee)} /> : null}
        <Row title="Taxa de serviço" value={brl(price.serviceFee)} />
        {price.deposit ? <Row title="Caução" value={brl(price.deposit)} /> : null}
        <Row title={<span className="font-semibold">Total</span>} value={<span className="font-semibold text-foreground">{brl(price.total)}</span>} />
      </Group>

      {error ? (
        <p role="alert" className="mt-3 rounded-[16px] bg-destructive/10 px-4 py-3 type-subhead font-semibold text-destructive">
          {error}
        </p>
      ) : null}
    </Sheet>
  );
}

function Selected() {
  return (
    <span className="text-primary">
      <Check className="size-5" strokeWidth={2.6} aria-hidden="true" />
      <span className="sr-only">Selecionado</span>
    </span>
  );
}

const WEEKDAYS = ["D", "S", "T", "Q", "Q", "S", "S"];

function monthChoices(from = new Date()) {
  const start = new Date(from.getFullYear(), from.getMonth(), 1);
  return Array.from({ length: 12 }, (_, index) => {
    const date = new Date(start.getFullYear(), start.getMonth() + index, 1);
    return { year: date.getFullYear(), month: date.getMonth() };
  });
}

function ProductReviews({
  reviews,
  reviewOrderId,
  open,
  stars,
  text,
  sending,
  onOpen,
  onStars,
  onText,
  onSend,
}: {
  reviews: { id: string; author: string; authorPhoto: string | null; stars: number; text: string; at: number }[];
  reviewOrderId: string | null;
  open: boolean;
  stars: number;
  text: string;
  sending: boolean;
  onOpen: () => void;
  onStars: (value: number) => void;
  onText: (value: string) => void;
  onSend: () => void;
}) {
  const average = reviews.length ? reviews.reduce((sum, review) => sum + review.stars, 0) / reviews.length : 0;
  return (
    <section className="mt-8">
      <h2 className="text-[18px] font-bold">Avaliações</h2>
      <div className="mt-2 flex items-center gap-3">
        <span className="text-[32px] leading-none font-bold">{average ? average.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : "–"}</span>
        <span>
          <span className="flex gap-0.5" aria-label={average ? `Nota ${average.toLocaleString("pt-BR")} de 5` : "Sem avaliações"}>
            {[1, 2, 3, 4, 5].map((n) => (
              <Star key={n} className={`size-4 ${n <= Math.round(average) && average ? "fill-star text-star" : "text-border"}`} aria-hidden="true" />
            ))}
          </span>
          <span className="mt-1 block text-[12px] text-muted-foreground">{plural(reviews.length, "avaliação", "avaliações")} de quem já alugou ou contratou</span>
        </span>
      </div>
      {reviewOrderId ? (
        open ? (
          <form
            className="mt-4 max-w-xl"
            onSubmit={(event) => {
              event.preventDefault();
              onSend();
            }}
          >
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" aria-label={`${n} estrelas`} onClick={() => onStars(n)} className="cursor-pointer">
                  <Star className={`size-6 ${n <= stars ? "fill-star text-star" : "text-border"}`} aria-hidden="true" />
                </button>
              ))}
            </div>
            <textarea
              value={text}
              maxLength={500}
              placeholder="Conte como foi o aluguel ou o serviço"
              onChange={(event) => onText(event.target.value)}
              className="mt-2 min-h-24 w-full resize-y bg-transparent text-[15px] leading-6 outline-none"
            />
            <Button className="mt-2" size="sm" loading={sending} type="submit">
              Publicar avaliação
            </Button>
          </form>
        ) : (
          <button type="button" onClick={onOpen} className="mt-3 cursor-pointer text-[14px] font-semibold text-primary">
            Escrever uma avaliação
          </button>
        )
      ) : (
        <p className="mt-2 max-w-xl text-[14px] leading-6 text-muted-foreground">O comentário fica disponível depois da devolução do aluguel ou da conclusão do serviço.</p>
      )}
      {reviews.length ? (
        <div className="mt-4 divide-y divide-black/8">
          {reviews.map((review) => (
            <article key={review.id} className="flex gap-3 py-4">
              <Avatar name={review.author} src={review.authorPhoto} size={36} />
              <div className="min-w-0">
                <p className="text-[14px] font-semibold">{review.author}</p>
                <p className="mt-0.5 flex items-center gap-2 text-[12px] text-muted-foreground">
                  <span className="flex gap-0.5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star key={n} className={`size-3.5 ${n <= review.stars ? "fill-star text-star" : "text-border"}`} aria-hidden="true" />
                    ))}
                  </span>
                  {timeAgo(review.at)}
                </p>
                {review.text ? <p className="mt-1 text-[15px] leading-6">{review.text}</p> : null}
              </div>
            </article>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function daySpan(from: string, to: string) {
  return Math.round((parseDay(to).getTime() - parseDay(from).getTime()) / 86_400_000);
}

/** Left-pointing arrow. The return day mirrors it. */
const PICKUP_ARROW =
  "M17 3.5H36C41 3.5 44.5 6.6 44.5 11V21C44.5 25.4 41 28.5 36 28.5H17C15.2 28.5 13.8 27.6 12.6 26L5.4 17.8C4.2 16.4 4.2 15.6 5.4 14.2L12.6 6C13.8 4.4 15.2 3.5 17 3.5Z";

function DayArrow({ direction }: { direction: "start" | "end" }) {
  return (
    <svg viewBox="0 0 48 32" preserveAspectRatio="xMidYMid meet" aria-hidden="true" className="pointer-events-none absolute inset-0 size-full" style={{ filter: "drop-shadow(0 1px 1.5px rgb(10 102 224 / 0.28))" }}>
      <path d={PICKUP_ARROW} className="fill-primary" transform={direction === "end" ? "translate(48 0) scale(-1 1)" : undefined} />
    </svg>
  );
}

function PickupCalendar({ start, days, onChange, compact = false }: { start: string; days: number; onChange: (start: string, days: number) => void; compact?: boolean }) {
  const today = isoDay(new Date());
  const selected = parseDay(start);
  const choices = monthChoices();
  const [cursor, setCursor] = useState({ year: selected.getFullYear(), month: selected.getMonth() });
  const [openMonths, setOpenMonths] = useState(false);
  const [awaitingReturn, setAwaitingReturn] = useState(false);
  const returnDay = addDays(start, days);
  const showRange = !awaitingReturn || days !== 1;
  const found = choices.findIndex((item) => item.year === cursor.year && item.month === cursor.month);
  const index = found < 0 ? 0 : found;
  const current = choices[index];
  const label = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(new Date(current.year, current.month, 1));
  const first = new Date(current.year, current.month, 1);
  const count = new Date(current.year, current.month + 1, 0).getDate();
  const dates = Array.from({ length: count }, (_, day) => isoDay(new Date(current.year, current.month, day + 1)));

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => setOpenMonths((open) => !open)} className={`cursor-pointer rounded-full bg-[#f4f4f5] px-3 font-semibold capitalize ${compact ? "h-7 text-[12px]" : "h-9 text-[13px]"}`}>
          {label}
        </button>
        <span className="flex gap-1">
          <button type="button" aria-label="Mês anterior" disabled={index === 0} onClick={() => { setCursor(choices[index - 1]); setOpenMonths(false); }} className="grid size-8 cursor-pointer place-items-center rounded-full hover:bg-[#f4f4f5] disabled:cursor-default disabled:opacity-30">
            <ChevronLeft className="size-4" aria-hidden="true" />
          </button>
          <button type="button" aria-label="Próximo mês" disabled={index === choices.length - 1} onClick={() => { setCursor(choices[index + 1]); setOpenMonths(false); }} className="grid size-8 cursor-pointer place-items-center rounded-full hover:bg-[#f4f4f5] disabled:cursor-default disabled:opacity-30">
            <ChevronRight className="size-4" aria-hidden="true" />
          </button>
        </span>
      </div>
      {openMonths ? (
        <div className="mt-2 grid grid-cols-3 gap-1.5">
          {choices.map((item) => {
            const name = new Intl.DateTimeFormat("pt-BR", { month: "short" }).format(new Date(item.year, item.month, 1)).replace(".", "");
            const active = item.year === current.year && item.month === current.month;
            return (
              <button key={`${item.year}-${item.month}`} type="button" onClick={() => { setCursor(item); setOpenMonths(false); }} className={`h-9 cursor-pointer rounded-md text-[12px] font-semibold capitalize ${active ? "bg-primary text-white" : "bg-[#f4f4f5]"}`}>
                {name}{item.year !== choices[0].year ? ` ${item.year}` : ""}
              </button>
            );
          })}
        </div>
      ) : (
        <>
          <div className={`grid grid-cols-7 text-center font-semibold text-muted-foreground ${compact ? "mt-2 text-[10px]" : "mt-3 text-[11px]"}`}>
            {WEEKDAYS.map((day, dayIndex) => (
              <span key={`${day}-${dayIndex}`}>{day}</span>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1" role="radiogroup" aria-label="Data de retirada">
            {Array.from({ length: first.getDay() }, (_, blank) => (
              <span key={`blank-${blank}`} />
            ))}
            {dates.map((day) => {
              const past = day < today;
              const isStart = day === start;
              const isEnd = showRange && day === returnDay;
              const between = showRange && day > start && day < returnDay;
              const mark = isStart && isEnd ? "both" : isStart ? "start" : isEnd ? "end" : null;
              const number = Number(day.slice(-2));
              return (
                <button
                  key={day}
                  type="button"
                  disabled={past}
                  aria-label={mark === "start" ? `Retirada, dia ${number}` : mark === "end" ? `Entrega, dia ${number}` : undefined}
                  aria-pressed={mark ? true : undefined}
                  onClick={() => {
                    if (!awaitingReturn || day <= start) {
                      onChange(day, 1);
                      setAwaitingReturn(true);
                      return;
                    }
                    onChange(start, Math.min(30, Math.max(1, daySpan(start, day))));
                    setAwaitingReturn(false);
                  }}
                  className={`relative grid cursor-pointer place-items-center rounded-md font-semibold disabled:cursor-default disabled:text-muted-foreground/40 ${compact ? "h-[27px] text-[12px]" : "h-9 text-[13px]"} ${mark === "both" ? "bg-primary text-white" : mark ? "text-white" : between ? "bg-tint text-primary" : "hover:bg-[#f4f4f5]"}`}
                >
                  {mark === "start" || mark === "end" ? <DayArrow direction={mark} /> : null}
                  <span className={`relative ${mark === "start" ? "translate-x-1" : mark === "end" ? "-translate-x-1" : ""}`}>{number}</span>
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[12px] text-muted-foreground">{awaitingReturn ? "Agora escolha o dia da devolução." : "Toque na retirada e depois na devolução."}</p>
        </>
      )}
    </div>
  );
}

export function ItemScreen({ id }: { id: string }) {
  const desktop = useDesktop();
  const db = useDB();
  const me = useMe();
  const nav = useNav();
  const key = `item:${id}`;
  const status = useRequest(key, () => actions.loadItem(id));
  const item = itemOf(db, id);
  const business = item ? businessOf(db, item.businessId) : undefined;
  const origin = originOf(db, me);
  const today = isoDay(new Date());

  const [start, setStart] = useState(today);
  const [days, setDays] = useState(1);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [mode, setMode] = useState<Mode>("delivery");
  const [address, setAddress] = useState<Address>(origin);
  const [addressOpen, setAddressOpen] = useState(false);
  const [checkout, setCheckout] = useState(false);
  const [placed, setPlaced] = useState<Order | null>(null);
  const [commentOpen, setCommentOpen] = useState(false);
  const [reviewStars, setReviewStars] = useState(5);
  const [reviewText, setReviewText] = useState("");
  const [sendingReview, setSendingReview] = useState(false);

  useEffect(() => {
    if (!db.me) return;
    const pending = sessionStorage.getItem("obra-open") ?? sessionStorage.getItem("obra-checkout");
    if (pending !== id) return;
    sessionStorage.removeItem("obra-open");
    sessionStorage.removeItem("obra-checkout");
    setCheckout(true);
  }, [db.me, id]);

  if (!item || !business) return <PageLoading title="Equipamento" status={status} retryKey={key} />;

  const km = distanceKm(address, business.address);
  const canDeliver = km <= business.radiusKm;
  const preview = me.role === "business";
  const effectiveMode: Mode = canDeliver ? mode : "pickup";
  const price = priceOf(item, business, days, effectiveMode, db.config?.serviceFeeRate ?? 0.05);
  const related = Object.values(db.items).filter((other) => other.businessId === business.id && other.id !== item.id && other.available).slice(0, 8);
  const saved = isFavorite(db, item.id);
  const waiting = placed?.status === "awaiting_payment";
  const placedCopy = !waiting
    ? { title: "Pedido enviado!", message: `${business.name} recebeu o pedido e vai confirmar em breve.`, label: "Acompanhar pedido" }
    : placed?.payment.method === "boleto"
      ? { title: "Boleto gerado!", message: "Pague em até 3 dias. A loja recebe o pedido quando o banco compensar.", label: "Ver boleto" }
      : placed?.payment.method === "pec"
        ? { title: "Código da lotérica", message: "Pague em uma casa lotérica. O pedido vai para a loja quando o pagamento cair.", label: "Ver código" }
        : placed?.payment.method === "account_money"
          ? { title: "Falta confirmar", message: "Autorize o saldo no Mercado Pago para a loja receber o pedido.", label: "Concluir pagamento" }
          : { title: "Pix gerado!", message: "Pague em até 30 minutos. O pedido vai para a loja assim que o pagamento cair.", label: "Pagar com Pix" };

  const rent = () => {
    if (isGuest(me)) {
      sessionStorage.setItem("obra-checkout", item.id);
      actions.askAuth();
      return;
    }
    if (item.kind === "service") {
      setAsking(true);
      return;
    }
    setCheckout(true);
  };
  const addBag = () => {
    actions.addToCart({
      itemId: item.id,
      name: item.name,
      image: item.image,
      price: item.price,
      deposit: item.deposit,
      kind: item.kind,
      businessName: business.name,
      start,
      days,
      mode: effectiveMode,
    });
    toast("Na sacola");
    nav.push("cart");
  };

  return (
    <Page
      title={item.name}
      desktopHeader={false}
      hero={
        <div className="bg-card lg:hidden">
          <Img src={item.image} alt={item.name} className="aspect-square w-full" />
        </div>
      }
      actions={
        <>
          {preview ? null : (
            <GlassButton label={saved ? "Remover dos salvos" : "Salvar equipamento"} pressed={saved} onClick={() => void toggleSaved("item", item.id)}>
              <Heart className={saved ? "fill-badge text-badge" : ""} aria-hidden="true" />
            </GlassButton>
          )}
          <GlassButton label="Compartilhar" onClick={() => shareLink(item.name)}>
            <Share aria-hidden="true" />
          </GlassButton>
        </>
      }
      bottomBar={desktop ? undefined : (
        <div className="glass flex items-center gap-3 rounded-full p-2 pl-5">
          <div className="min-w-0 flex-1">
            <p className="type-headline tabular-nums">{item.kind === "service" ? brl(item.price) : brl(price.total)}</p>
            <p className="truncate type-footnote text-muted-foreground">
              {item.kind === "service" ? "serviço com preço combinado na conversa" : `${plural(days, "dia", "dias")} · ${effectiveMode === "delivery" ? "com entrega" : "retirada"}${price.deposit ? " · caução volta" : ""}`}
            </p>
          </div>
          <Button
            size="md"
            variant="tinted"
            disabled={!item.available || preview}
            onClick={addBag}
          >
            Sacola
          </Button>
          <Button
            size="md"
            disabled={!item.available || preview}
            onClick={rent}
          >
            {preview ? "Visualização" : !item.available ? "Indisponível" : item.kind === "service" ? "Pedir orçamento" : "Alugar"}
          </Button>
        </div>
      )}
    >
      <Sheet
        open={asking}
        onClose={() => setAsking(false)}
        title="Pedir orçamento"
        confirm={{
          label: "Enviar",
          loading: sending,
          onClick: () => {
            setSending(true);
            void actions
              .requestService(item.id, note.trim())
              .then(() => {
                toast("Pedido enviado para o profissional");
                setAsking(false);
                setNote("");
              })
              .catch((error) => toast(errorMessage(error), "error"))
              .finally(() => setSending(false));
          },
        }}
      >
        <textarea
          aria-label="O que você precisa"
          value={note}
          maxLength={500}
          placeholder="Conte o que precisa, o bairro e quando pretende fazer."
          onChange={(event) => setNote(event.target.value)}
          className="min-h-28 w-full resize-none bg-transparent type-body outline-none"
        />
      </Sheet>
      <div className="mx-auto hidden w-full max-w-[1100px] lg:block lg:pt-3">
        <div className="flex items-center justify-between gap-3 text-[13px]">
          <button type="button" onClick={() => nav.push("business", { id: business.id })} className="min-w-0 truncate text-left font-semibold text-primary">
            Voltar para {business.name}
          </button>
          <span className="flex gap-2">
            {preview ? null : (
              <GlassButton label={saved ? "Remover dos salvos" : "Salvar"} pressed={saved} onClick={() => void toggleSaved("item", item.id)}>
                <Heart className={saved ? "fill-badge text-badge" : ""} aria-hidden="true" />
              </GlassButton>
            )}
            <GlassButton label="Compartilhar" onClick={() => shareLink(item.name)}>
              <Share aria-hidden="true" />
            </GlassButton>
          </span>
        </div>
        <div className="mt-3 grid grid-cols-[minmax(180px,300px)_minmax(0,1fr)_minmax(220px,320px)] items-start gap-4 xl:gap-6">
          <div className="rounded-xl border border-black/8 bg-white p-3">
            <Img src={item.image} alt={item.name} fit="contain" className="aspect-square w-full bg-white" />
          </div>
          <div className="min-w-0 pt-1">
            <button type="button" onClick={() => nav.push("business", { id: business.id })} className="flex w-full cursor-pointer items-center gap-2 text-left">
              <BizLogo business={business} size={36} />
              <span className="min-w-0">
                <span className="line-clamp-2 text-[14px] leading-5 font-semibold text-primary">Mais itens de {business.name}</span>
                <Rating value={business.rating} count={business.reviewCount} />
              </span>
            </button>
            <h1 className="mt-3 text-[22px] leading-7 font-bold tracking-[-0.02em]">{item.name}</h1>
            <p className="mt-2 flex items-baseline gap-2">
              <span className="text-[30px] leading-none font-bold text-primary">{brlShort(item.price)}</span>
              <span className="text-[16px] text-muted-foreground">{item.kind === "service" ? "o serviço" : "por dia"}</span>
            </p>
            {item.kind === "service" ? null : (
              <p className="mt-2 text-[15px] leading-6 text-muted-foreground">
                {plural(days, "dia", "dias")} · {effectiveMode === "delivery" ? `entrega ${brlShort(business.deliveryFee)}` : "retirada"}
                {item.deposit ? ` · caução ${brlShort(item.deposit)}` : ""} · total {brl(price.total)}
              </p>
            )}
            {item.specs.length ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {item.specs.map((spec) => (
                  <span key={spec} className="rounded-md border border-black/8 bg-white px-2.5 py-1 text-[13px] font-medium">{spec}</span>
                ))}
              </div>
            ) : null}
          </div>
          <aside className="sticky top-3 row-span-2 min-w-0 self-start rounded-xl border border-black/8 bg-white p-3">
            {item.kind === "service" ? null : (
              <div className="text-[13px] leading-5">
                <p className="text-muted-foreground">Raio de {business.radiusKm} km · <span className="text-foreground">{business.address.label}</span></p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (!canDeliver) {
                        toast(`Fora da área de entrega da loja (${business.radiusKm} km)`, "info");
                        return;
                      }
                      setMode("delivery");
                    }}
                    className={`h-9 cursor-pointer rounded-full px-2 text-[13px] font-semibold ${effectiveMode === "delivery" ? "bg-primary text-white" : "bg-[#f4f4f5]"}`}
                  >
                    {canDeliver ? `Entrega ${brlShort(business.deliveryFee)}` : "Sem entrega"}
                  </button>
                  <button type="button" onClick={() => setMode("pickup")} className={`h-9 cursor-pointer rounded-full px-2 text-[13px] font-semibold ${effectiveMode === "pickup" ? "bg-primary text-white" : "bg-[#f4f4f5]"}`}>
                    Retirar na loja
                  </button>
                </div>
                <p className="mt-3 text-[13px] font-semibold text-muted-foreground">Retirada</p>
                <div className="mt-1.5">
                  <PickupCalendar compact start={start} days={days} onChange={(nextStart, nextDays) => { setStart(nextStart); setDays(nextDays); }} />
                </div>
                <div className="mt-3 flex items-center justify-between gap-3">
                  <span>Duração · {plural(days, "dia", "dias")}</span>
                  <Stepper value={days} onChange={setDays} min={1} max={30} label="dias de aluguel" />
                </div>
              </div>
            )}
            <Button className="mt-3 w-full" size="sm" disabled={!item.available || preview} onClick={rent}>
              {preview ? "Visualização" : !item.available ? "Indisponível" : item.kind === "service" ? "Pedir orçamento" : "Alugar"}
            </Button>
            <Button className="mt-1.5 w-full" size="sm" variant="tinted" disabled={!item.available || preview} onClick={addBag}>
              Sacola
            </Button>
          </aside>
          <section className="col-span-2 min-h-40 rounded-xl border border-black/8 bg-white p-4">
            <h2 className="text-[16px] font-bold">Descrição do produto</h2>
            {item.description ? (
              <p className="mt-2 whitespace-pre-wrap text-[15px] leading-6 text-muted-foreground">{item.description}</p>
            ) : (
              <p className="mt-2 text-[15px] leading-6 text-muted-foreground">A loja ainda não publicou uma descrição detalhada deste item.</p>
            )}
          </section>
        </div>
        <ProductReviews
          reviews={db.productReviews[item.id]?.reviews ?? []}
          reviewOrderId={db.productReviews[item.id]?.reviewOrderId ?? null}
          open={commentOpen}
          stars={reviewStars}
          text={reviewText}
          sending={sendingReview}
          onOpen={() => {
            if (isGuest(me)) {
              actions.askAuth();
              return;
            }
            setCommentOpen(true);
          }}
          onStars={setReviewStars}
          onText={setReviewText}
          onSend={() => {
            const orderId = db.productReviews[item.id]?.reviewOrderId;
            if (!orderId) return;
            setSendingReview(true);
            void actions
              .review(orderId, reviewStars, reviewText.trim())
              .then(() => actions.loadItem(item.id))
              .then(() => {
                setCommentOpen(false);
                setReviewText("");
                toast("Avaliação publicada");
              })
              .catch((error) => toast(errorMessage(error), "error"))
              .finally(() => setSendingReview(false));
          }}
        />
        {related.length ? (
          <section className="mt-8 border-t border-black/8 pt-5">
            <h2 className="text-[18px] font-bold">Outros itens desta loja</h2>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {related.map((other) => (
                <button key={other.id} type="button" onClick={() => nav.push("item", { id: other.id })} className="cursor-pointer overflow-hidden rounded-lg border border-black/8 bg-white text-left hover:border-primary/40">
                  <Img src={other.image} alt="" fit="contain" className="aspect-square bg-white" />
                  <span className="block p-2">
                    <span className="block text-[15px] font-bold text-primary">{brlShort(other.price)}</span>
                    <span className="line-clamp-2 text-[12px] leading-4">{other.name}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        ) : null}
      </div>
      <div className="relative -mx-4 -mt-8 rounded-t-[34px] bg-background px-4 pt-6 lg:hidden">
        <h1 className="type-title1">{item.name}</h1>
        <p className="mt-1.5 flex items-baseline gap-2">
          <span className="type-title2">{brlShort(item.price)}</span>
          <span className="type-subhead text-muted-foreground">
            {item.kind === "service" ? "serviço" : `por dia${item.deposit ? ` · caução ${brlShort(item.deposit)}` : ""}`}
          </span>
        </p>
        {!item.available ? (
          <p className="mt-3 rounded-[16px] bg-destructive/10 px-3 py-2 type-subhead font-semibold text-destructive">Indisponível no momento</p>
        ) : null}

        <button
          type="button"
          onClick={() => nav.push("business", { id: business.id })}
          className="mt-4 flex w-full cursor-pointer items-center gap-3 rounded-[22px] bg-card p-3 text-left transition-transform active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-primary"
        >
          <BizLogo business={business} size={44} />
          <span className="min-w-0 flex-1">
            <span className="block truncate type-headline">{business.name}</span>
            <span className="mt-0.5 flex items-center gap-1 type-footnote text-muted-foreground">
              <Rating value={business.rating} count={business.reviewCount} />
              {preview ? null : (
                <>
                  <span aria-hidden="true">·</span>
                  {formatKm(distanceKm(origin, business.address))}
                </>
              )}
            </span>
          </span>
          <ChevronRight className="size-[18px] text-subtle" strokeWidth={2.4} aria-hidden="true" />
        </button>

        {item.specs.length ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {item.specs.map((spec) => (
              <span key={spec} className="rounded-full bg-card px-3 py-1.5 type-footnote font-semibold elev-1">
                {spec}
              </span>
            ))}
          </div>
        ) : null}
        {item.description ? <p className="mt-4 type-body text-muted-foreground">{item.description}</p> : null}

        <Group title="Seu aluguel">
          <div className="row-block px-4 py-3">
            <p className="type-body">Retirada</p>
            <div className="mt-2">
              <PickupCalendar start={start} days={days} onChange={(nextStart, nextDays) => { setStart(nextStart); setDays(nextDays); }} />
            </div>
          </div>
          <Row title="Duração" value={plural(days, "dia", "dias")} trailing={<Stepper value={days} onChange={setDays} min={1} max={30} label="dias de aluguel" />} />
          <div className="row-block px-4 py-3">
            <Segmented
              label="Como receber"
              value={effectiveMode}
              onChange={(next) => {
                if (next === "delivery" && !canDeliver) {
                  toast(`Fora da área de entrega da loja (${business.radiusKm} km)`, "info");
                  return;
                }
                setMode(next);
              }}
              options={[
                { value: "delivery", label: canDeliver ? `Entrega ${brlShort(business.deliveryFee)}` : "Sem entrega" },
                { value: "pickup", label: "Retirar na loja" },
              ]}
            />
          </div>
          {effectiveMode === "delivery" ? (
            <Row icon={MapPin} tone="orange" title={address.label} subtitle={address.detail || "Endereço de entrega"} chevron onClick={() => setAddressOpen(true)} />
          ) : (
            <Row icon={Navigation} tone="indigo" title={business.address.label} subtitle="Retirada na loja · ver rota" chevron href={directionsUrl(business.address)} />
          )}
        </Group>
      </div>

      <SavedAddressSheet open={addressOpen} onClose={() => setAddressOpen(false)} saved={me.addresses} title="Entregar onde?" onSelect={setAddress} />
      <CheckoutSheet
        open={checkout}
        onClose={() => setCheckout(false)}
        item={item}
        business={business}
        start={start}
        days={days}
        mode={effectiveMode}
        address={address}
        onPlaced={(order) => {
          setCheckout(false);
          setPlaced(order);
        }}
      />
      <SuccessOverlay
        open={placed !== null}
        title={placedCopy.title}
        message={placedCopy.message}
        primary={{
          label: placedCopy.label,
          onClick: () => {
            const order = placed;
            setPlaced(null);
            if (order) nav.switchTab("orders", { name: "order", params: { id: order.id } });
          },
        }}
        secondary={
          waiting
            ? undefined
            : {
                label: "Continuar explorando",
                onClick: () => {
                  setPlaced(null);
                  nav.pop();
                },
              }
        }
      />
    </Page>
  );
}
