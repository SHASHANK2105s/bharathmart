import axios, { AxiosError } from "axios";

/**
 * Shiprocket API Service
 * Official documentation: https://apiv2.shiprocket.in/
 */

const SHIPROCKET_BASE_URL = "https://apiv2.shiprocket.in/v1/external";

export interface ShiprocketCredentials {
  email?: string;
  password?: string;
  defaultPickupLocation?: string;
}

export interface ServiceabilityQuery {
  pickupPincode: string;
  deliveryPincode: string;
  weightKg: number;
  cod: boolean;
  declaredValue?: number;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
}

export interface AvailableCourier {
  courierCompanyId: number;
  courierName: string;
  rate: number;
  estimatedDeliveryDays: string;
  etd: string;
  callBeforeDelivery: boolean;
  isSurface: boolean;
  rating: number;
  cod: number; // 1 = available, 0 = unavailable
}

export interface ShiprocketOrderPayload {
  orderId: string;
  orderDate?: string;
  pickupLocation: string;
  billingCustomerName: string;
  billingAddress: string;
  billingAddress2?: string;
  billingCity: string;
  billingState: string;
  billingPincode: string;
  billingCountry?: string;
  billingPhone: string;
  billingEmail?: string;
  orderItems: {
    name: string;
    sku?: string;
    units: number;
    sellingPrice: number;
    discount?: number;
    hsn?: string;
  }[];
  paymentMethod: "Prepaid" | "COD";
  subTotal: number;
  lengthCm: number;
  breadthCm: number;
  heightCm: number;
  weightKg: number;
}

export interface ShiprocketOrderResponse {
  orderId: number;
  shipmentId: number;
  status: string;
  statusCode: number;
  onboardingCompletedNow?: boolean;
  awbCode?: string;
  courierCompanyId?: number;
  courierName?: string;
}

export interface TrackingScan {
  date: string;
  status: string;
  activity: string;
  location: string;
  srStatus?: string;
}

export interface TrackingResult {
  trackingId: string;
  awbCode?: string;
  carrier: string;
  currentStatus: string;
  destination: string;
  origin: string;
  scans: TrackingScan[];
  etd?: string;
  trackingUrl?: string;
}

class ShiprocketService {
  private token: string | null = null;
  private tokenExpiresAt: number = 0;

  /**
   * Get valid Bearer token for Shiprocket API requests.
   * Caches token for ~9 days (tokens are valid for 10 days).
   */
  async getAuthToken(): Promise<string> {
    const now = Date.now();
    if (this.token && now < this.tokenExpiresAt) {
      return this.token;
    }

    const email = process.env.SHIPROCKET_EMAIL;
    const password = process.env.SHIPROCKET_PASSWORD;

    if (!email || !password) {
      throw new Error(
        "Shiprocket credentials not configured. Please set SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD in environment."
      );
    }

    try {
      const response = await axios.post(`${SHIPROCKET_BASE_URL}/auth/login`, {
        email: email.trim(),
        password: password.trim(),
      });

      if (!response.data?.token) {
        throw new Error("Shiprocket auth response missing token");
      }

      this.token = response.data.token;
      // Expire cache 12 hours before the 10-day token expires
      this.tokenExpiresAt = now + 9.5 * 24 * 60 * 60 * 1000;
      return this.token!;
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message;
      console.error("[Shiprocket] Authentication failed:", msg);
      throw new Error(`Shiprocket authentication failed: ${msg}`);
    }
  }

  private async getHeaders(): Promise<{ Authorization: string; "Content-Type": string }> {
    const token = await this.getAuthToken();
    return {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };
  }

