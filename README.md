# ClayOS

**An operating system made of clay: it molds itself to you.**

Every operating system gives everyone the same apps. ClayOS grows its own for you, and keeps evolving them, and itself. Apps are born from what you ask for and evolve like living beings: the version that works best for you survives.

Built for Kiroween 2026 (Frankenstein category) with [Kiro](https://kiro.dev): an OS stitched to Darwinian evolution, with an LLM as the mutation operator.

> Work in progress. Live demo, video and full write-up coming before December 4, 2026.

## Run locally
```bash
cp .env.example .env   # add your Anthropic API key
npm install
npm run dev
```

## How Kiro built it
Specs, steering docs, hooks, custom agents and MCP settings live in [`/.kiro`](./.kiro). The [`clayos-genome`](./powers/clayos-genome) Kiro Power lets anyone write apps for ClayOS.

## License
MIT
