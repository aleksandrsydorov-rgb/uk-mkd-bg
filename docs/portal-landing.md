# Portal landing (design login page)

## Base distribution

`/` is always **simple login + legal footer** (operator / terms / privacy / cookies / house rules, languages RU·EN·BG).

Design is **not** toggled in admin.

## Paid Amadeus design image

Ship a separate image/container with:

```env
NEXT_PUBLIC_PORTAL_LANDING=1
NEXT_PUBLIC_PORTAL_LANDING_THEME=amadeus11
```

That build shows the Amadeus marketing page with embedded `#resident-login`. Same auth, same footer behavior on the login block.

Theme code lives in the repo under `src/portalThemes/amadeus11/` so one codebase can produce:

1. **Bare image** — env unset → simple login  
2. **Amadeus design image** — env `=1` at build → landing

## Edit the Amadeus design later

| Change | Where |
|--------|--------|
| Copy / texts | `src/i18n/messages.ts` keys under `home.*` |
| Layout / sections | `src/portalThemes/amadeus11/AmadeusLanding.tsx` |
| Hero / awards images | `public/complex/...`, `public/brand/...` |
| Styles | `.home-*` in `src/app/globals.css` |

Rebuild/redeploy the **design** image only. Bare installs unchanged.

## Theme registry

`src/portalThemes/registry.ts` maps theme id → component. Default theme id: `amadeus11` (or `NEXT_PUBLIC_PORTAL_LANDING_THEME`).
