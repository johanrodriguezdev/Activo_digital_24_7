---
name: awesome-design-md
description: Library of 84 ready-made DESIGN.md design systems (colors, typography, spacing, radii, components, do/don't rules) extracted from real products such as Linear, Notion, Vercel, Stripe, Supabase, Sentry, Cal.com, Airtable, Raycast and Apple. Use when the user wants the UI to look less generic, wants it to "look like" a known product, asks for a visual direction or a design-token reference, or when picking a coherent palette/type system for a page, dashboard or app restyle.
---

# Awesome DESIGN.md

Source: https://github.com/VoltAgent/awesome-design-md (MIT). Each brand folder under `brands/` holds:

- `DESIGN.md`: the full design system. YAML front matter with tokens (`colors`, `typography`, `rounded`, `spacing`, `components`), then prose on layout, elevation, imagery and do/don't rules.
- `README.md`: a short summary of the brand.

## How to use

1. Pick one reference (two at most) that fits the product. For a project-management / productivity SaaS like Noddoo the strongest fits are
   `linear.app`, `notion`, `cal`, `airtable`, `vercel`, `superhuman`, `raycast`, `sentry`, `posthog`, `supabase`, `intercom` and `mintlify`.
   If the user names a brand, use that one. Otherwise propose 2–3 options with a one-line reason each.
2. Read `brands/<brand>/DESIGN.md` in full before writing any styles.
3. Map its tokens onto the project's existing theme layer (CSS variables / Tailwind theme / `globals.css`). Do not hard-code hex values in components. Keep light and dark variants coherent.
4. Follow its component rules (buttons, inputs, cards, nav, tables) and its "don't" list. Adapt the system: borrow the design language, never the brand's logo, name, proprietary fonts or trademarked assets. Swap proprietary fonts for the open fallbacks the file suggests (e.g. Inter, Geist).
5. Combine this with `design-taste-frontend` (taste review / anti-generic loop) and `ui-ux-pro-max` (UX rules, accessibility, stack guidance) when they apply.

## Catalog (folder names)

- **AI & LLM**: claude, cohere, elevenlabs, jobright, minimax, mistral.ai, ollama, opencode.ai, replicate, runwayml, together.ai, voltagent, x.ai
- **Developer tools**: cursor, expo, lovable, raycast, superhuman, vercel, warp
- **Backend / DevOps**: clickhouse, composio, hashicorp, mongodb, oracle, posthog, sanity, sentry, supabase
- **Productivity & SaaS**: cal, intercom, linear.app, mintlify, notion, resend, sap, zapier
- **Design & creative**: airtable, clay, figma, framer, miro, webflow
- **Fintech & crypto**: binance, coinbase, kraken, mastercard, mercury, nerdwallet, revolut, stripe, wise
- **E-commerce & retail**: airbnb, meta, mydealz, nike, shopify, starbucks
- **Media & consumer tech**: 1win, aljazeera, apple, dji, hp, ibm, nvidia, oura, pinterest, playstation, spacex, spotify, theverge, uber, vodafone, wired
- **Automotive**: bmw, bmw-m, bugatti, ferrari, lamborghini, renault, tesla
- **Retro web**: dell-1996, nintendo-2001

Short descriptions of every brand are in `SOURCE-README.md` under "Collection".
