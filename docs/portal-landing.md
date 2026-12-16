# Portal landing (per-complex design)

## Model (scales to many complexes)

| Piece | Role |
|-------|------|
| **One universal system image** | Modules, API, bare login, Email worker companion |
| **Per-complex env** | Turns a paid landing on/off and selects theme |
| **Control panel later** | Rolls **one** digest to all VPS; design flags stay in each complex env |

Do **not** build a full app image per complex for design. That does not scale (16 rebuilds per system change).

## Bare complex (no design)

Leave unset (or `0`):

```env
# AMADEUS_PUBLIC_PORTAL_LANDING=
# AMADEUS_PUBLIC_PORTAL_LANDING_THEME=
```

`/` → simple login + legal footer in the **universal** palette (`--accent`, `--surface-secondary`, …).

## Complex with design (e.g. Amadeus 11)

Same system image; only env differs:

```env
AMADEUS_PUBLIC_PORTAL_LANDING=1
AMADEUS_PUBLIC_PORTAL_LANDING_THEME=amadeus11
```

`/` → theme from `src/portalThemes/registry.ts` (embedded login). Auth and modules unchanged.

**Footer:** same `PublicFooter` links and languages on every complex. Skins may change footer **color/look** only (e.g. `.portal-theme-amadeus11 .home-foot`), not the legal/operator functionality.

## Add another complex skin later

1. Add `src/portalThemes/<id>/…` and register in `registry.ts`.
2. Rebuild/publish **one** universal image (once for the new skin).
3. On that complex only: set `AMADEUS_PUBLIC_PORTAL_LANDING_THEME=<id>` (+ `=1`).
4. Other complexes untouched; system updates still one digest for everyone.

## Edit Amadeus visuals

| Change | Where |
|--------|--------|
| Copy | `src/i18n/messages.ts` (`home.*`) |
| Layout | `src/portalThemes/amadeus11/AmadeusLanding.tsx` |
| Images | `public/complex/…`, `public/brand/…` |
| Styles | `.home-*` in `src/app/globals.css` |
| Footer skin | `.portal-theme-<id> .home-foot…` (visual only) |

Design-only edits still require a system image rebuild (themes ship in-tree). Operational enable/disable never does.

## Not an admin toggle

Landing is ops/image-env configuration, not a module switch in the UI.
