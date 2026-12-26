/**
 * Inventory reservation — unit tests
 *
 * These tests cover pure logic that runs entirely in-process.
 * No database connection is required.
 *
 * Tests marked [DB INTEGRATION] below are skipped by default.
 * They require migration 025 to be applied to a live Supabase
 * instance before they can pass.
 */

import { describe, it, expect } from "vitest";
import { createHash } from "crypto";
import { computeMaxQty, clampQty } from "@/contexts/CartContext";

/* ------------------------------------------------------------------ */
/*  Pure helper: computeIdempotencyHash                                */
/*  Must be kept in sync with app/api/orders/route.ts.                 */
/*  Covers all material order fields so that an idempotency-key        */
/*  reuse with any different field is detected as a conflict.          */
/* ------------------------------------------------------------------ */

interface ItemPayload { product_id: string; quantity: number; }

function computeIdempotencyHash(
  items:             ItemPayload[],
  phone:             string,
  fulfillment:       string,
  customerName:      string,
  customerEmail:     string,
  deliveryAddress:   string,
  deliveryNotes:     string,
  paymentPreference: string,
  notes:             string,
): string {
  const agg = new Map<string, number>();
  for (const item of items) {
    agg.set(item.product_id, (agg.get(item.product_id) ?? 0) + item.quantity);
  }
  const canonical = JSON.stringify({
    items: [...agg.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([product_id, quantity]) => ({ product_id, quantity })),
    phone:             phone.trim(),
    fulfillment,
    customerName:      customerName.trim(),
    customerEmail:     customerEmail.trim().toLowerCase(),
    deliveryAddress:   deliveryAddress.trim(),
    deliveryNotes:     deliveryNotes.trim(),
    paymentPreference,
    notes:             notes.trim(),
  });
  return createHash("sha256").update(canonical).digest("hex");
}

/** Default extra material fields shared by baseline tests. */
interface HashDefaults {
  customerName:      string;
  customerEmail:     string;
  deliveryAddress:   string;
  deliveryNotes:     string;
  paymentPreference: string;
  notes:             string;
}

const BASE: HashDefaults = {
  customerName:      "Test Patient",
  customerEmail:     "test@example.com",
  deliveryAddress:   "",
  deliveryNotes:     "",
  paymentPreference: "pay_later",
  notes:             "",
};

/** Convenience wrapper to call computeIdempotencyHash with BASE defaults. */
function hashWith(
  items: ItemPayload[],
  phone: string,
  fulfillment: string,
  overrides: Partial<HashDefaults> = {}
): string {
  const o: HashDefaults = { ...BASE, ...overrides };
  return computeIdempotencyHash(
    items, phone, fulfillment,
    o.customerName, o.customerEmail,
    o.deliveryAddress, o.deliveryNotes,
    o.paymentPreference, o.notes,
  );
}

/* ------------------------------------------------------------------ */
/*  Idempotency hash logic                                             */
/* ------------------------------------------------------------------ */

