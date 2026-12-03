---
name: write-app-genome
description: Create or mutate a ClayOS app genome (format 1) that validates and renders with the kit.
---

# Write a ClayOS app genome

An app in ClayOS is not code. It is a genome: a JSON recipe that the OS renders with its kit.

## Step 1: Start from the purpose
Write one sentence for `purpose`: the task the app exists for. Fitness is how fast the user finishes it, so the purpose decides everything.

## Step 2: Pick blocks from the kit
Allowed `type` values: `list`, `cards`, `table`, `chart`, `calendar`, `timer`, `form`, `text`, `clock` (and `custom` for a sandboxed AI-written piece). That is nine kit pieces. Use 1 to 12 blocks. Bind blocks to store collections with `reads` and `writes`. System sources (like `news`) can only be read.

### The `clock` piece
Use it when the person asks for a clock or the time somewhere. It needs no collection, so leave out `reads` and `writes`. All props are optional:
- `zones`: 1 to 4 IANA time zone names, spelled canonically (`"America/Montevideo"`, `"America/New_York"`, `"UTC"`). Leave it out to show the device's own zone.
- `labels`: one short label per zone (1 to 40 characters). If both `zones` and `labels` are present they must have the same length. Without labels the last part of the zone name is used.
- `hour12`: boolean, default `false` (24-hour time).
- `showSeconds`: boolean, default `false` (updates each minute; with `true`, each second).
- `title`: optional heading, as in every kit block.

```json
{ "id": "clock", "type": "clock", "props": { "title": "World clock", "zones": ["America/Montevideo", "America/New_York"], "labels": ["Montevideo", "New York"], "hour12": false, "showSeconds": false } }
```

## Step 3: Give it an end
If the task can be finished, add `end` with a `when` condition and a short `message` ("You're up to date."). Finite apps are the point.

## Step 4: Validate
Run `npm run validate`. Fix every error; unknown fields are rejected.

## Mutating an existing genome
- Exactly one operator: addBlock, removeBlock, moveBlock, changeProp, swapType, mergeBlocks, splitBlock.
- Never touch a path listed in `locked`.
- New genome: `gen + 1`, `parents: [previous id]`, id `<species>-v<gen>`.
- Write a one-sentence `hypothesis` a user would understand.

See `references/example-dev-news.json` for a complete genome and `references/example-clock.json` for a clock app.
