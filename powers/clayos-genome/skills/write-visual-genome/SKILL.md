---
name: write-visual-genome
description: Create or mutate a ClayOS visual genome (the design tokens that theme the whole OS) without breaking contrast or locked genes.
---

# Write a ClayOS visual genome

The whole look of ClayOS is a genome. Changing it re-themes every window, app and control.

## Step 1: Start from the parent
Copy the current visual genome. Set `gen` to the parent's `gen + 1` and `parents` to its id.

## Step 2: Change only free genes
Never change anything listed in `locked` (by default `type` and `shape.radius`).

## Step 3: Keep text readable
These pairs must stay at or above 4.5:1 contrast: `ink`/`ground`, `ink`/`surface`, `muted`/`surface`, `onAccent`/`accent`.

## Step 4: Explain it
Write `reason` in one sentence, from the user's point of view ("You asked for a library at night.").

## Step 5: Validate
Run `npm run validate`.

Never add a cursor gene: ClayOS always keeps the system cursor.

See `genomes/visual/arcilla-viva.json` in the ClayOS repo for the default species.
