# Plataforma de operaciones (UPDS)

> Category: Productivity & SaaS
> Internal operations app of UPDS (Bolivia): Soporte técnico and Laboratorios/Auxiliares
> behind one login. Angular 22 + Tailwind v4, UPDS institutional type (Montserrat headings,
> Arial text), UPDS blue brand, light and
> dark mode. Data-dense, Spanish UI, built for desktops and phones on the floor.

Source of truth: the running Angular app `frontend-angular`. Every value below was read from
`src/styles.css`, `src/app/compartido/*` and `src/app/paginas/layout/layout.component.ts`.

This file is the shared source of truth for the designer and the developers. Sections 1–15 are
identical to the OpenDesign design system `upds-operaciones`
(`~/.open-design/data/design-systems/upds-operaciones/DESIGN.md`); edit both together. The
Spanish working guide is at the end ("Guía de trabajo con OpenDesign").

## 1. Product and atmosphere

- **Name:** `Plataforma de operaciones` (constant `NOMBRE_APP` in `core/marca.ts`; never hard-code
  it; it was "UPDS Operaciones" until the 2026-10 login redesign). Tagline `LEMA_APP`: "Soporte
  técnico, laboratorios y auxiliares". Campus: `EQUIPO_SEDE` "UPDS Sistemas" + `SEDE` "Sede Santa
  Cruz" (`SEDE_CORTA` "Sede SCZ" on narrow screens).
- **One shell** for both systems: a grouped sidebar shows each user every screen their role
  allows (no SOPORTE/AUXILIARES toggle). The brand subtitle follows the role (`subtituloRol`):
  "Soporte técnico", "Laboratorios y auxiliares" or "Laboratorios y soporte".
- **Soporte roles:** Jefe (administrador), Encargado de auxiliares, Auxiliar, Técnico, Decano,
  Invitado (sin acceso).
- **Users:** technicians and lab assistants working fast on a phone between rooms; Jefe and
  Decano reading dashboards and reports on a desktop.
- **Mood:** calm, technical, quietly efficient. Content first, chrome second. Flat cards with a
  hairline border on a cool grey page. One strong colour (marca blue) for actions and the
  sidebar. No gradients, no glassmorphism, no illustrations, no marketing hero sections.
  **One approved exception: the login backdrop** (§5 Login), outside the app shell.

### 1.1 UPDS institutional identity (Manual de Identidad Corporativa 2024)

The university's identity manual is the base of the brand in the app. Everything below comes
from it; the app tokens (§2, §3) implement it. When the manual and a habit of the app disagree,
the manual wins.

**Isologo** (main mark): the nine spheres (the nine departments of Bolivia, the national reach
of the UPDS) held by the figure, over the words "UNIVERSIDAD PRIVADA / DOMINGO SAVIO". It is
always the first choice.
- Main version in colour: spheres green (centre column), blue (diagonals) and red (outer sides),
  blue figure, "UNIVERSIDAD PRIVADA" in red over "DOMINGO SAVIO" in blue. Only on white.
- Monochrome versions when colour is not possible: navy on **white**, **celeste** or **plomo**
  backgrounds, and white on **blue**. Black and white only for print.
- In the app: `public/isologo-upds.png` (navy monochrome, transparent; `.logotipo-upds` turns it
  white in dark mode). The app icon uses the symbol (spheres + figure) white on blue (§5).
- **Never**: other colours or backgrounds outside the palette, distort, outline/border, rotate,
  effects (shadow, glow, transparency), stretch or squeeze, rearrange its parts, or hide parts
  (e.g. the spheres alone, the symbol cut by the edge of the screen).

**Logotipo** "UPDS" (wordmark, horizontal and vertical versions): only where the space is low and
wide (a bar, a tab). It does not replace the isologo in official places. Same colour and
prohibition rules. In the app: `public/logotipo-upds.png` (sidebar lockup, login campus tab).

**Slogan**: "Profesionales **+** humanos", handwritten, navy with the "+" in celeste (white
with a celeste "+" on blue). Never retype it in another font. In the app: under the login card
(`font-eslogan`, §3); the text constant is `LEMA_UPDS` ("Profesionales más humanos") for screen
readers.

**Corporate colours**

| Role | Name | HEX (RGB) | Pantone | App token |
|---|---|---|---|---|
| Primary | UPDS blue | `#223B82` (34 59 130) | P 102-16 U | `--color-identidad` / `--color-acento` `#223b87` (same blue, rounded for contrast) |
| Primary | Medium blue | `#0085C0` (0 133 192) | P 116-8 U | Focus/hover family; ≈ 4.1:1 on white: icons, borders and large text only |
| Primary | Celeste | `#27BCEE` (39 188 238) | P 115-6 U | `--color-identidad-celeste`, `--color-identidad-punto`; decoration only, never text on white |
| Secondary | Plomo (grey) | `#C1C0C0` (193 192 192) | P 179-5 U | Borders and dividers only, never text on white |
| Secondary | Teal | `#00A08C` (0 160 140) | P 2402 U | Success accents |

**Faculty colours** (only to tell faculties apart, as an accent, never as the main colour):
Ciencias Sociales `#003A61` · Ciencias Empresariales `#BF0811` · Ingeniería `#008942` ·
Ciencias Jurídicas `#87868A` · Ciencias de la Salud `#5FAEC9`.

**Typography**: the manual's family is **Arial** (incl. Arial Black), **Calibri**, **Montserrat**
(Semibold) and **Univers Condensed Bold**. In the app:
- Headings, buttons, group labels: **Montserrat** (`font-titulo`, loaded from Google Fonts).
- Body text, labels, tables, inputs: **Arial** (`font-texto`; a system font, Calibri as fallback).
- Arial Black and Univers Condensed Bold: print and large display pieces only (posters, PDFs),
  not the UI. Univers is not a web font.
- Codes, clocks and figures keep a monospace (`font-mono`, Red Hat Mono): the manual has none
  and codes need fixed-width digits.
- The slogan is the only handwritten text (`font-eslogan`).

Source: `Manual de Identidad Corporativa UPDS 2024` (PDF). For vector files of the isologo and the
wordmark ask Comunicación / Marketing UPDS.

## 2. Color palette and roles

### Tokens semánticos

The look of the app is a set of **semantic tokens** defined once in `styles.css`: the
Tailwind v4 `@theme static` block holds the light values and `:root.oscuro` redefines the same
names for dark mode. **Swapping a visual direction (A–E) means changing only these values**;
no component, page or template changes. Components must never hard-code colours (no hex, no
`rgb()`, no raw palette for meaning), fonts or shadows: they use the classes generated from the
tokens. Default values are direction **E2 (UPDS)**: one navy accent, red/amber/green only for
status, UPDS institutional type (§1.1).

