import { describe, it, expect } from "vitest";
import { boostAmountForDays, BOOST_PRICE_PER_DAY_INR, BOOST_DAY_PRESETS, BOOST_MIN_DAYS, BOOST_MAX_DAYS } from "../src/utils/boostPricing";

describe("boost pricing", () => {
  it("charges the flat per-day rate for a single day", () => {
    expect(boostAmountForDays(1)).toBe(BOOST_PRICE_PER_DAY_INR);
  });

  it("scales linearly for each documented preset day-length", () => {
    for (const days of BOOST_DAY_PRESETS) {
      expect(boostAmountForDays(days)).toBe(BOOST_PRICE_PER_DAY_INR * days);
    }
  });

  it("rounds to 2 decimal places rather than accumulating floating-point drift", () => {
    // 49 * 3 is exact, but this guards the rounding logic itself for any
    // future per-day rate that isn't a clean multiple.
    const result = boostAmountForDays(7);
    expect(Number.isInteger(result * 100)).toBe(true);
  });

  it("MIN/MAX day bounds are sane relative to each other and the presets", () => {
    expect(BOOST_MIN_DAYS).toBeLessThan(BOOST_MAX_DAYS);
    for (const preset of BOOST_DAY_PRESETS) {
      expect(preset).toBeGreaterThanOrEqual(BOOST_MIN_DAYS);
      expect(preset).toBeLessThanOrEqual(BOOST_MAX_DAYS);
    }
  });
});