  /**
   * Check delivery serviceability and fetch available courier rates & SLAs.
   */
  async checkServiceability(query: ServiceabilityQuery): Promise<{
    serviceable: boolean;
    availableCouriers: AvailableCourier[];
    recommendedCourier?: AvailableCourier;
  }> {
    const headers = await this.getHeaders();
    const params = new URLSearchParams({
      pickup_postcode: query.pickupPincode.trim(),
      delivery_postcode: query.deliveryPincode.trim(),
      weight: String(Math.max(0.5, query.weightKg)),
      cod: query.cod ? "1" : "0",
    });

    if (query.declaredValue) {
      params.append("declared_value", String(query.declaredValue));
    }
    if (query.lengthCm && query.widthCm && query.heightCm) {
      params.append("length", String(query.lengthCm));
      params.append("breadth", String(query.widthCm));
      params.append("height", String(query.heightCm));
    }

    try {
      const res = await axios.get(`${SHIPROCKET_BASE_URL}/courier/serviceability/?${params.toString()}`, {
        headers,
      });

      const data = res.data?.data;
      const companies = data?.available_courier_companies || [];

      if (!companies.length) {
        return { serviceable: false, availableCouriers: [] };
      }

      const couriers: AvailableCourier[] = companies.map((c: any) => ({
        courierCompanyId: c.courier_company_id,
        courierName: c.courier_name,
        rate: Number(c.rate),
        estimatedDeliveryDays: c.estimated_delivery_days,
        etd: c.etd,
        callBeforeDelivery: !!c.call_before_delivery,
        isSurface: c.is_surface === 1,
        rating: Number(c.rating || 4.0),
        cod: c.cod,
      }));

      // Sort by best rate
      couriers.sort((a, b) => a.rate - b.rate);

      return {
        serviceable: true,
        availableCouriers: couriers,
        recommendedCourier: couriers[0],
      };
    } catch (err: any) {
      console.error("[Shiprocket] Serviceability check error:", err.response?.data || err.message);
      return { serviceable: false, availableCouriers: [] };
    }
  }

  /**
   * Create an adhoc order in Shiprocket.
   */
  async createOrder(payload: ShiprocketOrderPayload): Promise<ShiprocketOrderResponse> {
    const headers = await this.getHeaders();

    const body = {
      order_id: payload.orderId,
      order_date: payload.orderDate || new Date().toISOString().slice(0, 19).replace("T", " "),
      pickup_location: payload.pickupLocation || process.env.SHIPROCKET_PICKUP_LOCATION || "Primary",
      channel_id: "",
      comment: "BharathMart Order",
      billing_customer_name: payload.billingCustomerName,
      billing_last_name: "",
      billing_address: payload.billingAddress,
      billing_address_2: payload.billingAddress2 || "",
      billing_city: payload.billingCity,
      billing_pincode: payload.billingPincode,
      billing_state: payload.billingState,
      billing_country: payload.billingCountry || "India",
      billing_email: payload.billingEmail || "buyer@bharathmart.in",
      billing_phone: payload.billingPhone,
      shipping_is_billing: true,
      order_items: payload.orderItems.map((item) => ({
        name: item.name,
        sku: item.sku || `SKU-${Buffer.from(item.name).toString("hex").slice(0, 8).toUpperCase()}`,
        units: item.units,
        selling_price: item.sellingPrice,
        discount: item.discount || 0,
        tax: 0,
        hsn: item.hsn || "",
      })),
      payment_method: payload.paymentMethod,
      sub_total: payload.subTotal,
      length: Math.max(10, payload.lengthCm),
      breadth: Math.max(10, payload.breadthCm),
      height: Math.max(5, payload.heightCm),
      weight: Math.max(0.5, payload.weightKg),
    };

    const res = await axios.post(`${SHIPROCKET_BASE_URL}/orders/create/adhoc`, body, { headers });

    return {
      orderId: res.data.order_id,
      shipmentId: res.data.shipment_id,
      status: res.data.status,
      statusCode: res.data.status_code,
      onboardingCompletedNow: res.data.onboarding_completed_now,
      awbCode: res.data.awb_code,
      courierCompanyId: res.data.courier_company_id,
      courierName: res.data.courier_name,
    };
  }

