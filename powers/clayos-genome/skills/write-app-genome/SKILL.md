---
name: write-app-genome
description: Create or mutate a ClayOS app genome (format 1) that validates and renders with the kit.
---

# Write a ClayOS app genome

An app in ClayOS is not code. It is a genome: a JSON recipe that the OS renders with its kit.

## Step 1: Start from the purpose
Write one sentence for `purpose`: the task the app exists for. Fitness is how fast the user finishes it, so the purpose decides everything.

## Step 2: Pick blocks from the kit
Allowed `type` values: `list`, `cards`, `table`, `chart`, `calendar`, `timer`, `form`, `text` (and `custom` for a sandboxed AI-written piece). Use 1 to 12 blocks. Bind blocks to store collections with `reads` and `writes`. System sources (like `news`) can only be read.

## Step 3: Give it an end
If the task can be finished, add `end` with a `when` condition and a short `message` ("You're up to date."). Finite apps are the point.

## Step 4: Validate
Run `npm run validate`. Fix every error; unknown fields are rejected.

## Mutating an existing genome
- Exactly one operator: addBlock, removeBlock, moveBlock, changeProp, swapType, mergeBlocks, splitBlock.
- Never touch a path listed in `locked`.
- New genome: `gen + 1`, `parents: [previous id]`, id `<species>-v<gen>`.
- Write a one-sentence `hypothesis` a user would understand.

See `references/example-dev-news.json` for a complete genome.
