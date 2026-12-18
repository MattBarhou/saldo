# Saldo visual system

A calm ledger with prominent numbers, quiet surfaces and one evergreen action colour. Geist typography, hairline dividers, consistent alignment and a compact period selector give the dashboard its identity. No marketing route, gradient backgrounds or decorative charts. Apply through existing Tailwind and Nova semantic variables in a future implementation.

## Theme tokens

Hex values are opaque sRGB unless specified. Default to system preference via next-themes. Offer system, light and dark in Settings. Persist explicit choice and set the matching browser color scheme. Use the existing .dark selector. Avoid a theme flash and defer theme-dependent controls until mounted.

| Role | Light | Dark |
| --- | --- | --- |
| background | #F6F7F5 | #101412 |
| foreground | #17211C | #F2F6F3 |
| card, popover, sidebar | #FFFFFF | #191F1C |
| muted, secondary, progress track | #EDF1EE | #27312C |
| muted-foreground | #52615A | #B0BFB6 |
| border, chart grid | #DFE6E1 | #344039 |
| input outline | #78867E | #74877C |
| primary, ring, income | #09664E | #75DFC0 |
| primary-hover | #07513E | #9CEBD4 |
| primary-foreground | #FFFFFF | #10271F |
| accent, active navigation | #DDF3EA | #183E33 |
| accent-foreground | #07513E | #A0EBD3 |
| destructive, over budget | #AF2938 | #FF929D |
| destructive-foreground | #FFFFFF | #30080E |
| warning, pending | #895407 | #F4C475 |
| spending series | #385BB4 | #99B6FF |
| comparison series | #69766F | #A8B5AE |
| overlay | #10141266 | #00000099 |

Card, popover, sidebar and secondary text inherit foreground. Sidebar states reuse primary, accent, border and ring. Use destructive fill only on confirmed destructive actions. Keep ordinary expenses neutral. Label refunds and transfers directly.

## Category palette

Seed keys match both Category.key and colorKey. Use swatches, icons and chart marks with foreground labels outside the marks. Never assign by array position.

| Key | Label | Light | Dark |
| --- | --- | --- | --- |
| housing | Housing | #5358AF | #AAAFFF |
| groceries | Groceries | #167050 | #73D6A7 |
| dining | Dining | #B64D23 | #FFAC80 |
| transport | Transport | #2164AC | #85BDFF |
| utilities | Utilities | #087783 | #6AD8E1 |
| shopping | Shopping | #A23F78 | #F59ACB |
| health | Health | #AC3545 | #FF98A4 |
| entertainment | Entertainment | #7944AC | #CCA1FF |
| subscriptions | Subscriptions | #85640C | #E6CA71 |
| income | Income | #09664E | #75DFC0 |
| transfers | Transfers | #57687C | #AEC1DA |
| uncategorized | Uncategorized | #626B65 | #BAC3BD |

## Type and geometry

Use Geist Sans via --font-geist-sans for body and headings. Geist Mono only for masked references. Tabular lining figures for all monetary values. Right-align numeric columns and retain signs. Display en-CA currency with two decimals and CAD in the report header. Show undefined ratios as an em dash with an accessible explanation.

| Use | Size / line height px | Weight |
| --- | --- | --- |
| Primary amount | 36/44 desktop, 28/36 compact | 600 |
| Page title | 28/36 | 600 |
| Metric | 24/32 | 600 |
| Section heading | 18/26 | 600 |
| Body and mobile inputs | 16/24 | 400 |
| Table and controls | 14/20 | 400 body, 500 controls |
| Caption and axis | 12/18 | 500 |

Use -0.02em tracking at 24px and up, normal elsewhere. Space scale in px is 4, 8, 12, 16, 20, 24, 32, 40, 48, 64. Use 8 between label and value, 16 between controls, 16 compact or 24 desktop card padding and grid gaps, 32 between sections. Use 1px borders, radii 8px controls, 12px popovers, 16px cards and dialogs, full radius badges. Light card shadow 0 1px 3px #142B1E0A, floating shadow 0 8px 28px #142B1E1A. Dark cards use borders alone and floating shadow 0 8px 28px #00000055.

## Layout and navigation

| Width px | Behaviour |
| --- | --- |
| 0–639 | Single column, 16px gutters, top menu button opens modal sheet. Stack period controls. Use transaction rows with merchant, amount, date and category and open full details on tap |
| 640–767 | Two metric columns, 20px gutters, sheet navigation |
| 768–1023 | 72px icon rail with accessible names and tooltips, 24px gutters, two-column cards |
| 1024–1279 | 232px collapsible sidebar, 24px gutters, 12-column grid |
| 1280+ | 248px sidebar, 32px gutters, centered content max 1440px |