  /**
   * Assign courier and generate AWB for a created shipment.
   */
  async assignAWB(shipmentId: number, courierId?: number): Promise<{
    awbCode: string;
    courierCompanyId: number;
    courierName: string;
  }> {
    const headers = await this.getHeaders();
    const body: any = { shipment_id: shipmentId };
    if (courierId) {
      body.courier_id = courierId;
    }

    const res = await axios.post(`${SHIPROCKET_BASE_URL}/courier/assign/awb`, body, { headers });
    const responseData = res.data?.response?.data;

    if (!responseData?.awb_code) {
      throw new Error(
        res.data?.message || "Failed to assign AWB from Shiprocket."
      );
    }

    return {
      awbCode: responseData.awb_code,
      courierCompanyId: responseData.courier_company_id,
      courierName: responseData.courier_name,
    };
  }

  /**
   * Generate official shipping label PDF.
   */
  async generateLabel(shipmentIds: number[]): Promise<string> {
    const headers = await this.getHeaders();
    const res = await axios.post(
      `${SHIPROCKET_BASE_URL}/courier/generate/label`,
      { shipment_id: shipmentIds },
      { headers }
    );

    const labelUrl = res.data?.label_url;
    if (!labelUrl) {
      throw new Error("Shiprocket did not return a label URL.");
    }
    return labelUrl;
  }

  /**
   * Request / schedule courier pickup from seller's warehouse.
   */
  async schedulePickup(shipmentIds: number[], pickupDate?: string): Promise<{
    pickupStatus: string;
    pickupTokenNumber?: string;
  }> {
    const headers = await this.getHeaders();
    const formattedDate = pickupDate || new Date().toISOString().slice(0, 10);

    const res = await axios.post(
      `${SHIPROCKET_BASE_URL}/courier/generate/pickup`,
      {
        shipment_id: shipmentIds,
        pickup_date: [formattedDate],
      },
      { headers }
    );

    const responseData = res.data?.response;
    return {
      pickupStatus: responseData?.pickup_status || "Pickup Requested",
      pickupTokenNumber: responseData?.pickup_token_number,
    };
  }

  /**
   * Live tracking by AWB code or shipment ID.
   */
  async trackShipment(identifier: string | number): Promise<TrackingResult> {
    const headers = await this.getHeaders();
    const isAwb = String(identifier).length > 8 && isNaN(Number(identifier));
    const endpoint = isAwb
      ? `${SHIPROCKET_BASE_URL}/courier/track/awb/${identifier}`
      : `${SHIPROCKET_BASE_URL}/courier/track/shipment/${identifier}`;

    const res = await axios.get(endpoint, { headers });
    const trackData = res.data?.tracking_data;

    const scans: TrackingScan[] = (trackData?.shipment_track_activities || []).map((s: any) => ({
      date: s.date,
      status: s.status,
      activity: s.activity,
      location: s.location || "",
      srStatus: s["sr-status-label"],
    }));

    return {
      trackingId: String(identifier),
      awbCode: trackData?.track_status?.[0]?.awb_code,
      carrier: trackData?.track_status?.[0]?.courier_name || "Shiprocket",
      currentStatus: trackData?.track_status?.[0]?.current_status || "Booked",
      destination: trackData?.track_status?.[0]?.destination || "",
      origin: trackData?.track_status?.[0]?.origin || "",
      scans,
      etd: trackData?.track_status?.[0]?.etd,
      trackingUrl: `https://shiprocket.co/tracking/${trackData?.track_status?.[0]?.awb_code || identifier}`,
    };
  }

  /**
   * Fetch configured pickup locations from Shiprocket account.
   */
  async getPickupLocations(): Promise<{ id: number; pickupLocation: string; address: string; city: string; state: string; pinCode: string }[]> {
    const headers = await this.getHeaders();
    const res = await axios.get(`${SHIPROCKET_BASE_URL}/settings/company/pickup`, { headers });
    const list = res.data?.data?.shipping_address || [];

    return list.map((item: any) => ({
      id: item.id,
      pickupLocation: item.pickup_location,
      address: item.address,
      city: item.city,
      state: item.state,
      pinCode: item.pin_code,
    }));
  }
}

export const shiprocketService = new ShiprocketService();

