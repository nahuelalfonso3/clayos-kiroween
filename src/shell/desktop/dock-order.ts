/**
 * Puts the tiles of Featured_Apps first, in Featured_Apps order, then the others
 * in their own order. An empty `featuredSpecies` leaves the order unchanged.
 */
export function orderDockTiles<T extends { readonly species: string }>(
  tiles: readonly T[],
  featuredSpecies: readonly string[],
): T[] {
  if (featuredSpecies.length === 0) return [...tiles];
  const featured: T[] = [];
  const used = new Set<T>();
  for (const species of featuredSpecies) {
    for (const tile of tiles) {
      if (tile.species === species && !used.has(tile)) {
        used.add(tile);
        featured.push(tile);
      }
    }
  }
  return [...featured, ...tiles.filter((tile) => !used.has(tile))];
}
