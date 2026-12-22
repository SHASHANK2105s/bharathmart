import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import CriteriaStarRating, {
  PRODUCT_RATING_CRITERIA,
  SERVICE_RATING_CRITERIA,
} from "../src/components/CriteriaStarRating";
import ProductReviews from "../src/components/ProductReviews";
import BuyerServicesTab from "../src/components/buyer/BuyerServicesTab";
import { api } from "../src/api/client";
import { useAuthStore } from "../src/store/authStore";

vi.mock("../src/api/client", () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

describe("Interactive 5-Row Multi-Criteria Star Rating System UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({ user: { id: "b1", role: "BUYER", name: "Buyer" }, token: "tok" } as any);
  });

  afterEach(() => {
    cleanup();
  });

  it("renders all 5 rows, previews stars on hover, shows validation alert, and updates score on click", () => {
    const onChange = vi.fn();
    render(
      <CriteriaStarRating
        criteria={PRODUCT_RATING_CRITERIA}
        values={{ quality: 4 }}
        onChange={onChange}
        validationError="Please rate all 5 criteria."
        highlightMissing
      />
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Please rate all 5 criteria.");
    expect(screen.getByText(/4\.0 \/ 5/i)).toBeTruthy();
    expect(screen.getByText(/\(1\/5\)/)).toBeTruthy();

    const starBtn = screen.getByRole("radio", { name: /Rate Value for Money 5 out of 5 stars/i });
    fireEvent.mouseEnter(starBtn);
    fireEvent.click(starBtn);
    expect(onChange).toHaveBeenCalledWith({ quality: 4, value: 5 });
  });

  it("ProductReviews blocks incomplete criteria and submits criteriaRatings when all 5 rows rated", async () => {
    (api.get as any).mockResolvedValue({
      data: {
        reviews: [],
        average: 0,
        count: 0,
        breakdown: [1, 2, 3, 4, 5].map((star) => ({ star, count: 0 })),
        criteriaAverages: {},
      },
    });
    (api.post as any).mockResolvedValue({ data: { id: "rev1", rating: 4 } });

    render(<ProductReviews productId="prod-1" sellerId="sel-1" />);
    await waitFor(() => expect(screen.getByText("Write a review")).toBeTruthy());

    fireEvent.click(screen.getByText("Write a review"));
    fireEvent.click(screen.getByText("Post review"));

    // Validation banner blocks submit while rows are unrated
    expect(screen.getByRole("alert")).toHaveTextContent(/Please rate all 5/i);
    expect(api.post).not.toHaveBeenCalled();

    // Rate all 5 rows
    for (const c of PRODUCT_RATING_CRITERIA) {
      fireEvent.click(screen.getByRole("radio", { name: new RegExp(`Rate ${c.label} 4 out of 5 stars`, "i") }));
    }
    fireEvent.click(screen.getByText("Post review"));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith("/reviews", {
        sellerId: "sel-1",
        productId: "prod-1",
        rating: 4,
        criteriaRatings: { quality: 4, value: 4, packaging: 4, accuracy: 4, delivery: 4 },
        comment: undefined,
        images: [],
        videos: [],
      })
    );
  });

  it("BuyerServicesTab opens 5-row CriteriaStarRating for completed work order and submits ServiceReview dimensions", async () => {
    (api.get as any).mockImplementation((url: string) => {
      if (url === "/services/bookings/mine") {
        return Promise.resolve({
          data: [
            {
              id: "b1",
              bookingNumber: "SBK-555",
              status: "COMPLETED",
              paymentStatus: "mock_paid:1",
              serviceListing: { title: "VFFS Commissioning" },
              provider: { businessName: "Alpha Tech" },
              workOrder: { id: "wo-555", status: "CUSTOMER_APPROVED", finalAmount: 8000, review: null },
              quotations: [],
            },
          ],
        });
      }
      return Promise.resolve({ data: [] });
    });
    (api.post as any).mockResolvedValue({ data: { id: "sr1", overallRating: 5 } });

    render(
      <MemoryRouter>
        <BuyerServicesTab />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText("Rate Service Performance")).toBeTruthy());
    fireEvent.click(screen.getByText("Rate Service Performance"));

    for (const c of SERVICE_RATING_CRITERIA) {
      fireEvent.click(screen.getByRole("radio", { name: new RegExp(`Rate ${c.label} 5 out of 5 stars`, "i") }));
    }
    fireEvent.click(screen.getByText("Submit Service Rating"));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith("/services/work-orders/wo-555/review", {
        workQuality: 5,
        punctuality: 5,
        professionalism: 5,
        communication: 5,
        valueForMoney: 5,
        comment: "Verified work order review submitted.",
      })
    );
  });
});
