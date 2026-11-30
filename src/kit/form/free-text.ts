export interface FreeTextResult {
  label: string;
  amount?: number;
}

const TRAILING_NUMBER = /^(.*\S)\s+(-?\d+(?:[.,]\d+)?)$/;

/**
 * "Coffee 180" → { label: "Coffee", amount: 180 }.
 * Text that ends with no number (or is only a number) → { label: text }.
 */
export function parseFreeText(input: string): FreeTextResult {
  const text = input.trim();
  const match = TRAILING_NUMBER.exec(text);
  if (match) {
    const amount = Number((match[2] as string).replace(",", "."));
    if (Number.isFinite(amount)) return { label: (match[1] as string).trim(), amount };
  }
  return { label: text };
}
