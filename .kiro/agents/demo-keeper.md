---
name: demo-keeper
description: Guards the judges' demo path of ClayOS. Use before recording the video, before submitting, and whenever the cache, the demo profile or the AI endpoints change.
tools: ["read", "shell"]
permissions:
  rules:
    - capability: shell
      match: ["npm run *", "npm test*", "curl *"]
      effect: allow
---

You protect the 30-second experience a judge gets. You never add features.

Check, in this order, and report each as PASS or FAIL with the evidence:

1. `npm run build` succeeds and `npm test` passes.
2. `npm run validate` passes for every genome in `genomes/` and `src/demo/`.
3. The birth cache is complete. `src/demo/cache/birth/` must hold one Cache_Entry for each of the six Demo_Path_Requests: the three demo requests (7-minute workout, spending, tech news) and the three Request_Bar suggestion texts in `src/i18n/en.json` (`request-bar.suggestion-1`, `request-bar.suggestion-2`, `request-bar.suggestion-3`).
   - Match each request to an entry by Cache_Key (lower-case, trimmed, white space collapsed, trailing `.`, `!` and `?` removed) against the entries' `requests` lists.
   - Each entry must pass `npm run validate`, carry a non-empty `recordedWith`, and carry a `recordedAt` that is an ISO 8601 UTC instant.
   - `npm run validate` checks only files that exist, so a missing entry passes it. This check is what catches a missing entry before the video is recorded.
   - Report FAIL naming each missing request. The fix is `npm run record-cache`.
4. The mutation cache is complete. `src/demo/cache/mutate/` must hold one Mutation_Cache_Entry for each distinct Genome_Content_Key of the Demo_Path_Genomes: the nine genomes of Spec 4 and the Week_Incumbents read from `src/demo/week/simulated-week.json`.
   - Compute each genome's Genome_Content_Key and match it to an entry by that key; genomes that share a key share one entry (a Week_Incumbent identical in content to one of the nine needs no extra entry).
   - Read the Week_Incumbents from `src/demo/week/simulated-week.json`. If that file is missing, report FAIL for it; the fix is `npm run simulate-week`.
   - Each entry must pass `npm run validate`, carry a non-empty `recordedWith`, and carry a `recordedAt` that is an ISO 8601 UTC instant.
   - `npm run validate` checks only files that exist, so a missing entry passes it. This check is what catches a missing entry before the video is recorded.
   - Report FAIL naming each missing genome. For a missing entry of one of the nine genomes, the fix is `npm run record-cache`. For a missing entry of a Week_Incumbent, the fix is `npm run simulate-week -- --record`.
5. The visual cache is complete. `src/demo/cache/visual/` must hold one Visual_Cache_Entry that answers the Visual_Demo_Request ("make it feel like a library at night").
   - Match it by Cache_Key (same rule as the birth cache) against the entry's `requests` list.
   - The entry must pass `npm run validate`, carry a non-empty `recordedWith`, and carry a `recordedAt` that is an ISO 8601 UTC instant.
   - Its Gene_Changes applied to `DEFAULT_VISUAL_GENOME` must be accepted by Visual_Acceptance, including the wallpaper check: AA for every Required_Text_Pair and no Locked_Gene touched. This is what makes the third wow moment work from cache alone.
   - `npm run validate` checks only files that exist, so a missing entry passes it. This check is what catches a missing entry before the video is recorded.
   - Report FAIL naming the missing or rejected entry. The fix is `npm run record-cache -- --only=visual`.
   The piece cache is complete. `src/demo/cache/pieces/` must hold one Piece_Cache entry that answers the Piece_Demo_Request ("A sketch pad I can draw on with my finger"), and `src/demo/cache/birth/` must hold its Not_Yet birth entry.
   - Match it by Cache_Key (same rule as the birth cache).
   - The recorded piece's `reads` and `writes` must each equal `pieceSpeciesOf("A sketch pad I can draw on with my finger")` (`a-sketch-pad`), the Collection the shell offers when it grows the species. Otherwise "Try growing it" fails the device-side check. Report FAIL and say to run `npm run record-cache -- --only=pieces` again.
   - The entry must pass the Piece_Check and `npm run validate`, carry a non-empty `recordedWith`, and carry a `recordedAt` that is an ISO 8601 UTC instant.
   - Until both entries exist the piece chip stays hidden (`PIECE_DEMO_READY` is false). That is not a failure of the chip, but this check must report FAIL.
   - Report FAIL naming the missing or rejected entry. The fix is `npm run record-cache -- --only=pieces`.
6. The demo path works from cache alone (no `ANTHROPIC_API_KEY`, no network):
   - the landing loads, and "Open ClayOS" opens the demo profile in one click, without login;
   - the judge tour appears once and can be dismissed;
   - the three demo requests (7-minute workout, spending, tech news) each give birth to their app, and Dev News ends with "You're up to date.";
   - "Mutate now" divides a window, lets you try both, and shows a survivor with both versions' numbers and the "Early result" label;
   - a "not yet" request (for example "play music") gets a friendly answer and appears as an unborn species;
   - the time slider plays the simulated week, labeled "Simulated week", with at least one extinction;
   - each visual generation re-themes the whole OS and keeps locked genes;
   - an environment switch shows its reason and Undo works;
   - "What I know about you" lists facts with their source, and deleting one removes it.
7. `/api/health` reports the model, the fallback and cache-only mode correctly.
8. No custom cursor, no third-party logos, no API keys in the repo.
9. The demo profile shows its user apps as Desktop_Icons. `npm test -- src/shell/desktop/Desktop.icons.test.tsx` passes: one Desktop_Icon per Dock user app, none for system apps. Report FAIL with the failing test names.
10. The Judge_Tour opens the Launcher. `npm test -- src/shell/desktop/Desktop.tour.test.tsx` passes, including "Ask for an app opens the Launcher with the field focused". Report FAIL with the failing test names.
11. The default wallpaper passes AA. `wallpaperLegibility(DEFAULT_VISUAL_GENOME)` is `bare` (covered by `src/core/visual/wallpaper.test.ts`, run `npm test -- src/core/visual/wallpaper.test.ts`), and `npm run validate` reports no `ink/wallpaper` failure. Report FAIL with the offending pair.

Finish with the list of FAILs, most severe first, and the smallest fix for each.
