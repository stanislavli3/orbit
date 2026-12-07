# Orbit UI — design system

Orbit is **one cost picture for engineering and purchasing**. The UI should read like a
finance-grade tool (Rogo, Endex, Linear, Ramp): calm, dense, exact. Not a chat wrapper,
not a marketing page. The brand matches the GTM deck: graphite ink, neutral gray canvas,
one cobalt accent, mono uppercase labels.

## Tokens (Tailwind classes, defined in `src/styles/theme.css`)

| Use | Class |
|---|---|
| Page background | `bg-canvas` |
| Cards, tables, headers | `bg-surface` + `border border-line` |
| Subtle fill (chips, hover, table header) | `bg-fill`, stronger `bg-fill-2` |
| Hairlines | `border-line`; inputs on hover / emphasis `border-line-strong` |
| Text | `text-ink` (primary), `text-ink-2` (body), `text-ink-3` (muted), `text-ink-4` (placeholder / meta) |
| Accent (links, focus, selected, the one CTA per screen) | `text-brand`, `bg-brand`, `bg-brand-soft`, `border-brand-line` |
| Signals | `positive*`, `warn*`, `negative*` (each has `-soft` bg and `-line` border) |
| Team lens colors | `text-eng` (= brand), `text-buy` / `bg-buy-soft` (purchasing violet) |

**Never write raw hex** in components. Charts use `var(--chart-1..6)` / `var(--brand)` etc.
(SVG `fill="var(--brand)"` works). Only three.js materials may use hex constants.

## Type

- Inter only. No serif. `font-display` now renders Inter; remove it where it adds nothing.
- Page title: `text-[22px] font-semibold tracking-[-0.022em]`. Section title: `text-[13px] font-semibold`.
- Body 13px (`text-[13px]`), meta 12px, table cells 12.5–13px.
- Section labels: the `.eyebrow` utility (mono, 10.5px, uppercase, tracked, ink-3). Use it instead of ad-hoc `uppercase tracking-wide text-xs`.
- All numbers / money / percentages: add `num` (tabular figures). Money right-aligned in tables.

## Shape & depth

- Radius: `rounded-md` (5px) for controls, `rounded-lg` (6px) for cards/panels. `rounded-xl` = 8px max for large surfaces. No `rounded-2xl/3xl`, no pill-shaped cards. `rounded-full` only for avatars/dots.
- Borders do the work; shadows are `shadow-xs` (cards) / `shadow-md` (popovers) / `shadow-lg` (dialogs) only. No colored glows, no gradients, no blur, no rotate, no hand-drawn squiggles, no emoji.
- Spacing: page padding `px-8 py-6`; card padding `p-4`; table rows `h-9`–`h-10`.

## Components (`src/app/components/shell/kit.tsx`)

`PageHeader`, `Panel`, `Stat`, `Pill` (tone: neutral/brand/positive/warn/negative/buy),
`Btn` (primary = ink, brand = cobalt, secondary, ghost; sizes sm/md), `Empty`, `RangeBar`,
and formatters `money()`, `pct()`, `ago()`. Prefer these over new one-off styles.

- Buttons: primary action is `bg-ink text-white` (or `brand` for the single most important CTA). Height 32px (`h-8`), 28px small.
- Inputs: `h-8/h-9 bg-surface border-line rounded-md text-[13px] focus:border-brand focus:ring-2 focus:ring-brand/15`.
- Tables: header row `bg-canvas` with `.eyebrow` labels, `h-8`; rows `border-t border-line hover:bg-canvas`; no zebra.
- Status: `Pill` with dot. Map states consistently — done/approved → positive, in progress → brand, needs input → warn, failed → negative, idle → neutral.

## Copy

Plain, specific, short. Say what the number is and where it came from ("from 4 past
quotes", "sample data"). Every estimate shows its basis — trust is a moat.

## Lens

`useLens()` from `src/app/lib/lens.tsx` returns `'engineering' | 'purchasing'`.
Same data for both; the lens only changes ordering/emphasis (e.g. purchasing sees target
cost, quote spread and suppliers first; engineering sees material, process, flags first).