describe("computeIdempotencyHash", () => {
  const pid1 = "00000000-0000-0000-0000-000000000001";
  const pid2 = "00000000-0000-0000-0000-000000000002";
  const items1 = [{ product_id: pid1, quantity: 1 }];

  it("produces a 64-character hex string", () => {
    expect(hashWith(items1, "9800000000", "pickup")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("produces consistent output for the same input", () => {
    const items = [{ product_id: pid1, quantity: 2 }];
    expect(hashWith(items, "9800000000", "pickup"))
      .toBe(hashWith(items, "9800000000", "pickup"));
  });

  it("produces different output when item quantity changes", () => {
    const h1 = hashWith([{ product_id: pid1, quantity: 2 }], "9800000000", "pickup");
    const h2 = hashWith([{ product_id: pid1, quantity: 3 }], "9800000000", "pickup");
    expect(h1).not.toBe(h2);
  });

  it("produces different output when phone changes", () => {
    expect(hashWith(items1, "9800000001", "pickup"))
      .not.toBe(hashWith(items1, "9800000002", "pickup"));
  });

  it("produces different output when fulfillment changes", () => {
    expect(hashWith(items1, "9800000000", "pickup"))
      .not.toBe(hashWith(items1, "9800000000", "delivery"));
  });

  it("sorts items by product_id so order does not affect the hash", () => {
    const ab = [{ product_id: pid1, quantity: 1 }, { product_id: pid2, quantity: 2 }];
    const ba = [{ product_id: pid2, quantity: 2 }, { product_id: pid1, quantity: 1 }];
    expect(hashWith(ab, "9800000000", "pickup"))
      .toBe(hashWith(ba, "9800000000", "pickup"));
  });

  it("aggregates duplicate product IDs before hashing", () => {
    const split  = [{ product_id: pid1, quantity: 2 }, { product_id: pid1, quantity: 3 }];
    const merged = [{ product_id: pid1, quantity: 5 }];
    expect(hashWith(split,  "9800000000", "pickup"))
      .toBe(hashWith(merged, "9800000000", "pickup"));
  });

  it("different product sets produce different hashes", () => {
    expect(hashWith([{ product_id: pid1, quantity: 1 }], "9800000000", "pickup"))
      .not.toBe(hashWith([{ product_id: pid2, quantity: 1 }], "9800000000", "pickup"));
  });

  it("trims phone whitespace before hashing", () => {
    expect(hashWith(items1, "9800000000",   "pickup"))
      .toBe(hashWith(items1, "  9800000000", "pickup"));
  });

  // ── Regression tests for the extended material-fields fix ──────────

  it("[regression] different customer names produce different hashes", () => {
    expect(hashWith(items1, "9800000000", "pickup", { customerName: "Alice" }))
      .not.toBe(hashWith(items1, "9800000000", "pickup", { customerName: "Bob" }));
  });

  it("[regression] customer name whitespace is trimmed before hashing", () => {
    expect(hashWith(items1, "9800000000", "pickup", { customerName: "Alice" }))
      .toBe(hashWith(items1, "9800000000", "pickup", { customerName: "  Alice  " }));
  });

  it("[regression] different emails produce different hashes", () => {
    expect(hashWith(items1, "9800000000", "pickup", { customerEmail: "a@b.com" }))
      .not.toBe(hashWith(items1, "9800000000", "pickup", { customerEmail: "c@d.com" }));
  });

  it("[regression] email comparison is case-insensitive", () => {
    expect(hashWith(items1, "9800000000", "pickup", { customerEmail: "Alice@Example.COM" }))
      .toBe(hashWith(items1, "9800000000", "pickup", { customerEmail: "alice@example.com" }));
  });

  it("[regression] different delivery addresses produce different hashes", () => {
    expect(hashWith(items1, "9800000000", "delivery", { deliveryAddress: "123 Main St" }))
      .not.toBe(hashWith(items1, "9800000000", "delivery", { deliveryAddress: "456 Other St" }));
  });

  it("[regression] different delivery notes produce different hashes", () => {
    expect(hashWith(items1, "9800000000", "delivery", { deliveryNotes: "ring bell" }))
      .not.toBe(hashWith(items1, "9800000000", "delivery", { deliveryNotes: "leave at door" }));
  });

  it("[regression] different payment preferences produce different hashes", () => {
    expect(hashWith(items1, "9800000000", "pickup", { paymentPreference: "pay_later" }))
      .not.toBe(hashWith(items1, "9800000000", "pickup", { paymentPreference: "pay_on_pickup" }));
  });

  it("[regression] different order notes produce different hashes", () => {
    expect(hashWith(items1, "9800000000", "pickup", { notes: "urgent" }))
      .not.toBe(hashWith(items1, "9800000000", "pickup", { notes: "not urgent" }));
  });

  it("[regression] order notes whitespace is trimmed", () => {
    expect(hashWith(items1, "9800000000", "pickup", { notes: "urgent" }))
      .toBe(hashWith(items1, "9800000000", "pickup", { notes: "  urgent  " }));
  });
});

/* ------------------------------------------------------------------ */
/*  Stock display: computeMaxQty                                       */
/* ------------------------------------------------------------------ */

describe("computeMaxQty", () => {
  it("returns stock_quantity when below 99", () => {
    expect(computeMaxQty(5)).toBe(5);
    expect(computeMaxQty(1)).toBe(1);
    expect(computeMaxQty(50)).toBe(50);
  });

  it("caps at 99 when stock_quantity >= 99", () => {
    expect(computeMaxQty(99)).toBe(99);
    expect(computeMaxQty(100)).toBe(99);
    expect(computeMaxQty(1000)).toBe(99);
  });

  it("returns 0 when stock_quantity is 0", () => {
    expect(computeMaxQty(0)).toBe(0);
  });

  it("treats negative stock_quantity as 0", () => {
    // Negative values should not produce a purchasable cap.
    expect(computeMaxQty(-1)).toBe(0);
    expect(computeMaxQty(-10)).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/*  Cart quantity capping: clampQty                                    */
/* ------------------------------------------------------------------ */

describe("clampQty", () => {
  it("adds qty up to the stock cap", () => {
    expect(clampQty(0, 3, 10)).toBe(3);
    expect(clampQty(2, 3, 10)).toBe(5);
  });

  it("does not exceed the stock cap when adding", () => {
    expect(clampQty(3, 5, 5)).toBe(5);    // already at cap
    expect(clampQty(4, 5, 5)).toBe(5);    // would exceed — stays at cap
    expect(clampQty(0, 10, 3)).toBe(3);   // requested more than stock
  });

  it("caps at 99 regardless of large stock_quantity", () => {
    expect(clampQty(0, 100, 500)).toBe(99);
    expect(clampQty(50, 60, 500)).toBe(99);
  });

  it("adding 1 to a full cart (stock=1) stays at 1", () => {
    expect(clampQty(1, 1, 1)).toBe(1);
  });

  it("zero stock produces zero quantity regardless of add amount", () => {
    expect(clampQty(0, 5, 0)).toBe(0);
    expect(clampQty(2, 1, 0)).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/*  Stock display: canAdd derivation                                   */
/* ------------------------------------------------------------------ */

describe("canAdd derivation (mirrors ProductCard / shop detail page logic)", () => {
  function canAdd(stock_status: string, stock_quantity: number): boolean {
    return (
      stock_status !== "out_of_stock" &&
      stock_status !== "hidden" &&
      stock_quantity > 0
    );
  }

  it("in_stock with qty > 0 is purchasable", () => {
    expect(canAdd("in_stock", 10)).toBe(true);
  });

  it("low_stock with qty > 0 is purchasable", () => {
    expect(canAdd("low_stock", 3)).toBe(true);
  });

  it("out_of_stock is not purchasable regardless of qty", () => {
    expect(canAdd("out_of_stock", 10)).toBe(false);
    expect(canAdd("out_of_stock", 0)).toBe(false);
  });

  it("hidden is not purchasable", () => {
    expect(canAdd("hidden", 100)).toBe(false);
    expect(canAdd("hidden", 0)).toBe(false);
  });

  it("in_stock with qty = 0 is not purchasable (stale status)", () => {
    // Trigger/migration 025 prevents this in the DB; frontend guards it too.
    expect(canAdd("in_stock", 0)).toBe(false);
  });

  it("low_stock with qty = 0 is not purchasable (stale status)", () => {
    expect(canAdd("low_stock", 0)).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/*  canTransition rules (mirrors admin_update_order DB function)       */
/* ------------------------------------------------------------------ */

describe("canTransition (mirrors DB function logic)", () => {
  function canTransition(from: string, to: string, fulfillment: string): boolean {
    if (from === to)          return false;
    if (from === "cancelled") return false;
    if (from === "completed") return false;
    if (from === "pending" || from === "needs_review") {
      return to === "confirmed" || to === "cancelled";
    }
    if (from === "confirmed") {
      if (to === "cancelled" || to === "completed") return true;
      if (to === "ready_for_pickup" && fulfillment === "pickup")   return true;
      if (to === "out_for_delivery"  && fulfillment === "delivery") return true;
      return false;
    }
    if (from === "ready_for_pickup" || from === "out_for_delivery") {
      return to === "completed" || to === "cancelled";
    }
    return false;
  }

  it("pending → confirmed is allowed", () => {
    expect(canTransition("pending", "confirmed", "pickup")).toBe(true);
  });

  it("needs_review → confirmed is allowed", () => {
    expect(canTransition("needs_review", "confirmed", "delivery")).toBe(true);
  });

  it("pending → cancelled is allowed", () => {
    expect(canTransition("pending", "cancelled", "pickup")).toBe(true);
  });

  it("confirmed → ready_for_pickup is allowed for pickup orders", () => {
    expect(canTransition("confirmed", "ready_for_pickup", "pickup")).toBe(true);
  });

  it("confirmed → ready_for_pickup is NOT allowed for delivery orders", () => {
    expect(canTransition("confirmed", "ready_for_pickup", "delivery")).toBe(false);
  });

  it("confirmed → out_for_delivery is allowed for delivery orders", () => {
    expect(canTransition("confirmed", "out_for_delivery", "delivery")).toBe(true);
  });

  it("confirmed → out_for_delivery is NOT allowed for pickup orders", () => {
    expect(canTransition("confirmed", "out_for_delivery", "pickup")).toBe(false);
  });

  it("confirmed → completed is allowed", () => {
    expect(canTransition("confirmed", "completed", "pickup")).toBe(true);
  });

  it("ready_for_pickup → completed is allowed", () => {
    expect(canTransition("ready_for_pickup", "completed", "pickup")).toBe(true);
  });

  it("ready_for_pickup → cancelled is allowed", () => {
    expect(canTransition("ready_for_pickup", "cancelled", "pickup")).toBe(true);
  });

  it("out_for_delivery → completed is allowed", () => {
    expect(canTransition("out_for_delivery", "completed", "delivery")).toBe(true);
  });

  it("cancelled is a terminal state", () => {
    expect(canTransition("cancelled", "pending",    "pickup")).toBe(false);
    expect(canTransition("cancelled", "confirmed",  "pickup")).toBe(false);
    expect(canTransition("cancelled", "completed",  "pickup")).toBe(false);
  });

  it("completed is a terminal state", () => {
    expect(canTransition("completed", "confirmed",  "pickup")).toBe(false);
    expect(canTransition("completed", "cancelled",  "pickup")).toBe(false);
  });

  it("same-status transition is disallowed", () => {
    expect(canTransition("pending",   "pending",   "pickup")).toBe(false);
    expect(canTransition("confirmed", "confirmed", "pickup")).toBe(false);
  });

  it("pending → out_for_delivery is not a valid edge", () => {
    expect(canTransition("pending", "out_for_delivery", "delivery")).toBe(false);
  });

  it("needs_review → completed is not a valid edge", () => {
    expect(canTransition("needs_review", "completed", "pickup")).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/*  Malformed-item detection (mirrors Phase 2b SQL regex logic)        */
/*  Regression for: "checkout function silently skipped bad items"     */
/* ------------------------------------------------------------------ */

describe("malformed-item detection (mirrors Phase 2b SQL validation)", () => {
  /**
   * Validates one item element the same way Phase 2b does in SQL:
   *   • product_id must match UUID v4 regex (case-insensitive)
   *   • quantity must be a string of digits AND cast to int >= 1
   *
   * Returns true if the item is valid (i.e. would NOT trigger rejection).
   */
  function isValidItem(elem: { product_id?: unknown; quantity?: unknown }): boolean {
    const pid = String(elem.product_id ?? "");
    const qty = String(elem.quantity ?? "");
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const digitRe = /^[0-9]+$/;
    if (!uuidRe.test(pid)) return false;
    if (!digitRe.test(qty)) return false;
    if (parseInt(qty, 10) < 1) return false;
    return true;
  }

  /**
   * Mirrors the SQL check: if any item is invalid, the entire checkout
   * should be rejected (valid count != total count).
   */
  function allItemsValid(items: Array<{ product_id?: unknown; quantity?: unknown }>): boolean {
    return items.every(isValidItem);
  }

  const goodItem = { product_id: "00000000-0000-0000-0000-000000000001", quantity: 2 };

  it("[regression] valid item passes", () => {
    expect(isValidItem(goodItem)).toBe(true);
  });

  it("[regression] null product_id is rejected", () => {
    expect(isValidItem({ product_id: null, quantity: 2 })).toBe(false);
  });

  it("[regression] empty product_id is rejected", () => {
    expect(isValidItem({ product_id: "", quantity: 2 })).toBe(false);
  });

  it("[regression] non-UUID product_id string is rejected", () => {
    expect(isValidItem({ product_id: "not-a-uuid", quantity: 2 })).toBe(false);
  });

  it("[regression] missing quantity is rejected", () => {
    expect(isValidItem({ product_id: goodItem.product_id, quantity: undefined })).toBe(false);
  });

  it("[regression] quantity = 0 is rejected", () => {
    expect(isValidItem({ product_id: goodItem.product_id, quantity: 0 })).toBe(false);
  });

  it("[regression] negative quantity is rejected", () => {
    expect(isValidItem({ product_id: goodItem.product_id, quantity: -1 })).toBe(false);
  });

  it("[regression] float quantity string is rejected (SQL ~ '^[0-9]+$' fails on '1.5')", () => {
    expect(isValidItem({ product_id: goodItem.product_id, quantity: "1.5" })).toBe(false);
  });

  it("[regression] one malformed item causes entire cart to be rejected", () => {
    // Phase 2b compares valid count vs total count.
    // If even one item is invalid the entire checkout is rejected.
    const cart = [goodItem, { product_id: null, quantity: 2 }];
    expect(allItemsValid(cart)).toBe(false);
  });

  it("[regression] all-valid cart passes", () => {
    const cart = [
      goodItem,
      { product_id: "00000000-0000-0000-0000-000000000002", quantity: 1 },
    ];
    expect(allItemsValid(cart)).toBe(true);
  });

  it("[regression] uppercase UUID is accepted (SQL uses ~* case-insensitive)", () => {
    expect(isValidItem({
      product_id: "00000000-0000-0000-0000-000000000001".toUpperCase(),
      quantity: 1,
    })).toBe(true);
  });
});

/* ================================================================== */
/*  DB INTEGRATION TESTS — require migration 025                       */
/*                                                                     */
/*  These tests are skipped by default. Apply migration 025 to a      */
/*  Supabase instance and configure SUPABASE_URL / SERVICE_ROLE_KEY    */
/*  environment variables to run them.                                 */
/*                                                                     */
/*  Test categories:                                                   */
/*   TI-1   Normal checkout (reserve, confirm, complete)               */
/*   TI-2   Zero-stock rejection                                       */
/*   TI-3   Quantity ceiling enforcement                               */
/*   TI-4   Concurrent checkout (oversell prevention)                  */
/*   TI-5   Idempotency replay                                         */
/*   TI-6   Idempotency conflict (key reused, different hash)          */
/*   TI-7   Duplicate product_id aggregation                           */
/*   TI-8   Missing product rejection                                  */
/*   TI-9   Inactive product rejection                                 */
/*   TI-10  Hidden product rejection                                   */
/*   TI-11  Fulfillment constraint rejection                           */
/*   TI-12  Cancellation from pending (stock restored)                 */
/*   TI-13  Cancellation from confirmed (stock restored)               */
/*   TI-14  Double-cancel is a no-op (terminal state)                  */
/*   TI-15  Completion does not change stock_quantity                  */
/*   TI-16  Legacy pending order: stock deducted at confirm            */
/*   TI-17  Deleted product: order items preserve snapshot             */
/*   TI-18  Deleted product: release skips null product_id gracefully  */
/*   TI-19  Hidden product: stock_status preserved after qty change    */
/*   TI-20  Consultation gate: confirm blocked without review          */
/*   TI-21  Payment gate: out_for_delivery requires paid               */
/*   TI-22  Payment gate: completed requires paid                      */
/*   TI-23  Transaction rollback: stock unchanged after any failure    */
/*   TI-24  Multi-item order: all items deducted or none               */
/*   TI-25  Deadlock test: two orders with products in reversed order  */
/* ================================================================== */

describe.skip("DB integration — requires migration 025 applied", () => {
  it.todo("TI-1  Normal checkout reserves stock, confirm is no-op, complete clears flag");
  it.todo("TI-2  Zero-stock product: checkout_and_reserve returns insufficient stock error");
  it.todo("TI-3  Quantity > stock_quantity: checkout_and_reserve rejects with stock error");
  it.todo("TI-4  Two concurrent checkouts for the last unit: exactly one succeeds");
  it.todo("TI-5  Same idempotency_key + same hash: second call returns original order, no new reservation");
  it.todo("TI-6  Same idempotency_key + different hash: returns conflict error, no new order");
  it.todo("TI-7  Duplicate product_id rows: aggregated total checked against stock");
  it.todo("TI-8  Unknown product_id in cart: checkout_and_reserve returns unavailable error");
  it.todo("TI-9  Inactive product: checkout_and_reserve returns inactive error");
  it.todo("TI-10 Hidden product: checkout_and_reserve returns unavailable error");
  it.todo("TI-11 Product not allow_delivery in a delivery order: returns fulfillment error");
  it.todo("TI-12 Cancel pending order: stock_quantity restored, stock_reserved = false");
  it.todo("TI-13 Cancel confirmed order: stock_quantity restored, stock_reserved = false");
  it.todo("TI-14 Cancel already-cancelled order: returns terminal state error");
  it.todo("TI-15 Complete order: stock_quantity unchanged, stock_reserved set to false");
  it.todo("TI-16 Legacy pending (stock_reserved=false): confirm deducts stock atomically");
  it.todo("TI-17 Order items retain product_name_snapshot after product is deleted");
  it.todo("TI-18 Release on order with deleted product: skips null product_id, releases other items");
  it.todo("TI-19 SET stock_status=hidden on product with qty 0: status stays hidden");
  it.todo("TI-20 Confirm with consultation items but consultation_reviewed=false: blocked");
  it.todo("TI-21 Move to out_for_delivery with payment_status!=paid: blocked");
  it.todo("TI-22 Complete order with payment_status!=paid: blocked");
  it.todo("TI-23 Order insert succeeds but stock deduction raises exception: entire order rolled back");
  it.todo("TI-24 Multi-item order: all deductions apply or none (atomic)");
  it.todo("TI-25 Deadlock test: orders P1={A,B} and P2={B,A} both resolve without deadlock");
});
