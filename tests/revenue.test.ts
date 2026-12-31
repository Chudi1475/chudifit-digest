import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeCharges } from "../src/lib/revenue.ts";

const fullRefund = { status: "succeeded", amount: 10000, amount_refunded: 10000 };
const kept = { status: "succeeded", amount: 10000, amount_refunded: 0 };
const partial = { status: "succeeded", amount: 10000, amount_refunded: 2500 };
const failed = { status: "failed", amount: 5000, amount_refunded: 0 };

test("full refunds are subtracted once", () => {
  const s = summarizeCharges([fullRefund, kept, partial]);
  assert.equal(s.grossCents, 30000);
  assert.equal(s.refundCents, 12500);
  assert.equal(s.netCents, 17500);
  assert.equal(s.chargeCount, 3);
  assert.equal(s.refundCount, 2);
});

test("failed charges are ignored", () => {
  const s = summarizeCharges([kept, failed]);
  assert.equal(s.grossCents, 10000);
  assert.equal(s.netCents, 10000);
  assert.equal(s.chargeCount, 1);
});

test("empty week is all zeros", () => {
  assert.deepEqual(summarizeCharges([]), {
    grossCents: 0,
    refundCents: 0,
    netCents: 0,
    chargeCount: 0,
    refundCount: 0,
  });
});