Sidebar starts with Saldo wordmark and collapse button. Links in order are Dashboard (/), Transactions (/transactions), Analytics (/analytics), Budgets (/budgets), Accounts (/accounts). Anchor Settings (/settings), theme and sign-out at bottom. Lucide icons 18px with 1.75px stroke. Mark active route with tinted row, weight and aria-current. Persist desktop collapse to 72px. Restore focus on sheet close.

Dashboard reading order matches DOM order.

1. Header with title, CAD, year and month selectors including All year. Default to current Toronto month. Persist period across reports, reset page when filters change. Budgets require an explicit month when entering from annual view.
2. Full-width spending panel with selected period total, previous-period delta and annual total. In annual mode show annual amount once. Below, three equal cards for income, net savings and savings rate with prior values.
3. Category bars span seven columns and ranked top merchants five. Show signed amounts and links to filtered transactions. Stack below tablet widths.
4. Recent five rows span full width. Include View all, Add transaction and a link to Accounts. Clearly distinguish pending rows. Empty ledger offers Connect Bank and manual entry. Hide CSV until optional G4.

## G2 Accounts and banking states

- Accounts header uses **Connect Bank** as the primary action and Add account as a secondary manual option. Keep the route and navigation stable. Explain requested access to balances and transaction history and link to the retention policy before opening Plaid Link. Never collect banking credentials in Saldo. Show a conspicuous Sandbox label for test deployments.
- Group linked accounts by institution. Show institution, masked account name, type, CAD current and available balances, balance source, timestamp and last successful transaction sync in Toronto time. Label card debt as amount owed, credit availability separately and unavailable fields with an accessible dash. A cached balance may predate its retrieval. Do not infer running balances from expenses. Separate manual and archived accounts.
- Desktop uses aligned numeric columns with per-connection Refresh, Reconnect when required, and a secondary actions menu. Stack on mobile with wrapping amounts and labelled buttons. Use existing theme tokens, focus rings and 44px targets. Preserve scroll, filters and keyboard focus after Link closes or resumes. Avoid displaying provider diagnostics.
- Disable repeat submission during Link startup and exchange. Cancellation returns to the initiating control. OAuth return shows a progress state and a safe restart for expired attempts. Explain unavailable CIBC coverage, excluded non-CAD accounts and duplicate connections. Offer manual entry without inserting examples. Never imply an unsupported account has zero balance.
- Distinguish waiting for initial data, importing history, syncing, current, stale, reconnect required, partial coverage and revocation pending. Use status text and polite live announcements. Retain the last successful balances and report with stale timestamps on failure. Show retry without discarding saved edits. Explain that Refresh checks for available bank updates.
- Refresh account data, dashboard metrics, category and merchant rankings, recent rows and the filtered transaction page on committed changes. Label incomplete history and comparisons, including periods outside provider coverage. Distinguish pending rows and possible duplicates. Keep or exclude only after review. Preserve original source labels and override affordances. No CSV dependency.
- Disconnect confirmation names the institution and affected masked accounts. Explain when refresh stops, when access is revoked and which records will be deleted. Offer explicit history retention, unchecked initially. Show pending or retry until provider confirmation. Provide a separate destructive confirmation to delete retained linked history. Preserve independent manual entries.

## Components and charts

- Use Nova Button, Dialog, Sheet, Table and form primitives. One primary action per context. Destructive confirmation names the record. Keep field errors inline and retain input on failure. Use Sonner for noncritical completion only.
- TanStack Table uses controlled server sorting, filters and pagination. Include account, category, merchant, date and amount. Default newest first. Show sort state and result range. Provide named row actions independent of row click. On narrow layouts expose omitted fields via details.
- Budget rows show spent, limit and remaining or amount over, with labelled progress and text overage. Preserve uncapped percentages in text.
- Recharts inside responsive containers, 280px desktop and 220px compact plot height. Use 2px solid lines, 4px hover dots, dashed 4/4 prior series, horizontal 1px grid and labelled zero baseline. Start bars at zero, extend below for net refunds. No 3D, dual axes or smoothed curves. Use monthly lines, paired income/spend bars, daily columns and ranked category/merchant bars. Future buckets are gaps. Provide precise CAD tooltips on focus, tap and hover plus an equivalent table.
- Reserve final dimensions for skeletons, mark regions busy, show empty filters with Reset and errors with Retry. Distinguish unavailable data from zero. Show last successful sync and attention state.
- Aim for WCAG 2.2 AA. Verify text contrast 4.5:1, large text and essential UI 3:1 in both themes. Pair colour with text, symbols or patterns. Use semantic landmarks, skip link, heading order, visible 2px ring with 2px offset, keyboard controls, labelled inputs, focus traps and Escape dismissal. Target 44px touch areas. Announce changed results politely. Check 320px width, 200% zoom and screen-reader navigation.
- Use CSS transitions 120ms for feedback and 180ms for drawers. Reserve Motion for meaningful transitions. Disable nonessential motion and chart animation under reduced motion.
