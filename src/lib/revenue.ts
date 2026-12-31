export type ChargeLike = {
  status: string;
  amount: number;
  amount_refunded?: number | null;
};

// All amounts in cents. Gross includes refunded charges so each refund is
// subtracted exactly once.
export function summarizeCharges(charges: ChargeLike[]) {
  const succeeded = charges.filter((c) => c.status === "succeeded");
  const grossCents = succeeded.reduce((sum, c) => sum + c.amount, 0);
  const refundCents = succeeded.reduce(
    (sum, c) => sum + (c.amount_refunded ?? 0),
    0
  );
  return {
    grossCents,
    refundCents,
    netCents: grossCents - refundCents,
    chargeCount: succeeded.length,
    refundCount: succeeded.filter((c) => (c.amount_refunded ?? 0) > 0).length,
  };
}
