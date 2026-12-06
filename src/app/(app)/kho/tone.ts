/** Tag tone for a stock level: out of stock (≤ 0) or at/below the alert level. Shared by server and client. */
export function stockTone(r: { stock: number; minStock: number }) {
  if (r.stock <= 0) return "lotus" as const;
  if (r.minStock > 0 && r.stock <= r.minStock) return "turmeric" as const;
  return null;
}
