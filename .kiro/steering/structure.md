---
inclusion: always
---

# ClayOS — project structure

```
.kiro/                 specs, steering, hooks, agents, MCP settings (always committed)
powers/
  clayos-genome/       Kiro Power so anyone can write ClayOS app and visual genomes
docs/                  the open genome standard, design PNGs, architecture
genomes/
  visual/              visual genomes; arcilla-viva.json is the default species
src/
  core/                pure TypeScript. No DOM, no React, no fetch.
    genome/            app genome schema, validation, fallback templates
    evolution/         mutation application, fitness, selection, extinction, fossils, lineage
    visual/            visual genome schema, contrast checks, genome → CSS variables
    environments/      context rules (morning, night) and their explanations
    memory/            "What I know about you": learned facts, editable, deletable
    store/             shared data store all apps read and write
    time/              clock abstraction + demo time slider
  ai/                  browser-side clients that call /api/* only
  kit/                 the design pieces (list, cards, table, chart, calendar, timer, form, text) and the sandbox host for AI-written pieces
  shell/               desktop, windows, request bar, dock, notifications, Evolution lab, Visual DNA
  i18n/                en.json, es.json
  demo/                demo profile: a week of usage events, seeded genomes, cached AI responses
  pages/
    index.astro        landing page (project website)
    os/index.astro     the OS itself
    os/kit.astro       kit gallery (every piece, every state, every generation)
    api/               birth.ts, mutate.ts, visual.ts, news.ts, health.ts
      _ai/             the AiProvider interface and the Anthropic adapter
public/                icons, manifest
```

## Boundaries
- `core/` never imports from `shell/`, `kit/`, `ai/` or `pages/`. It is the part that will move to the future native ClayOS, so keep it framework-free.
- `kit/` pieces only render a genome block and emit events (`taskStarted`, `step`, `taskFinished`, `abandoned`). They never call the AI or read the store directly.
- `shell/` wires everything: it reads the store, renders genomes with the kit, records fitness events, and calls `ai/`.
- Tests live next to the code: `*.test.ts`, property tests as `*.prop.test.ts`.

## Naming
- Files `kebab-case`, React components `PascalCase`, types `PascalCase`, functions `camelCase`.
- Genome ids: `<species>-v<n>`, where `n` is the Version_Number (one more than the highest version of that species in the profile), not `gen` (for example `spending-v2`; a revert or a lost trial makes `n` and `gen` differ). Visual genome ids: `visual-<name>`.
