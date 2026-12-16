# Portal landing (host-mounted design pack)

## Model

| Piece | Role |
|-------|------|
| **Universal system image** | Neutral login + modules + API + legal footer (system palette) |
| **Design pack on VPS host** | Logos, photos, CSS, landing JS for one complex |
| **Compose bind-mount** | `/var/lib/dom-control/design/<complex-id>` → `/portal-design:ro` |

The universal image does **not** contain Amadeus (or any complex) marketing UI. Installing or removing a design never requires rebuilding or replacing the system digest.

## Bare complex (no design)

Do not mount a pack (or leave `/portal-design` empty). `/` → system login + legal footer.

## Complex with design

1. Build or take a pack (release ships `design-packs/amadeus11/`).
2. Install onto the host (see release `docs/design-pack.md`).
3. Recreate the app container so the mount is visible.
4. `/` loads pack `landing.js` + CSS; login/footer/languages stay host React (same functionality).

## Pack layout

```
MANIFEST.json   # schema 1, id, landing, entry, css[]
landing.js      # browser IIFE → window.DomControlDesign.mount
theme.css
public/…        # images served at /_dc_design/public/…
```

## Force off (keep files)

`DOM_CONTROL_DESIGN_DISABLE=1` or `AMADEUS_PUBLIC_PORTAL_LANDING=0` in the complex env, then recreate.

## Not an admin toggle

Design is ops/filesystem configuration, not a module switch in the UI.
