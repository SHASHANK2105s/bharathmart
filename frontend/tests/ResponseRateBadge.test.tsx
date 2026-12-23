import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { api } from "../src/api/client";
import ResponseRateBadge from "../src/components/ResponseRateBadge";

// This component's backend counterpart (GET
// /analytics/seller/:sellerId/response-rate) was verified earlier this
// session against real seeded Postgres data — a seller with 6 inquiries
// (4 responded/closed) correctly returned 67%, and a seller with only 2
// inquiries correctly returned `available: false` below the withhold
// threshold. This test covers the frontend half of that same contract:
// given each of those real API shapes, does the component render (or
// correctly not render) the right thing.
vi.mock("../src/api/client", () => ({
  api: { get: vi.fn() },
}));

afterEach(() => {
  vi.mocked(api.get).mockReset();
});

describe("ResponseRateBadge", () => {
  it("renders the percentage when the backend reports it's available", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { available: true, responseRate: 67, sampleSize: 6 } });

    render(<ResponseRateBadge sellerId="sp_test1" />);

    expect(await screen.findByText(/67% Response Rate/i)).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith("/analytics/seller/sp_test1/response-rate");
  });

  it("renders nothing when the backend withholds the rate (below minimum sample size)", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { available: false, sampleSize: 2 } });

    const { container } = render(<ResponseRateBadge sellerId="sp_test2" />);

    await waitFor(() => expect(api.get).toHaveBeenCalled());
    // Give the state update a tick, then assert nothing rendered.
    await waitFor(() => expect(container.textContent).toBe(""));
  });

  it("renders nothing while the request is still in flight (no loading flash)", () => {
    vi.mocked(api.get).mockReturnValue(new Promise(() => {})); // never resolves
    const { container } = render(<ResponseRateBadge sellerId="sp_test3" />);
    expect(container.textContent).toBe("");
  });

  it("fails silently and renders nothing if the request errors", async () => {
    vi.mocked(api.get).mockRejectedValue(new Error("network error"));

    const { container } = render(<ResponseRateBadge sellerId="sp_test4" />);

    await waitFor(() => expect(api.get).toHaveBeenCalled());
    await waitFor(() => expect(container.textContent).toBe(""));
  });

  it("uses the smaller xs sizing classes when size='xs' is passed (ProductCard usage)", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { available: true, responseRate: 90, sampleSize: 20 } });

    render(<ResponseRateBadge sellerId="sp_test5" size="xs" />);

    const badge = await screen.findByText(/90% Response Rate/i);
    expect(badge.closest("span")).toHaveClass("text-[10px]");
  });

  it("renders immediately from inline initialData without firing an extra HTTP call", () => {
    render(
      <ResponseRateBadge
        sellerId="sp_inline_fast"
        initialData={{ available: true, responseRate: 92, sampleSize: 18 }}
      />,
    );
    expect(screen.getByText(/92% Response Rate/i)).toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalled();
  });
});