| Group | Token (CSS variable → Tailwind class) | Light (E2) | Dark (E2) | Use |
|---|---|---|---|---|
| Surfaces | `--color-fondo` → `bg-fondo` | `#f3f5fa` | `#071027` | Page background |
| | `--color-superficie` → `bg-superficie` | `#ffffff` | `#0e1a3b` | Cards, inputs, header |
| | `--color-superficie-2` → `bg-superficie-2` | `#f7f8fc` | `#132249` | Table header, row hover, inset blocks |
| | `--color-superficie-3` → `bg-superficie-3` | `#edf0f7` | `#1a2b58` | Hover of ghost controls, segmented track |
| | `--color-borde` → `border-borde` | `#e6eaf2` | `#1a2a55` | Card border, dividers |
| | `--color-borde-fuerte` → `border-borde-fuerte` | `#d5dce8` | `#26396d` | Control border |
| | `--color-lateral` → `bg-lateral` | `#ffffff` | `#0a1431` | Sidebar and mobile header |
| Text | `--color-texto` → `text-texto` | `#0f1b3d` | `#e8edfb` | Body text, titles |
| | `--color-texto-2` → `text-texto-2` | `#3b4970` | `#b4c0e0` | Secondary text, hints, labels |
| | `--color-texto-3` → `text-texto-3` | `#56658c` | `#8e9cc6` | Captions, group labels, icons (≥ 4.5:1) |
| Accent | `--color-acento` → `bg-acento` | `#223b87` | `#3a5ed3` | Primary action fill, active bar, selection |
| | `--color-acento-hover` → `hover:bg-acento-hover` | `#1a2e6c` | `#4a6de2` | Primary hover |
| | `--color-acento-suave` → `bg-acento-suave` | `#e8edf9` | `rgb(110 145 255 / .14)` | Active menu item, selected row, tints |
| | `--color-acento-texto` → `text-acento-texto` | `#223b87` | `#a3bbff` | Links, accent text on any surface |
| | `--color-foco` | `#2d4fbf` | `#a3bbff` | Focus outline (`:focus-visible`) |
| Status | `--color-ok-{fondo,texto,punto}` | `#e2f2e9` · `#0b7a41` · `#118c4b` | 13% tint · `#5edc9c` · `#22c477` | Done, operative, available |
| | `--color-atencion-{fondo,texto,punto}` | `#fbefd6` · `#8a5300` · `#e09a12` | 13% tint · `#f5c35a` · `#f2b23a` | Needs a look, pending, busy |
| | `--color-critico-{fondo,texto,punto}` | `#fce5e7` · `#c50d20` · `#e50f25` | 14% tint · `#ff9aa2` · `#ff4757` | Act now, rejected, expired |
| Domain | `--color-cedida` → `bg-cedida`, `border-cedida`; `--color-cedida-{fondo,texto}` | `#9333ea` · `#f3e8ff` · `#6b21a8` | `#c084fc` · 14% tint · `#d8b4fe` | Ceded lab: a cesión or a class relocated so another one takes its lab (panel blocks via `COLOR_CEDIDA` / `fondoBloque()` in `core/cedidos.ts`, "cedido por" boxes, date chips) |
| Brand | `--color-esfera-{roja,verde,azul}` | `#e50f25` · `#118c4b` · `#223b87` | `#ff4757` · `#22c477` · `#5b86ff` | The three shield spheres (logo, live, loader) only |
| | `--color-identidad` → `bg-identidad` (+ `--color-identidad-linea`) | `#223b87` (line `#124f95`) | `#0a1431` (line `#26396d`) | Institutional surface: login backdrop, legal pages header, PWA theme colour |
| | `--color-identidad-profundo`, `--color-identidad-punto` | `#14214c` · `rgb(39 188 238 / .55)` (UPDS celeste) | `#050b1d` · `rgb(91 134 255 / .45)` | Login backdrop only: the edge the blue deepens to, and its dots and spheres |
| | `--color-identidad-celeste` | `#27bcee` | = | The "+" of the login slogan only |
| Fonts | `--font-eslogan` → `font-eslogan` | Segoe Print (Patrick Hand where it is missing) | = | The login slogan only; never for UI text |
| | `--filtro-logotipo` | `none` | `brightness(0) invert(1)` | CSS filter of the navy UPDS wordmark image |
| Print | `--color-papel` → `bg-papel`; `--color-tinta` | `#ffffff` · `#0f1b3d` | = (same on purpose) | Paper and ink of what ends up printed: the signature pad of the actas de entrega (`app-firma-pad`) and the signature thumbnail; the drawn PNG uses the ink, so it prints the same in both themes |
| Radii | `--radius-tarjeta` → `rounded-tarjeta` | 16px | = | Cards, sheets |
| | `--radius-control` → `rounded-control` | 12px | = | Buttons, inputs, menu items |
| Shadows | `--shadow-sombra-{1,2,3}` → `shadow-sombra-N` (values in `--sombra-N`) | navy-tinted | inset highlight + black | 1 = buttons/chips, 2 = hover/floating card, 3 = sheets, dialogs, off-canvas menu |
| Fonts | `--font-texto` → `font-texto` (also `font-sans`) | Arial (Calibri fallback) | = | Body, labels |
| | `--font-titulo` → `font-titulo` | Montserrat | = | `h1`–`h3`, buttons, group labels |
| | `--font-mono` → `font-mono` | Red Hat Mono | = | Codes (LAB-04, #1285), clocks, figures |

Rules:

- Status tones mean **status only**: `ok` / `atencion` / `critico` map 1:1 to the chip tones
  `exito` / `aviso` / `error` of `ESTADOS_APP` (§9.2) and to `colorEstado()` in charts. Text on a
  status tint uses `*-texto`; solid `*-punto` only paints dots, bars and meters.
- Cards stay flat (border, no shadow). Shadows mark what can be pressed or what floats.
- ECharts reads the same variables on every light/dark change (`tema-graficos.ts`), so charts
  follow a direction swap too.
- **Legacy scales are mapped onto the tokens** so existing pages follow a swap: `slate-50/100`
  → `superficie-2/3`, `slate-200/300` → `borde`/`borde-fuerte`, `slate-500` → `texto-3`,
  `slate-600/700` → `texto-2`, `slate-800/900` → `texto`; `marca-50` → `acento-suave`,
  `marca-100…400` → accent tints, `marca-500/600` → `acento`, `marca-700/800` → `acento-texto`
  (`marca-900` is a fixed navy kept only for the login backdrop). New code uses the semantic
  names; the mapping exists so old classes do not freeze the look.
- Category palettes (`emerald` "libre", `orange` fuera de turno, `sky` info, `purple`, `rose`…)
  are not status and keep their own hues with dark overrides in `styles.css`.

**Charts** use the categorical tokens `--serie-1…6` defined once in `styles.css` (`:root` and
`:root.oscuro`) and state colours from `ESTADOS_APP` through `colorEstado()`; never pick chart
colours by hand. New charts use `app-grafico` (ECharts, §9.6).

## 3. Typography

- **Families (tokens, §2), from the UPDS identity manual (§1.1):** `font-titulo` **Montserrat**
  for `h1`–`h3`, buttons and group labels (Google Fonts, `index.html`); `font-texto` **Arial**
  for body, labels, tables and inputs (system font, Calibri fallback, nothing to download);
  `font-mono` Red Hat Mono **only** for codes, clocks and figures (KPI values, LAB-04, #1285).
  `font-eslogan` only for the login slogan. Never another family in the UI.
- **Numbers:** `font-feature-settings: 'tnum' 1` on `body` (tabular figures for tables, hours).
- **Scale (Tailwind):** page title `text-2xl font-bold` (24px) · card/section title
  `font-semibold` at base 16px · body and tables `text-sm` (14px) · labels `text-[13px] font-medium`
  · captions/meta `text-xs` (12px) · sidebar group headers `text-xs font-semibold tracking-wide text-white/75` (sentence case).
- **Inputs use 16px on phones** (`text-base sm:text-sm` in `.campo`): under 16px iOS zooms the page.
- Line-height 1.5 for body, `leading-tight` for stacked name/subtitle pairs.
- Sentence case everywhere, sidebar group headers included.

## 4. Spacing, radius and elevation

- **Grid:** Tailwind 4px scale. Page padding `p-4 lg:p-6`. Card padding `p-4` (dense: `px-3 py-2`).
  Gap between page sections `mb-4` / `space-y-4`. Inline control gaps `gap-2` / `gap-3`.
- **Radius:** tokens `rounded-control` (buttons, inputs, menu items) and `rounded-tarjeta`
  (cards, sheets); `.btn-sm` uses `rounded-lg`; chips and avatars `rounded-full`.
- **Elevation:** cards are flat (`.tarjeta` = border, no shadow). Shadows only on interactive or
  floating layers through `shadow-sombra-1/2/3` (primary button, modal, side panel,
  notifications, dropdowns, bottom sheet). Overlay backdrop `bg-black/40`.
- **Motion:** short and calm, never bouncy, never on data refresh. Tokens in `styles.css`
  (`:root`, "MOTION"): `--mov-rapido` 120 ms (menus, popovers, anything leaving), `--mov-normal`
  180 ms (route cross-fade, modal, sheets, side panel), `--mov-lento` 220 ms (the ceiling: sidebar
  width); `--curva-entrada` (ease-out) for arriving, `--curva-salida` (ease-in) for leaving; shared
  keyframes `aparecer` / `desaparecer`. Hover/focus feedback keeps Tailwind `transition` (150 ms).
  - **Routes:** `withViewTransitions` (`app.config.ts`) + `alCrearTransicionRuta`
    (`core/transiciones.ts`, Vitest spec): only `main.contenido-ruta` cross-fades (old out
    `--mov-rapido`, new in `--mov-normal`); the root snapshot does not animate, so the sidebar, top
    bar and status line stay still. Skipped on first load, when only the query string changes
    (filters, `?lab=`), under reduced motion, and where `document.startViewTransition` is missing.
  - **Overlays and feedback:** Angular's native `animate.enter` / `animate.leave` with the classes
    in `styles.css` (no `@angular/animations`): backdrops `entra-fundido`/`sale-fundido`;
    `app-modal` and `app-confirmacion` boxes `entra-caja`/`sale-caja` (fade + 0.98 scale + 6px
    rise); side panel `entra-panel`/`sale-panel` (32px from the right); phone bottom sheets
    (`app-hoja-estado`, Centro lab sheet) `entra-hoja`/`sale-hoja` (from below); toasts
    `entra-aviso`/`sale-aviso`; avisos panel and the date popovers `entra-flotante`. CDK menus
    (`.menu-flotante`) fade in from their own class. Entering uses `--mov-normal` (popovers
    `--mov-rapido`), leaving always `--mov-rapido`. New overlays reuse these classes.
  - **Sidebar:** groups open/close by height (`.grupo-menu` animates `grid-template-rows` 0fr↔1fr,
    closed = `.grupo-cerrado`, invisible once closed so links leave the tab order); the rail
    collapse animates width with `--mov-lento` + `--curva-entrada`.
  - **Figures:** `appCifra` (`compartido/cifra.directive.ts`, helpers + Vitest spec in
    `compartido/cifra.ts`) counts from the previous number to the new one over `--mov-cifra`
    (400 ms, cubic ease-out) only when the number changes; the first value, words ("—") and
    reduced motion are written directly. Used by `app-kpi` (Centro, Desempeño, Soporte
    dashboard), Desempeño's cierres figures and the Vencimientos summary chips and group counts
    (`app-estado-chip` projects extra content after its label). Hosts use `tabular-nums`.
  - **Save confirmation:** `button[appBotonGuardar]` (`compartido/boton-guardar.directive.ts`,
    helpers + Vitest spec in `compartido/guardado.ts`): `[appBotonGuardar]="guardando()"` covers the
    label with a spinner (`aria-busy`), `[guardado]="guardado()"` with "✓ Guardado"
    (`textoGuardado`, e.g. "Creado", "Registrado"), announced once in a shared polite live region.
    The overlay inherits the button's background, colour and radius; the button keeps its width
    (it reserves room for the ✓ text on first render, and the label no longer switches to
    "Guardando…"). The page calls `await confirmarGuardado(this.guardado)` after a successful save
    and before closing/resetting (900 ms). Used by every primary submit of: Vencimientos (save,
    renew), Usuarios (create), `crud-tabla`, permission matrix, lab attentions, Soporte edit and
    Nueva atención, side-panel asignación/evento/cesión, Cerrar turno and its edit.
  - **Row just saved:** after a create/edit the page calls `ResaltadoService.marcar(lista, id)`
    (`core/resaltado.service.ts`, helpers + Vitest spec in `core/resaltado.ts`) once its list has
    reloaded; the row with `appResaltar="<lista>" [resaltarId]="id"` (`compartido/resaltar.directive.ts`;
    `resaltarId` also takes several ids or the items of a grouped row) fades from `acento-suave`
    to its own background over `--mov-resaltado` (1.2 s) and scrolls into view only if off-screen
    (`block: 'nearest'`; instant and without the fade under reduced motion). The mark is spent on
    first use and expires after 5 s, so a later reload or polling never flashes the row again.
    Lists: Vencimientos (save, renew), Usuarios (create), `crud-tabla` (`catalogo-<tabla>`), lab
    attentions (grouped rows), Soporte attentions (edit).
  - **Live state:** the green "Todo operativo" dot (status line and phone chip) breathes with
    `.punto-vivo` (opacity, `--mov-latido` 2.4 s) — the only infinite motion inside the app
    besides loaders (the login backdrop, outside the shell, is the approved exception, §5).
    `appSenal` (`compartido/senal.directive.ts`, rule + Vitest spec in `compartido/senal.ts`)
    plays a one-off class when live data changes: Centro lab tiles and Laboratorios cards flash a
    ring once (`destello-critico` / `destello-atencion`, `--mov-destello` 600 ms) when their
    semáforo gets worse; the bell shakes once (`sacudir`, `--mov-sacudida` 480 ms) when unread
    avisos go up (`AvisosService.leido` marks the first read so loading never shakes it). Never on
    first render, never when a refresh brings the same value, never under reduced motion.
  - **Hover cards:** `appFicha` opens `app-ficha-flotante` (CDK overlay, `.tarjeta`-like surface with
    `shadow-sombra-2`, `entra-flotante`) after 300 ms of mouse hover or on keyboard focus (↓/Enter
    move into its link; Escape or Tab inside close it and return focus); touch/pen open it on tap
    and the tap does not follow the host's link. Close on leave (150 ms grace to reach the card),
    Escape, a press outside or scroll. Skeleton while loading; data from existing endpoints only
    (`/api/usuarios`, `/auxiliares`, `/tablero-laboratorios`, PC ficha), cached 60 s; without the
    module behind it (`MODULOS_FICHA`: técnico → soporte_atenciones, auxiliar → equipo, lab →
    tablero + laboratorios, PC → laboratorios) the card shows only the name and reads nothing.
    Used on: lab attentions (lab code, author, PC links), Soporte attentions (técnico), "El equipo
    ahora" (Centro + Inicio Soporte), Cierres (author). Not on Centro lab tiles or Laboratorios
    cards: those already open the lab's full detail on hover/tap.
  - Data refreshes (status line, Centro polling) never add or remove these elements, so they never
    animate; `@if (x; as y)` keeps its block while the value changes.
  - `prefers-reduced-motion: reduce` disables every animation and transition globally (including
    `::view-transition-*`); `animate.leave` then removes the element at once. Do not fight it.

## 5. Layout: the app shell

From `paginas/layout/layout.component.ts`:

- **Sidebar** `aside` (E2), `w-64` (`lg:w-16` when collapsed to icons, remembered in
  `localStorage` key `laboratorios-menu-colapsado`), `bg-lateral` (white in light mode, navy in
  dark) with a `border-borde` edge. Fixed off-canvas on phones (`-translate-x-full` until opened
  from the mobile header, `shadow-sombra-3` while open), in the flow from `lg`.
  1. **Logo lockup**: the three shield spheres (`.esfera`, `.esfera-verde`, `.esfera-azul`, colours
     `--color-esfera-*`) + the UPDS wordmark image (`public/logotipo-upds.png`, `.logotipo-upds`
     applies `--filtro-logotipo`: navy in light, white in dark) + a hairline + "Operaciones"
     (`font-titulo`, never truncated: `gap-2`, `px-4`, label `shrink-0 whitespace-nowrap`). It links
     to `/`; on the collapsed rail only the spheres remain. The collapse
     handle is a 24px round button on the sidebar edge.
  2. **Nav** (`aria-label="Menú principal"`, scrolls on its own, footer stays pinned), built from
     `GRUPOS_MENU` in `paginas/layout/menu.ts`: group → optional quick `acciones` (buttons that
     open a side-panel form) + items `{ruta, etiqueta, icono, visible(auth), enfoque}`. An entry
     shows when `visible` (the route guard's rule) passes **and** the role's `enfoque` includes it
     (`enFoco()`, the single hook where P3 adds per-user overrides); a group with nothing visible
     is hidden. The focus only shapes the menu: pages outside it stay reachable by URL and links.
     Groups, in order: **Mi día** · **Asignaciones** · **Soporte** · **Laboratorios** ·
     **Supervisión** · **Administración** · **Mi cuenta**. Menu per role:
     - **Jefe** (also the infrastructure manager): Inicio (Centro de control) · Soporte (Inicio
       Soporte, Atenciones de soporte, Dashboard, Reportes, Jerarquía, Horarios de técnicos) · Supervisión (Laboratorios, Cierres de turno, Desempeño,
       Laboratorios por turno, Auxiliares) · Administración (Usuarios, Auditoría, Configuración).
     - **Técnico**: Inicio (Inicio Soporte) · Atenciones de soporte (+ Dashboard, Reportes,
       Jerarquía, Horarios de técnicos with the dashboard flag) · Laboratorios.
     - **Encargado**: Mi turno, Grilla del día, Cerrar turno · Laboratorios (Atenciones de
       laboratorio, Objetos perdidos, Novedades, Guías rápidas, Actividad del día, Laboratorios,
       Software, Registros) · Supervisión (Cierres de turno, Desempeño, Laboratorios por turno,
       Auxiliares) · Configuración.
     - **Auxiliar**: Mi turno, Grilla del día, Cerrar turno, Mi horario · the Laboratorios group.
     - **Decano**: Inicio (day grid) · Asignaciones ("Nueva asignación" `bg-acento` primary,
       "Evento o defensa" `border border-borde-fuerte`, Registros) · Laboratorios (Novedades, Laboratorios).
     - Everyone: **Mi cuenta** (Perfil, Bloc de notas, Sugerencias).
  3. Quick actions render only inside their group (today only the Decano's Asignaciones); there is
     no quick-action block above the nav.
  4. Group header: sentence-case label (`font-titulo text-[12.5px] font-semibold text-texto-3`),
     groups told apart by label + spacing only (no coloured dots); a `button` with
     `aria-expanded` + `aria-controls`, chevron `abajo`/`siguiente`;
     every group starts open, closed groups are remembered in `localStorage`
     (`upds.menu.grupos-cerrados`) and the group holding the current page reopens itself.
  5. Links `.enlace-menu` (`min-h-[38px] rounded-[10px] px-2.5 text-sm font-medium text-texto-2`,
     icon 17px `text-texto-3`), `title` + `aria-label` with the item name, `aria-current="page"`
     when active (only the most specific matching entry: `rutaMenuActiva`, so a sub-section such as
     Insumos does not light its parent Inventario too); active `.enlace-menu-activo` = the single accent: `bg-acento-suave
     text-acento-texto font-semibold` + a 3px `bg-acento` bar on the sidebar edge. Every item has
     its own icon. The nav scrolls with a thin scrollbar visible only on hover (`.scroll-menu`).
  6. **Collapsed rail** (desktop): every item icon-only (name in `title`), group headers turn
     into thin `border-borde` separators, nothing wider than 64px.
  7. Footer card (`rounded-[14px] bg-superficie-2`): initials avatar, name + role, theme toggle
     (`sol`/`luna`), logout (`salir`). Under it, one quiet line "UPDS Sistemas · Sede Santa Cruz"
     (`text-[11.5px] text-texto-3`, hidden on the collapsed rail): the campus watermark, so no
     other area passes the system off as its own. On phones the sidebar is off-canvas, so the
     phone header repeats it under the lockup ("UPDS Sistemas · Sede SCZ", `[data-sede-movil]`,
     10.5px): it is visible on every screen and every size. It is
     not a floating badge on purpose: every corner of the shell is taken (top bar actions top
     right, toasts and the Mi turno pill bottom right, this footer bottom left).
- **Top bar.** Desktop, Jefe only: a compact **status line** (`app-linea-estado`) — clock
  (`font-mono`), long date (from `xl`), current turno ("Turno mañana 07:00–13:00") and the labs
  semáforo summary, linked to `/laboratorios`: "Todo operativo" (ok dot) when no lab is red,
  otherwise "N laboratorios en rojo" (critico), plus "N por revisar" (atencion) for yellow labs;
  then the avisos bell and the primary action "Registrar atención". Other roles: the bell only.
  Data is real and comes from `EstadoOperacionesService` (`paginas/layout`): turno hours from
  `GET /horarios-turno` + `turnoDeLaHora`, labs from `GET /tablero-laboratorios` (re-read every
  60 s), presence from `GET /usuarios/me`. A part without data is left out. There is no global
  search yet, so the bar has no search button.
- **Phone header** (`lg:hidden`, `bg-lateral`): menu button, logo lockup, bell; for the Jefe a
  second row with one status chip ("Todo operativo · 2 por revisar") that opens a bottom sheet
  (`app-hoja-estado`: modal dialog, focus trapped, Escape/backdrop close, focus back to the
  chip) with the red labs and their reasons, labs to review, clock + turno, "Ver laboratorios"
  and **Mi estado** (presence chip; Disponible/Ocupado when the backend allows the change).
  Content starts within the top ~100px. The header uses no `backdrop-filter`: it would become
  the containing block of the fixed sheet.
- **Login** (`paginas/login/login.component.ts`, outside the shell), redesigned 2026-10:
  - **Backdrop** `.fondo-login` (styles.css), the approved exception to "no gradients / no
    infinite motion": `--color-identidad` deepening to `--color-identidad-profundo`, a floor of
    `--color-identidad-punto` dots in perspective drifting sideways like a marquee
    (`.fondo-login-piso`, 6 s loop), a fine white dot sky drifting the other way
    (`.fondo-login-cielo`, 40 s) and three blurred spheres floating (`.fondo-login-esfera`,
    14 s). Pure CSS, no images; the global reduced-motion rule stops it.
  - **No scroll on desktop:** the custom variant `pantalla-baja` (styles.css: ≥ 640px wide and
    ≤ 760px tall, e.g. a 1366×768 laptop at 100 %) shrinks the isologo, paddings and slogan so
    the whole login fits; checked at 1366×650 and 1536×730.
  - **Card** (`.tarjeta shadow-sombra-3`, max 22rem, centred, no page scroll on desktop): the
    full isologo (`public/isologo-upds.png`, navy, `.logotipo-upds` turns it white in dark mode),
    `NOMBRE_APP` as title, "Inicia sesión para continuar". Under the card the slogan as the UPDS
    manual draws it: "Profesionales **+** humanos" handwritten (`font-eslogan`: Segoe Print, the
    prototype's font, where the system has it; elsewhere Patrick Hand, of which index.html loads
    only those letters) with the "+" in `--color-identidad-celeste` (#27bcee); screen
    readers get `LEMA_UPDS`. Legal links at the bottom (white on blue).
  - **Email first**: "Correo electrónico" + "Continuar" (`POST /api/auth/verificar`), then one
    step per answer: `password` → "Ingresa tu contraseña" (email chip to go back, Mostrar/Ocultar,
    "¿Olvidaste tu contraseña?" explains that the Jefatura resets it from Usuarios: there is no
    email reset); `google` → "Entra con Google"; `sin_acceso` → "Este correo no tiene acceso";
    `nueva` → "No encontramos una cuenta" + "Solicitar una cuenta" (nombre, correo read-only,
    motivo optional; `POST /api/auth/solicitud` creates a waiting Invitado, same aviso as an
    unknown Google sign-in). A sent request, and an email that is still `espera`, go to the
    **shared waiting screen `/espera`** (`EsperaComponent`), not to a card step.
  - **Shared frame** `app-marco-login` (`paginas/login/marco-login.component.ts`): backdrop,
    campus tab, slogan and legal links around a projected card. The login and `/espera` both use
    it, with the same card (`.tarjeta shadow-sombra-3`, max 22rem); a new screen outside the shell
    reuses it instead of copying the backdrop.
  - **`/espera` has two flavours**: a signed-in Invitado (Google) re-reads its perfil, as before;
    a request **without a session** (the form verifies no email, so it never gets a session) is
    kept in `sessionStorage` (`AuthService.recordarSolicitud`) and re-checked every 15 s with
    `POST /api/auth/verificar`; once it stops waiting the page returns to the login with a notice
    (`avisoTrasRevision`). It shows "Solicitud enviada" once, the name and email, and "Usar otro
    correo" instead of "Cerrar sesión". The `exigirInvitado` guard lets that request in.
  - The official Google button ("Continuar con Google", GIS-rendered, never restyled) shows on the
    email step under an "o" divider and on the `google` step.
  - **Campus tab** `[data-sede]`: white tab pinned to the top-right corner with a curved inner
    corner (`rounded-bl-[40px]`, `shadow-sombra-2`): UPDS wordmark | "Sistemas" over "Sede Santa
    Cruz" ("Sede SCZ" on phones). The login has no app chrome, so that corner is free; inside the
    shell the campus goes in the sidebar footer instead (§5 Sidebar, item 7).
- **App icon** (2026-10): the UPDS symbol (spheres + figure, no text) in white on
  `--color-identidad` blue, in every size: `favicon.ico` (16/32/48, rounded tile),
  `iconos/icono-192.png` and `icono-512.png` (rounded tile), `iconos/icono-maskable-512.png`
  (full bleed, symbol inside the 80 % safe zone) and `apple-touch-icon.png` (opaque square:
  iOS rounds it). Never the spheres alone (the manual forbids hiding parts of the isologo).
- **Installable app (PWA):** `public/manifest.webmanifest` ("Plataforma de operaciones" / "Operaciones",
  theme `#223b87` = `--color-identidad`, icons in `public/iconos/` + `apple-touch-icon.png`,
  `favicon.ico`); Angular service worker (`ngsw-config.json`: app shell + JS/CSS prefetched,
  images/fonts lazy, no `dataGroups`, `/api/**` excluded from navigation) registered only in
  production builds (`registerWhenStable:30000`). `ActualizacionService` (`core/`, rules + Vitest
  spec in `core/actualizacion.ts`) shows one persistent toast "Hay una nueva versión ·
  Actualizar" on `VERSION_READY` (toasts accept an action: `NotificacionesService.conAccion`) and
  re-checks when the tab becomes visible (≥ 15 min apart). nginx serves `ngsw-worker.js`,
  `ngsw.json` and the manifest with `Cache-Control: no-cache`. Service workers need a secure origin
  (HTTPS or localhost): over plain HTTP on the Tailscale IP the app works as before, uninstallable.
- **Main:** `flex-1 overflow-y-auto px-4 pt-2 pb-4 lg:p-6`. Global loading (the three spheres
  breathing) and error states live here.
- **Side panel:** forms for asignación, cesión, reserva and laboratorio slide in from the right
  through `PanelesService` + `app-panel-lateral`; prefer it over new modals for long forms.
- **Page structure** (every screen): page header (title, subtitle/count, actions) → optional
  error banner → filters → content cards/tables → paginator.
- **Routes:** `/` lands each role on its home (`rutaInicio` in `core/rutas-inicio.ts`): Jefe →
  `/centro` (Centro de control, `exigirAdmin`), Técnico → `/soporte/inicio`, Auxiliar and
  Encargado → `/mi-turno`, Decano → the day grid.
  The grid is also on `/dia`. `/usuarios` is Jefe-only (`exigirAdmin`); `/configuracion` is
  Jefe + Encargado (`exigirGestionAuxiliares`).
  `/tablero-laboratorios` redirects to `/laboratorios`, which carries the lab semáforo;
  `/laboratorios?lab=<id>` opens that lab's side panel.
- **Laboratorios** (`paginas/laboratorios/laboratorios.component.ts`, E2 "Laboratorios"): no
  decorative header (title, Software link, one summary line of PCs operativas/total, mantenimiento,
  baja from the tablero), semáforo filter chips with counts using the Centro de control words
  (Todos / Atender hoy / Revisar / En orden; they wrap on phones, never cut) and a search box
  (code, name, location). Cards (1 column on phones, 2 from `md`, 3 from `xl`, 4 from `2xl`):
  code (mono), name, semáforo pill, only red/yellow cards tinted, what runs now or "Libre hasta las
  HH:MM" (the `centro/salas-ahora.ts` helpers over `GET /estado-ambientes` + today's
  `GET /ocupaciones`), PCs operativas/total, a quiet PC mini grid by PC state (operativa neutral,
  inactiva dark, mantenimiento amber, baja striped, outlined when attended in 7 days), the reasons
  and the last record. The whole card is a button that opens the lab's side panel (croquis,
  horario, QR stickers).
- **Centro de control** (`paginas/centro/`, Jefe home, E2 "Inicio · Jefe"): protagonist
  **Laboratorios ahora** (`app-labs-ahora`): one button tile per lab of `GET /tablero-laboratorios`
  (grid only, no invented floor plan; 2 columns on phones up to 5 at wide widths through
  container queries). Tile = code, semáforo dot (+ "Atender hoy"/"Revisar" text), what runs now
  (`GET /estado-ambientes`) or "Libre hasta las HH:MM" / "Libre el resto del día" (next of today's
  `GET /ocupaciones`), and PCs operativas/total (live PC usage is not recorded yet, and the card
  says so). Only red/yellow tiles are tinted (`bg-critico-fondo`/`bg-atencion-fondo`). Hover or
  focus fills the side panel (desktop, `app-detalle-sala`); a tap opens a bottom sheet on phones
  (same pattern as `app-hoja-estado`); left/right arrows walk the tiles. "En vivo · hace N s"
  uses the `.vivo` spheres (`.vivo-pausa` after a failed read). Refresh: labs every 30 s,
  occupations every 5 min, figures/team/announcement every 60 s, all paused while the tab is
  hidden (`CentroDatosService`). Below, calmer: one-line greeting (+ Mi estado on desktop), four
  KPI links (Soporte attentions today `GET /api/atenciones/stats` day range, lab attentions today
  `GET /atenciones`, closes to validate `GET /reportes-turno?estado=pendiente`, PCs out of
  service from the tablero), "El equipo ahora" (`app-equipo-presencia` `compacto`), "Anuncio del
  equipo" and a "Red del campus · Próximamente" card with no data.
- **Mi turno** (`paginas/operacion/mi-turno*.ts`, Auxiliar/Encargado home, E2 "Mi turno"):
  protagonist **shift clock** (`app-reloj-turno`, pure helpers in `reloj-turno.ts`): a 270° SVG arc
  from the start to the end of the turno, elapsed part in `stroke-acento`, a "now" knob with a
  soft halo, whole-hour ticks and the upcoming events as dots on the track (the next one larger).
  Centre: time left (mono), progress, or "Tu turno empieza en" / "Tu turno terminó a las". Hours:
  the user's turno of the day from `GET /mi-turno`, otherwise the turno of the hour (A1) from
  `GET /horarios-turno`. Events come from real data only: aperturas/cierres done this turno, classes
  starting/ending in the labs (today's `GET /ocupaciones`, falling back to each lab's class
  now/next) and the cierre de turno at the end. Beside it (below on phones): turno title + status
  pill, "Lo próximo" (`bg-acento-suave`), the agenda and the actions. No blue band. Below: the
  springy opening/closing checklist (`app-checklist-turno`: A2 points, ticks kept on the device
  until every point is ticked, then one tap saves the apertura_lab/cierre_lab ticket with every
  point "Bien"; problems go to the full form), "Pendientes y avisos" (`app-pendientes-turno`) and a
  quiet card per lab. Phones: "Registrar atención" is a fixed bottom pill (`lg:hidden`) and the page
  keeps `pb-24` so it never covers the last card.

## 6. Existing component classes (`styles.css`)

Use these classes as they are. Do not restyle them per page and do not create look-alikes.

| Class | Recipe (Tailwind) | Use |
|---|---|---|
| `.btn-primario` | `bg-acento text-white shadow-sombra-1 hover:bg-acento-hover`, base `inline-flex gap-1.5 rounded-control px-3.5 py-2 font-titulo text-sm font-semibold` | One main action per area |
| `.btn-secundario` | `border border-borde-fuerte bg-superficie text-texto hover:bg-superficie-3` | Other actions, "Limpiar filtros", "Reintentar" |
| `.btn-peligro` | `bg-critico-punto text-white hover:bg-critico-texto` (dark text in dark mode) | Confirmed destructive actions |
| `.btn-fantasma` | `text-texto-2 hover:bg-superficie-3 hover:text-texto` | Icon buttons, low-emphasis actions |
| `.btn-sm` | `rounded-lg px-2.5 py-1 text-xs` | Inside tables and dense cards (44px on touch automatically, §13.1) |
| `.btn-alternar` | with `.btn-secundario`; `[aria-pressed='true']` → `border-acento bg-acento-suave text-acento-texto` | On/off toggle buttons ("Apliqué esta guía" → "Guía aplicada" with a check). Pressed state comes from `aria-pressed`, never from swapping to `.btn-primario` or a grey fill |
| `.btn-icono` | `inline-flex h-8 min-w-8 rounded-lg text-texto-2 hover:bg-superficie-3` (44×44 on touch) | Icon-only buttons (always `aria-label` + `title`) |
| `.etiqueta` | `mb-1 block text-[13px] font-medium text-texto-2` | Field label, always above the field |
| `.campo` | `w-full rounded-control border border-borde-fuerte bg-superficie px-3 py-2 text-base sm:text-sm focus:border-acento focus:ring-2 focus:ring-acento-suave` | Inputs, selects, textareas |
| `.tarjeta` | `rounded-tarjeta border border-borde bg-superficie` | Every content block |
| `.chip` | `inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium` | Status and tags (colours from §9.2) |
| `.tabla` | `w-full text-left text-sm`; `th` `bg-superficie-2 text-[13px] font-medium text-texto-3`; `td` `border-b border-borde px-3 py-2`; row hover `bg-superficie-2` | Data tables, wrapped in `.tarjeta overflow-x-auto` |
| `.zona-impresion`, `.zona-reporte`, `.no-imprimir` | print helpers | Printing tickets and reports |
| `.cuenta-menu` | `ml-auto h-5 min-w-5 rounded-full bg-atencion-fondo px-1.5 text-[11px] font-bold text-atencion-texto tabular-nums`; a `bg-atencion-punto` dot on the collapsed rail | Live count on a sidebar link (`ItemMenu.contador`, e.g. my pending Soporte tickets); hidden at 0, the link's `aria-label`/`title` carry the number |


## 7. Reuse first: `compartido/` and `core/`

Before designing a new piece, check whether one of these already does it.

| Need | Reuse |
|---|---|
| Icon | `app-icono` (`compartido/icono.component.ts`): `<app-icono nombre="buscar" [tamano]="16" />` |
| Modal | `app-modal` (`abierto`, `titulo`, `ancho` sm/md/lg/xl, `(cerrar)`, footer via `[pie]`); full screen on phones. Focus goes to the first field, Tab stays inside, Escape closes the top one, focus returns on close, the page behind does not scroll. A backdrop click closes only display-only modals (`[cerrarConFondo]="true"`: photo viewers, occupancy detail), never forms. Side panels with a form ask before closing from outside |
| Confirm a destructive action | `ConfirmacionService.pedir({...})` (`core/confirmacion.service.ts`), never `window.confirm` |
| Toast | `NotificacionesService.mostrar(tipo, mensaje)` / `.error(e, 'No se pudo …')` |
| Searchable select | `app-buscador` (`opciones`, `[(valor)]`, `permitirCrear`, `(crear)`) |
| Pagination | `app-paginador` (`total`, `[(pagina)]`, `[(porPagina)]`, `nombre`) + `paginar()` |
| Calendar (one or many dates) | `app-selector-fechas` (`[(valor)]` ISO strings, `multiple`, `permitirPasado`, `feriados`) |
| Section menu with big cards | `app-menu-secciones` |
| Catalogue CRUD | `app-crud-tabla` |
| KPI card | `app-kpi` (§9.7) inside `.tarjeta p-4` |
| Charts | `app-grafico` (ECharts, §9.6) for new and migrated charts. Legacy SVG/HTML: `app-grafico-barras`, `-lineas`, `-dona`, `-dispersion`, `-radar`, `app-barras-ranking`, `app-mapa-calor` |
| Side panel forms | `PanelesService` + `app-panel-lateral` |
| Show a date | `FechaPipe`: `{{ x \| fecha }}` → `08/10/2026`; styles `fechaHora`, `larga`, `corta`, `hora` |
| Date math | `core/fechas.ts` (`hoyIso`, `sumarDias`, `formatoFecha`, `MESES`, `DIAS_SEMANA`) |
| App name, panel subtitles | `core/marca.ts` (`NOMBRE_APP`, `SUBTITULO_PANEL`, `subtituloRol`) |
| Roles and permissions | `AuthService` (`puedeVerSoporte()`, `puedeVerDashboard()`, `puedeEditar()`, `esAdmin()`…), `ROLES_SOPORTE` in `core/modelos.ts` |
| Hover card on a name (person, lab, PC) | `appFicha` (`compartido/ficha.directive.ts`) + `app-ficha-flotante`: `<span appFicha="laboratorio" [fichaId]="id" [fichaNombre]="codigo">` (kinds `tecnico`, `auxiliar`, `laboratorio`, `pc`; rules + Vitest spec in `compartido/ficha.ts`, 60 s cache in `FichasService`) |
| Existing status chips | `app-estado-presencia-chip`, `app-objeto-estado-chip` (to be migrated to §9.2) |

## 8. Iconography

- **Lucide** icons through `app-icono` only (inline SVG, `stroke="currentColor"`, stroke 2,
  `aria-hidden`). Sizes: 16 inside buttons and chips, 18 in navigation, 22 in the brand tile,
  32–40 for empty states.
- Icons have **Spanish names** registered in `ICONOS`: `panel, calendario, registros,
  configuracion, usuarios, salir, menu, cerrar, agregar, editar, eliminar, ceder, reubicar,
  evento, defensa, mantenimiento, alerta, check, ok, anterior, siguiente, buscar, descargar,
  laboratorio, aula, materia, docente, hora, ubicacion, suspender, nuevaClase, restaurar, carrera,
  asignacion, info, capas, equipo, rango, repetir, clave, color, grilla, lista, grafico, trofeo,
  ver, candado, sol, luna, objeto, camara, entregar, arriba, abajo, copiar, historial, imprimir,
  tablero, actividad, novedad, cierre, software, plantilla, inicio, sugerencia, cerrarTurno,
  atencionLab, desempeno, dashboard, soporte, cuentas, notas`.
- A new icon is a one-line addition to `ICONOS` (import from `lucide`) and must be listed in the
  handoff. In HTML previews draw the matching Lucide SVG inline.
- Icon-only buttons always carry `aria-label` and `title` in Spanish.

## 9. Component specs (new, to build)

These five gaps were found in the UI audit. Each spec is the contract for the Angular component;
all are **presentational** (`input()` / `output()` only, no services) and live in `compartido/`.

### 9.1 Page header — `app-page-header` (`compartido/encabezado-pagina.component.ts`)

- Inputs: `titulo` (required), `subtitulo` (optional; also used for counts like "2936 registros").
  Actions are projected: `<div acciones>…</div>`.
- Markup: `header.mb-4.flex.flex-wrap.items-start.justify-between.gap-3` →
  `h1.text-2xl.font-bold` + `p.text-sm.text-slate-600`; actions `flex flex-wrap items-center gap-2`.
- Main action is `.btn-primario` and sits last (right). On phones the actions wrap under the title.
- One `h1` per page; it matches the route `title` in `app.routes.ts`.

### 9.2 Status chip map — `app-estado-chip` (`compartido/chip-estado.component.ts`)

One component, one map. Tinted background + status text tone from the semantic tokens (§2; all
pairs ≥ 4.5:1 in both modes; solid white-on-amber is 2.2:1 and is forbidden).

| Tono | Classes | Domain states |
|---|---|---|
| `exito` | `bg-ok-fondo text-ok-texto`, dot `bg-ok-punto` | disponible, resuelto, validado, entregado, activo |
| `aviso` | `bg-atencion-fondo text-atencion-texto`, dot `bg-atencion-punto` | pendiente, ocupado, en custodia, mantenimiento |
| `error` | `bg-critico-fondo text-critico-texto`, dot `bg-critico-punto` | vencido, rechazado, de baja |
| `progreso` | `bg-acento-suave text-acento-texto`, dot `bg-acento` | en proceso, en curso |
| `turno` | `bg-orange-100 text-orange-800` (category hue) | fuera de turno, extraturno |
| `info` | `bg-sky-100 text-sky-800` (category hue) | informative tags |
| `neutro` | `bg-superficie-3 text-texto-2`, dot `bg-texto-3` | ausente, inactivo, sin estado |

- Inputs: `estado` (string key), optional `mapa` override. Unknown keys fall back to `neutro`
  and show the raw key, never an empty chip.
- Ticket priority uses the same chip with `MAPA_PRIORIDAD` (`paginas/soporte/pendientes-soporte.ts`):
  `1` Alta → `error`, `2` Media → `aviso`, `3` Baja → `neutro` (scale shared with lab tickets).
- Office assets use `ESTILOS_ESTADO_ACTIVO` (`paginas/inventario/inventario.ts`): `operativo` Operativo → `exito`,
  `mantenimiento` En mantenimiento → `aviso`, `en_deposito` En depósito → `neutro`, `baja` De baja → `error`.
  Their QR label (asset ficha) prints alone through `.zona-impresion` + `body.imprimiendo`, like a ticket.
- Insumo stock uses `ESTILOS_STOCK` / `claveStock()` (`paginas/inventario/insumos.ts`): inactive → `neutro`
  Inactivo; stock below the mínimo → `error` Bajo mínimo; from the mínimo up to mínimo × 1.25
  (`UMBRAL_AVISO_STOCK`) → `aviso` Cerca del mínimo; empty without a mínimo → `aviso` Sin stock; else `exito`.
  The "Equipos / Insumos" switch of the inventory pages is a segmented pair of links
  (`app-inventario-secciones`, `aria-current="page"`), so each section keeps its own route.
- Actas de entrega use `ESTILOS_ESTADO_ACTA` (`paginas/actas/actas.ts`): `borrador` Borrador → `neutro`,
  `emitida` Emitida → `exito`, `anulada` Anulada → `error`. The detail offers its actions by estado
  (`accionesActa()`): borrador → Editar / Emitir / Eliminar; emitida → PDF, Adjuntar firma and, only for the
  Jefe role, Anular (motivo + confirmation); anulada → PDF only. The PDF is fetched with the token as a blob and
  previewed in an `<iframe>` inside `app-modal` with "Abrir en otra pestaña" / "Descargar" (phones that do not
  render PDFs in frames). Fieldsets inside modals carry `min-w-0` (their default `min-inline-size` overflows 390 px).
- Text is the Spanish label (`ETIQUETAS_PRESENCIA` etc.), never the raw enum (`fuera turno` ✗).
- Never rely on colour alone: the label carries the meaning; optional 12px icon before it.

### 9.3 Empty state — `app-estado-vacio` (`compartido/estado-vacio.component.ts`)

- Inputs: `titulo` (required, e.g. "No hay atenciones"), `descripcion` (optional, what to do),
  `icono` (default `info`), `accion` (optional label). Output: `accionar`.
- Markup: `.tarjeta` (or bare inside an existing card) `flex flex-col items-center gap-2 px-6 py-10
  text-center`; icon 32px in a `h-12 w-12 rounded-full bg-slate-100 text-slate-600` circle;
  title `font-semibold text-slate-800`; description `max-w-sm text-sm text-slate-600`;
  action `.btn-secundario` (or `.btn-primario` if it is the page's only action).
- Distinguish **"no data yet"** (offer the create action) from **"no results for these filters"**
  (offer "Limpiar filtros"). Inside tables render it in one `td[colspan]`.

### 9.4 Collapsible filters — `app-filtros` (`compartido/filtros.component.ts`)

- Inputs: `activos` (number of applied filters), `abiertoInicial` (default false on phones, true
  from `lg`). Outputs: `limpiar`. Filter fields are projected (`<ng-content>`), each wrapped as
  `div > label.etiqueta + .campo`.
- Phones: a full-width toggle button `.btn-secundario w-full justify-between min-h-11`
  "Filtros" + chip `marca` with the active count + chevron (`abajo`/`arriba`),
  `aria-expanded`, `aria-controls`. Desktop: always open.
- Layout open: `.tarjeta p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4`, footer row with
  "Limpiar filtros" (`.btn-fantasma`). Filters apply on change (no separate "Filtrar" button)
  unless the query is expensive; then one `.btn-primario` "Aplicar".
- Container keeps filter values in signals and derives the list with `computed()`.

### 9.5 Date field — `app-campo-fecha` (`compartido/campo-fecha.component.ts`)

Native `<input type="date">` follows the browser locale (shows `10/08/2026` as mm/dd on English
browsers and `---------- ----` for months). The app shows dates as **dd/mm/aaaa** everywhere.

- Inputs: `valor` (ISO `YYYY-MM-DD` or null), `etiqueta`, `min`, `max`, `permitirPasado`
  (default true), `deshabilitado`. Output: `cambiar` (ISO string or null).
- Trigger looks exactly like `.campo` (button, `text-left`, `min-h-11`), shows
  `formatoFecha(valor)` or the placeholder "dd/mm/aaaa" in `text-slate-600`, calendar icon right.
- Opens a popover (`.tarjeta shadow-lg p-3`, full-width sheet on phones) containing
  `app-selector-fechas` with `[multiple]="false"`; Esc and outside click close; focus returns to
  the trigger. "Hoy" and "Borrar" as `.btn-fantasma btn-sm`.
- Month filters use a month variant (`mes`: 12 month buttons from `MESES` + year arrows), not
  `<input type="month">`.
- `sinDomingos` (bare attribute) and `[feriados]` (`CatalogosService.mapaFeriados()`, loaded once
  by the layout) block those days in the calendar. Only fields where work cannot happen on those
  days use them: Soporte "Nueva atención" and the asignación start/end dates. Saturdays stay
  allowed. Filters and reports never block days.

### 9.6 Chart — `app-grafico` (`compartido/graficos/grafico.component.ts`)

Apache ECharts 6 through `ngx-echarts` 22, tree-shaken in `compartido/graficos/echarts-setup.ts`
(bar, line, pie, heatmap; grid, tooltip, legend, visualMap, aria; Canvas renderer for PNG export).
The setup module is loaded with a dynamic `import()` the first time a chart draws, so ECharts
stays in a lazy chunk and never in the main bundle. Register a new chart type or component there
before using it.

- Inputs: `titulo` (required, visible `h3`, PNG file name, table caption), `opciones` (required,
  ECharts option built by the page with `computed()`), `subtitulo`, `alto` (px, default 260),
  `cargando` (skeleton of the same height), `datosTabla` (`{ columnas, filas }`), `descripcion`
  (spoken text; empty = ECharts describes the series in Spanish), `sinDatos` (force the empty
  state; by default it shows when every value is zero), `textoVacio`, `descripcionVacio`,
  `tarjeta` (default true: draws `.tarjeta p-4`; false inside an existing card).
- Theme (`tema-graficos.ts`): built from the live CSS variables, rebuilt when `TemaService.modo()`
  changes: the body font (`font-texto`, Arial), `slate-600` axis labels, `slate-200` split lines, no ticks,
  `superficie` tooltip with a hairline border, series `--serie-1…6`. `colorEstado('resuelto')`
  gives the chip-dot colour of a state (`VARIABLE_TONO` in `estado-chip.component.ts`).
- Accessibility: `figure` labelled by the title; ECharts `aria` on (locale `ES`); the
  `datosTabla` table is always available to screen readers and shown with "Ver como tabla".
  Never rely on colour alone: label stacked/grouped series in the legend and the tooltip.
- Actions (hidden when printing): "Ver como tabla" / "Ver gráfico" and a download button
  (PNG at 2× on the card background). Resizes with its container (ResizeObserver).
- States: loading skeleton (`animate-pulse bg-slate-100`), empty `app-estado-vacio` with the
  `grafico` icon ("Sin datos para este periodo").

```html
<app-grafico titulo="Tickets por día" [opciones]="opcionesDias()" [datosTabla]="tablaDias()"
             [cargando]="cargando()" [alto]="240" />
```

### 9.7 KPI card — `app-kpi` (`compartido/kpi.component.ts`)

- Content of a KPI card; the page owns the container: `div.tarjeta.p-4`, or
  `button.tarjeta.p-4.text-left.hover:border-marca-300` when the card opens a detail (`enlace`
  shows a chevron).
- Hierarchy: label `text-[13px] font-medium text-slate-600` → value `text-3xl font-bold
  tabular-nums` (unit `text-lg`; `textual` for words: `text-xl`, truncated with `title`) → optional
  delta chip (`arriba`/`abajo` icon, "+12% vs periodo anterior"; neutral `marca` tint unless
  `subirEsBueno` says whether a rise is good) → note `text-xs text-slate-600`. `alerta` turns the
  value `text-amber-700`. Projected content (e.g. a progress meter) goes between delta and note.
- Rows: `grid grid-cols-2 gap-3` on phones, `md:grid-cols-3`/`lg:grid-cols-4`/`xl:grid-cols-6`.
- Loading: dashboards show skeleton blocks of the final layout (`h-28 animate-pulse rounded-lg
  bg-slate-100` per KPI, taller blocks per chart, `role="status"` + sr-only "Cargando…") instead of
  a blank card; on refresh the old content stays, dimmed with `opacity-60` and `aria-busy`.

### 9.8 Compact filter bar — `app-barra-filtros` (`compartido/barra-filtros.component.ts`)

List screens use this one-line bar instead of the labelled `app-filtros` panel (§9.4, kept for
forms-like filter sets). Model and helpers in `compartido/barra-filtros.ts` (Vitest spec).

- `[(busqueda)]` search text (icon inside, `placeholder`, `etiquetaBusqueda` for the sr-only
  label, `[conBusqueda]="false"` hides it). Pages debounce it with `senalDiferida`.
- `[filtros]`: `FiltroBarra[]` `{clave, etiqueta, opciones: {valor, texto}[], valor, todos?,
  textoTodos?}` → button "Tipo: **Todos** ▾" (`.boton-filtro`, tinted when active) opening a CDK
  menu of `menuitemradio` options ("Todos" first). `(elegir)` emits `{clave, valor}`.
- `[interruptores]`: `InterruptorBarra[]` `{clave, etiqueta, activo, chip?, icono?}` → pressed
  button (`aria-pressed`); `(alternar)` emits the key.
- Page-owned controls (a date field, a select with many options) are projected; their chips come
  in `[chipsExtra]` and their removal emits `(quitar)`.
- Active filters render as removable chips (`.chip-quitar`, "Quitar filtro …") plus "Limpiar"
  (`(limpiar)`). Removing a search chip clears it; a filter chip emits `elegir` with its "all"
  value; a toggle chip emits `alternar`. Focus returns to the search field.
- Date ranges: project `app-filtro-fechas` (`compartido/filtro-fechas.component.ts`, `[desde]`,
  `[hasta]`, `etiqueta`, `(cambiar)` with `{desde, hasta}`) — one button "Fecha: Todas ▾" /
  "Fecha: 01/10 – 13/10" opening a dialog with presets (Hoy, Últimos 7 días, Este mes), Desde/Hasta
  fields, "Limpiar" and "Aplicar"; Escape or a click outside discards the draft and focus returns
  to the button. Its chip comes from `chipsRango()` (`compartido/rango-fechas.ts`, Vitest spec) in
  `[chipsExtra]` with key `fecha`. Never put loose Desde/Hasta fields in the bar.
- Phones: the search takes the full row; buttons wrap; every control is 44 px on touch (`.toque`).

### 9.9 Row actions — `app-acciones-fila` (`compartido/acciones-fila.component.ts`)

- `[acciones]`: `AccionFila[]` `{clave, texto, icono?, peligro?, deshabilitada?, titulo?,
  oculta?}`; `[nombre]` completes the accessible names ("Renovar: SSL", "Más acciones para SSL");
  `(elegir)` emits the key. Keep the arrays as constants per row state (no new arrays per change
  detection) and drop write actions with `oculta` or by passing another array when the user only
  has `ver`.
- The first visible action stays on the row (`.accion-principal`: quiet accent text that gets a
  border and surface on row hover/focus); the rest go to the "⋯" menu (`.accion-mas`, CDK menu,
  `.menu-flotante` + `.item-menu`, `.item-menu-peligro` for destructive items).
- "⋯" fades in on row hover/focus-within where there is a mouse and ≥ 640 px; always visible
  under `(hover: none)` or < 640 px. Keyboard: Enter/Space/↓ open, arrows/Home/End move, Escape
  closes and returns focus to "⋯", Tab closes and moves on. The row must be a `tr`, `li` or `.fila`.
- Put the cell in `td.celda-acciones` (vertically centred).

### 9.10 List surface and group headings (`styles.css`)

- `.superficie-lista`: ONE surface per list (`bg-superficie`, `rounded-tarjeta`, `shadow-sombra-1`,
  no border). Inside it, tables use `.tabla.tabla-lista` (no header band, hairline rows, no border
  under the last row) and keep `.tabla-apilada` + `data-etiqueta` for phones.
- Groups: `section.grupo-lista` (32 px apart) with `h2.titulo-grupo` = small uppercase label +
  `span.cuenta` count + hairline. No bordered card per group. When groups share columns, render
  one visual header table (`aria-hidden`, `hidden md:table`) and give each group table an
  `sr-only` header with `th[scope]`.

## 10. States

Every screen and component designs all of these:

- **Loading:** first load `Cargando…` in `text-slate-600` (page-level spinner
  `h-5 w-5 animate-spin rounded-full border-2 border-marca-500 border-t-transparent`). Keep old
  data visible while refreshing; never blank the page on a silent refresh.
- **Error:** banner `.tarjeta border-red-300 bg-red-50 p-4 text-sm text-red-800` with
  "No se pudo cargar …: {mensaje}" and `.btn-secundario btn-sm` "Reintentar". Action errors go to
  `NotificacionesService.error(e, 'No se pudo …')`.
- **Empty:** `app-estado-vacio` (§9.3).
- **Saving:** disable the triggering button, label changes to "Guardando…"; success toast or inline
  "Publicado ✓".
- **Disabled:** `disabled:opacity-50 disabled:cursor-not-allowed` (already in the button classes);
  explain why with `title` when not obvious.
- **Permission:** hide actions the role cannot use (`auth.puede…()`); the backend enforces it too.

## 11. Accessibility rules

- **Contrast AA:** secondary text is `text-slate-600` (6.9:1 on `bg-fondo`), never `text-slate-500`
  (4.3:1, fails) or `text-slate-400`. White text only on marca-600, red-600, emerald-700+.
  Chips use the tinted map (§9.2).
- **Touch targets 44px:** every interactive element on touch devices is at least 44×44px:
  add `pointer-coarse:min-h-11` (and `pointer-coarse:min-w-11` on icon buttons) to buttons,
  `.btn-sm`, chips that act as buttons, nav links and paginator buttons. Primary mobile actions
  use `min-h-11` unconditionally. Keep 8px between adjacent targets.
- **Focus:** global `:focus-visible` outline 2px marca-500 + 2px offset; never remove it.
- **Semantics:** one `h1` per page; `label.etiqueta[for]` for every field; tables with `th[scope]`;
  toggles with `aria-expanded`; tabs with `role="tablist"`/`aria-selected`; sidebar group headers are disclosure buttons (`aria-expanded`, `aria-controls`).
- **Live updates:** auto-refreshing areas ("actualiza cada 20 s") do not move focus; toasts use
  `role="status"`.
- Respect `prefers-reduced-motion` (global rule in `styles.css`).

## 12. Voice and copy

- **Spanish (Bolivia)** UI copy; code, identifiers and comments in English except existing Spanish
  domain names (`tarjeta`, `campo`, `atenciones`…). Locale `es-BO`.
- Concise and concrete: "Registrar atención", "Nueva atención", "Limpiar filtros", "Reintentar".
  Buttons are infinitive verbs; titles are nouns ("Atenciones de soporte").
- Address the user as **tú** in sentences ("Tu equipo ahora"). Do not mix in "usted".
- Errors say what failed and what to do: "No se pudo guardar la atención. Revisa la conexión y
  reintenta." Never show raw exceptions or English.
- Dates `dd/mm/aaaa` via `FechaPipe`; hours `HH:mm` 24h; counts with the noun ("2936 registros").
- Domain vocabulary: atención, ticket, técnico, auxiliar, laboratorio, ambiente, turno, cierre de
  turno, novedad, objeto perdido, jerarquía, área, sugerencia.

## 13. Responsive behavior

- **Phone (< 640px):** sidebar off-canvas, mobile header visible, single column, filters
  collapsed, tables either scroll horizontally inside `.tarjeta overflow-x-auto` or switch to a
  card list (`md:hidden` cards / `hidden md:table`), modals full screen, actions wrap.
- **Tablet (640–1023px):** `sm:grid-cols-2` grids, sidebar still off-canvas.
- **Desktop (≥ 1024px, `lg`):** static sidebar (collapsible to 64px), `lg:p-6`,
  `lg:grid-cols-4` stat rows and filters.
- Test at 390px, 768px and 1440px; the M6 audit screenshots (`ui-audit/maqueta-e2/m6-*`) use
  those widths.

### 13.1 Responsive patterns (`styles.css` + `compartido/`)

Pages use these instead of per-page breakpoints hacks:

| Need | Pattern |
|---|---|
| 44px touch targets | Automatic on touch screens (`@media (pointer: coarse)`) for `.btn-*`, `.btn-sm`, `.campo`. Anything else that is tapped (chip-radios, tree rows, segmented buttons, list options) adds `.toque`. Icon-only buttons use `.btn-icono` (32px with a mouse, 44×44 on touch) with `aria-label` + `title`. |
| Wide table on a phone | `.tabla-apilada` on the `table`: under `md` every row becomes a card and every cell a "label value" line. Cells carry `data-etiqueta="Correo"`; a cell without it spans the row (name as title, actions). Rows of fields add `.tabla-apilada-vertical` (label above the control). |
| A table that must stay a table (day grid, software matrix) | `.tabla-fija` (first column pinned, opaque background) inside `.overflow-x-auto`, with `<app-pista-desplazar />` above it ("Desliza para ver más →", hidden from `md`). |
| Primary action of a long form | Footer `.barra-acciones`: sticky at the bottom of the screen on phones (full-bleed, `bg-superficie`, top border, the primary button stretches), a normal right-aligned row from `md`. |
| Filters | List screens: `app-barra-filtros` (§9.8), one line that wraps. Form-like filter sets: `app-filtros` (§9.4), collapsed "Filtros" disclosure on phones. |
| Modals | `app-modal` is already a full-height sheet on phones with a sticky footer. |
| Page-header actions | They take the full width under the title on phones (`app-page-header`); a group of filter fields in `[acciones]` may use `contents` on phones so fields share rows (two per row). |

## 14. Do's and don'ts

- ✅ Reuse `styles.css` classes and `compartido/` components before writing markup.
- ✅ Container/presentational split: pages (`paginas/<area>/x.component.ts`) inject services and
  own signals; `x-vista` / child components only take `input()` and emit `output()`.
- ✅ Signals (`signal`, `computed`, `effect` sparingly), `@if`/`@for`, standalone components.
- ✅ Light and dark mode come free when you use the theme classes; check both.
- ❌ No new colours, hex values, fonts or shadows in templates: use the semantic tokens (§2). No `dark:` colour overrides
  except hover states that the theme already uses.
- ❌ No `text-slate-500`/`400` for text, no white text on amber/sky/slate-400 fills.
- ❌ No native `type="date"`/`type="month"` for new date fields; use `app-campo-fecha`.
- ❌ No raw enums or ISO dates in the UI (`fuera turno`, `2026-10-08`).
- ❌ No new UI libraries (Material, PrimeNG, icon fonts). Lucide through `app-icono` only.

## 15. Reference screenshots

Declared under `assets/screens/` of the OpenDesign package (copies of the UI audit in
`Proyectos/stupds/ui-audit/`, 1366px desktop and 375px phone):

- `soporte-inicio-desktop.png`: Inicio de Soporte, current state (page header, stat row,
  team cards, quick links).
- `soporte-inicio-mobile.png`: same page on a phone.
- `soporte-atenciones-desktop.png`: **before** fixes: filter row with native month input,
  ISO dates, raw "fuera turno" chips; use it as the anti-example for §9.2, §9.4, §9.5.
- `soporte-atenciones-oscuro-desktop.png`: dark mode.
- `auxiliares-grilla-desktop.png`: day grid (old AUXILIARES panel).
- `menu-toggle-mobile.png`: phone sidebar with the old SOPORTE/AUXILIARES toggle (removed;
  current sidebar in `ui-audit/sidebar/after-*.png`).
- `fecha-nativa-problema.png`: native date input showing mm/dd order.

---

# Guía de trabajo con OpenDesign

Guía corta para el equipo (diseño + backend) para diseñar en OpenDesign (OD) y llevar el
resultado a este repo.

## Qué hay instalado

- **OD** corre en Docker desde `~/.open-design` y se abre en <http://192.0.2.20:7456> (Tailscale)
  o <http://127.0.0.1:7456> en la máquina. El agente que diseña es Claude Code.
- **Sistema de diseño `UPDS Operaciones`** (`user:upds-operaciones`): este mismo documento, más
  `tokens.css`, `components.html` (las clases de `styles.css` en HTML) y capturas de la auditoría.
- **Skill `angular-upds`**: hace que el agente diseñe dentro del sistema y entregue dos cosas:
  `index.html` (vista previa en OD) y `handoff/` con los componentes Angular listos para copiar,
  más un `handoff/README.md` con los pasos.
- **Código real en solo lectura**: `frontend-angular/src` está montado en el contenedor en
  `/workspace/upds-angular/src`. El agente lo lee para reutilizar `compartido/` y `core/`;
  no puede escribir ahí.

## 1. Elegir el sistema y la skill

1. En OD, **Nuevo proyecto**.
2. En **Design system** elige **UPDS Operaciones** (categoría *Productivity & SaaS*).
3. En la skill elige **angular-upds** (Integraciones → Skills la lista como `web-artifacts`).
4. Ponle al proyecto un nombre que diga la pantalla, por ejemplo "Soporte · inicio".

Si no aparecen, recarga la página: OD vuelve a leer las carpetas en cada petición.

## 2. Prompts de ejemplo

- **Rediseñar una pantalla:**
  "Rediseña `/soporte/inicio` (`paginas/soporte/inicio-soporte.component.ts`). Usa
  `app-page-header`, los chips de estado accesibles (§9.2) y un estado vacío para 'El equipo
  ahora' cuando no hay técnicos. Muéstralo para Jefe y para Técnico, en claro y oscuro y a 375px.
  Entrega el handoff Angular."
- **Crear un componente nuevo:**
  "Diseña `app-estado-vacio` (§9.3) en `compartido/` con las variantes 'sin datos' y 'sin
  resultados para estos filtros', y muestra cómo se usa en `atenciones-soporte`."
- **Filtros plegables:**
  "Diseña `app-filtros` (§9.4) y aplícalo a Atenciones de soporte: en el celular empiezan
  cerrados con el número de filtros activos; en escritorio, abiertos en 4 columnas."
- **Campo de fecha en español:**
  "Diseña `app-campo-fecha` (§9.5) que muestre dd/mm/aaaa y abra `app-selector-fechas` en modo
  una sola fecha. Reemplaza el filtro de mes de Atenciones."

Consejos:
- Nombra la ruta o el archivo real: el agente lo lee antes de diseñar.
- Pide un componente o una pantalla por proyecto; para cambios grandes, varios proyectos.
- Para iterar, comenta sobre la vista previa o escribe en el mismo chat ("los chips más chicos",
  "agrega el estado de error").

## 3. Llevar el resultado al repo

**Opción A: Claude Code con el MCP `open-design` (recomendada).** El MCP ya está registrado en
Claude Code (`claude mcp list` → `open-design`). En este repo:

> "Trae el proyecto de OpenDesign 'Soporte · inicio' con `get_artifact`, copia los archivos de
> `handoff/src/app/` a `src/app/`, sigue `handoff/README.md` y corre `npm run build`."

Claude usa `list_projects` / `get_artifact` / `get_file` para leer `index.html`, `handoff/…` y el
README, aplica los cambios y verifica el build. Revisa el diff antes de commitear.

**Opción B: copiar a mano.** En OD abre el panel de archivos del proyecto, o la sección
"Handoff Angular" al final de la vista previa, y copia cada archivo a la ruta indicada en
`handoff/README.md`. Después: `npm run build`, revisar en claro/oscuro, 375px y 1366px.

En ambos casos:
- Los `TODO(backend)` del README son campos o endpoints que faltan: los resuelve backend.
- Un ícono nuevo se agrega en `ICONOS` de `compartido/icono.component.ts` (una línea).
- Si el diseño cambia una regla de este documento, actualiza **este archivo y** el de OD
  (`~/.open-design/data/design-systems/upds-operaciones/DESIGN.md`) en el mismo cambio.

## 4. Actualizar OpenDesign

```bash
cd ~/.open-design
docker compose build --pull     # baja la última imagen de OD y reinstala Claude Code
docker compose up -d            # recrea el contenedor; data/ (proyectos, sistema, skill) se conserva
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:7456/api/health   # 200
```

Después de actualizar, comprueba que **UPDS Operaciones** y **angular-upds** siguen apareciendo.
`docker-compose.yml` tiene una copia de seguridad en `docker-compose.yml.bak-angular`; no
cambies los puertos (solo `127.0.0.1` y la IP de Tailscale), porque la API no tiene
autenticación.
