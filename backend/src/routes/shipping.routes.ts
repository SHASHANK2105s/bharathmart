import { Router, Request, Response, NextFunction } from "express";
import crypto from "crypto";
import PDFDocument from "pdfkit";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth";
import { shiprocketService } from "../services/shiprocket.service";
import { notify } from "../lib/notify";
import { sendEmail } from "../utils/emailAdapter";
import { checkBackInStock } from "../utils/stockAlerts";
import { releaseReservationsForOrder } from "../services/stockReservation.service";

const router = Router();

const shiprocketWebhookSchema = z.object({
  awb: z.string().trim().optional(),
  awb_code: z.string().trim().optional(),
  order_id: z.string().trim().optional(),
  current_status: z.string().trim().optional(),
  status: z.string().trim().optional(),
});

function verifyShiprocketWebhookAuth(req: Request): boolean {
  const configuredSecret = process.env.SHIPROCKET_WEBHOOK_SECRET;
  if (!configuredSecret) {
    return false;
  }
  const provided = req.header("x-api-key") || req.header("x-shiprocket-signature") || "";
  if (!provided) return false;
  const a = Buffer.from(configuredSecret);
  const b = Buffer.from(provided);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * GET /api/shipping/serviceability
 * Check delivery serviceability for a delivery pincode
 */
router.get("/serviceability", async (req: Request, res: Response) => {
  try {
    const deliveryPincode = String(req.query.deliveryPincode || "").trim();
    const pickupPincode = String(req.query.pickupPincode || "560001").trim(); // Default Bengaluru hub if unspecified
    const weightKg = parseFloat(String(req.query.weightKg || "0.5"));
    const cod = req.query.cod === "true" || req.query.cod === "1";

    if (!deliveryPincode || deliveryPincode.length !== 6) {
      return res.status(400).json({ error: "Valid 6-digit Indian delivery pincode is required." });
    }

    // Self-Ship / courier estimate when Shiprocket credentials are not provisioned
    if (!process.env.SHIPROCKET_EMAIL || !process.env.SHIPROCKET_PASSWORD) {
      if (process.env.NODE_ENV === "production") {
        return res.json({
          serviceable: true,
          provider: "self_ship",
          configured: false,
          simulated: false,
          availableCouriers: [
            { courierName: "Seller Direct / Standard Logistics", rate: 49, estimatedDeliveryDays: "3 - 6 business days", cod: 1 },
          ],
          recommendedCourier: { courierName: "Seller Direct / Standard Logistics", rate: 49, estimatedDeliveryDays: "3 - 6 business days", cod: 1 },
        });
      }
      const isNearby = deliveryPincode.slice(0, 3) === pickupPincode.slice(0, 3);
      const isMetro = ["11", "40", "56", "60", "70", "50", "38"].some((prefix) =>
        deliveryPincode.startsWith(prefix)
      );

      const couriers = isNearby
        ? [
            { courierName: "⚡ Same-Day Local Delivery (Seller Fleet)", rate: 0, estimatedDeliveryDays: "Today (2 - 4 hrs)", cod: 1 },
            { courierName: "Delhivery Local Express", rate: 35, estimatedDeliveryDays: "1 business day", cod: 1 },
            { courierName: "Blue Dart Surface", rate: 50, estimatedDeliveryDays: "1 - 2 business days", cod: 1 },
          ]
        : [
            { courierName: "Delhivery Surface", rate: 55, estimatedDeliveryDays: isMetro ? "2" : "4", cod: 1 },
            { courierName: "Blue Dart Express", rate: 85, estimatedDeliveryDays: isMetro ? "1" : "3", cod: 1 },
            { courierName: "Ekart Logistics", rate: 49, estimatedDeliveryDays: isMetro ? "3" : "5", cod: 1 },
            { courierName: "DTDC Economy", rate: 50, estimatedDeliveryDays: isMetro ? "3" : "5", cod: 1 },
          ];

      return res.json({
        serviceable: true,
        provider: "self_ship",
        simulated: true,
        isNearby,
        sameDay: isNearby,
        estimatedDays: isNearby ? "⚡ Today (Same-Day Delivery)" : isMetro ? "2 - 3 business days" : "4 - 6 business days",
        availableCouriers: couriers,
        recommendedCourier: couriers[0],
      });
    }

    const result = await shiprocketService.checkServiceability({
      pickupPincode,
      deliveryPincode,
      weightKg,
      cod,
    });

    return res.json({
      serviceable: result.serviceable,
      provider: "shiprocket",
      availableCouriers: result.availableCouriers,
      recommendedCourier: result.recommendedCourier,
    });
  } catch (err: any) {
    console.error("[Shipping] Serviceability check error:", err);
    return res.status(500).json({ error: "Failed to check delivery serviceability", ...(process.env.NODE_ENV !== "production" ? { details: err.message } : {}) });
  }
});

/**
 * POST /api/shipping/orders/:id/book
 * Seller books shipment with Shiprocket and receives AWB code
 */
router.post("/orders/:id/book", requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const orderId = req.params.id;
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        address: true,
        seller: { include: { user: true } },
        items: { include: { product: true } },
        buyer: true,
      },
    });

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    const isAdmin = req.user!.role === "ADMIN" || req.user!.role === "SUPER_ADMIN";
    // Only order seller or admin can book courier
    if (!isAdmin && order.seller.userId !== req.user!.id) {
      return res.status(403).json({ error: "Unauthorized to book shipment for this order" });
    }

    if (!order.address) {
      return res.status(400).json({ error: "Order does not have a valid shipping delivery address." });
    }

    const totalWeightKg = order.items.reduce(
      (sum, item) => sum + (item.product.weightKg || 0.5) * item.quantity,
      0
    );

    const largestItem = order.items
      .map((i) => i.product)
      .sort((a, b) => (b.lengthCm || 0) - (a.lengthCm || 0))[0];

    // Create order in Shiprocket
    const srOrder = await shiprocketService.createOrder({
      orderId: order.id,
      pickupLocation: order.seller.companyName || process.env.SHIPROCKET_PICKUP_LOCATION || "Primary",
      billingCustomerName: order.buyer.name || "Customer",
      billingAddress: order.address.line1,
      billingAddress2: order.address.line2 || "",
      billingCity: order.address.city,
      billingState: order.address.state,
      billingPincode: order.address.pincode,
      billingPhone: order.address.phone,
      billingEmail: order.buyer.email,
      orderItems: order.items.map((i) => ({
        name: i.product.name,
        units: i.quantity,
        sellingPrice: i.price,
      })),
      paymentMethod: order.paymentMethod === "COD" ? "COD" : "Prepaid",
      subTotal: order.totalAmount,
      lengthCm: largestItem?.lengthCm || 15,
      breadthCm: largestItem?.widthCm || 15,
      heightCm: largestItem?.heightCm || 10,
      weightKg: totalWeightKg,
    });

    // Assign AWB
    let awbCode = srOrder.awbCode;
    let courierName = srOrder.courierName || "Shiprocket Courier";

    if (!awbCode && srOrder.shipmentId) {
      try {
        const awbRes = await shiprocketService.assignAWB(srOrder.shipmentId);
        awbCode = awbRes.awbCode;
        courierName = awbRes.courierName;
      } catch (awbErr) {
        console.warn("[Shipping] AWB auto-assignment deferred:", awbErr);
      }
    }

    // Update order with AWB details
    const updated = await prisma.order.update({
      where: { id: order.id },
      data: {
        trackingNumber: awbCode || String(srOrder.shipmentId),
        carrier: courierName,
        shippingProvider: "shiprocket",
        shipmentExternalId: String(srOrder.shipmentId),
        shipmentCreatedAt: new Date(),
        status: order.status === "PLACED" ? "CONFIRMED" : order.status,
      },
    });

    return res.json({
      success: true,
      shipmentId: srOrder.shipmentId,
      awbCode,
      courierName,
      order: updated,
    });
  } catch (err: any) {
    console.error("[Shipping] Booking error:", err);
    return res.status(500).json({ error: "Failed to book shipment with Shiprocket", ...(process.env.NODE_ENV !== "production" ? { details: err.message } : {}) });
  }
});

/**
 * GET /api/shipping/orders/:id/label
 * Retrieve official shipping label PDF or stream standard 4x6" thermal printable PDF
 */
router.get("/orders/:id/label", requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: {
        seller: { include: { user: true } },
        address: true,
        buyer: true,
        items: { include: { product: true } },
      },
    });

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    const isAdmin = req.user!.role === "ADMIN" || req.user!.role === "SUPER_ADMIN";
    if (!isAdmin && order.seller.userId !== req.user!.id) {
      return res.status(403).json({ error: "Unauthorized" });
    }

    const wantsPdfStream = req.query.format === "pdf" || req.query.download === "true";
    const shipmentId = Number(order.shipmentExternalId);

    // If Shiprocket is live and client didn't explicitly request direct stream, return external URL
    if (shipmentId && !wantsPdfStream && process.env.SHIPROCKET_EMAIL) {
      try {
        const labelUrl = await shiprocketService.generateLabel([shipmentId]);
        if (labelUrl) return res.json({ labelUrl });
      } catch (labelErr) {
        console.warn("[Shipping] External label generation fell back to thermal PDF:", labelErr);
      }
    }

    // High-performance direct 4x6" thermal shipping label generator (288 x 432 pt)
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="label-${order.id.slice(-8)}.pdf"`);

    const doc = new PDFDocument({ size: [288, 432], margin: 12 });
    doc.pipe(res);

    const brandName = (process.env.APP_NAME || "BHARATHMART").toUpperCase();

    // Outer border
    doc.lineWidth(1.5).rect(12, 12, 264, 408).stroke();

    // Header strip
    doc.fillColor("#1A3FA0").rect(12, 12, 264, 38).fill();
    doc.fillColor("#FFFFFF").fontSize(13).font("Helvetica-Bold").text(`${brandName} LOGISTICS`, 20, 20);
    doc.fontSize(8.5).font("Helvetica").text(`Courier Partner: ${order.carrier || "Delhivery Surface / Express"}`, 20, 36);

    // Routing Code & Pincode badge
    doc.fillColor("#000000").fontSize(12).font("Helvetica-Bold").text(order.address?.pincode ? `PIN: ${order.address.pincode}` : "STD", 160, 20, { align: "right", width: 108 });

    // AWB Barcode Banner
    doc.moveTo(12, 50).lineTo(276, 50).stroke();
    doc.fillColor("#000000").fontSize(10).font("Helvetica-Bold").text(`AWB / TRACKING: ${order.trackingNumber || ("BM-" + order.id.slice(-10).toUpperCase())}`, 20, 56);
    doc.fontSize(8).font("Helvetica").text(`Order ID: #${order.id.slice(-8)}  |  Date: ${new Date(order.createdAt).toLocaleDateString("en-IN")}`, 20, 70);

    // Pseudo-barcode lines for thermal scanner appearance
    let barX = 20;
    while (barX < 265) {
      const w = ((barX % 3) + 1);
      doc.rect(barX, 84, w, 22).fill("#000000");
      barX += w + 2;
    }

    // Divider
    doc.moveTo(12, 114).lineTo(276, 114).stroke();

    // SHIP TO (Buyer)
    doc.fillColor("#1A3FA0").fontSize(9).font("Helvetica-Bold").text("SHIP TO (CONSIGNEE):", 20, 122);
    doc.fillColor("#000000").fontSize(10).font("Helvetica-Bold").text((order.address as any)?.name || order.buyer.name || "Customer", 20, 134);
    doc.fontSize(8.5).font("Helvetica").text(order.address?.line1 || "Customer Address", 20, 148, { width: 244 });
    if (order.address?.line2) {
      doc.text(order.address.line2, 20, doc.y, { width: 244 });
    }
    doc.text(`${order.address?.city || ""}, ${order.address?.state || ""} - ${order.address?.pincode || ""}`, 20, doc.y);
    doc.fontSize(9).font("Helvetica-Bold").text(`Phone: ${order.address?.phone || order.buyer.phone || "N/A"}`, 20, doc.y + 2);

    // Divider
    doc.moveTo(12, 210).lineTo(276, 210).stroke();

    // RETURN TO / SHIPPER (Seller)
    doc.fillColor("#666666").fontSize(8.5).font("Helvetica-Bold").text("RETURN / SHIPPED FROM:", 20, 218);
    doc.fillColor("#000000").fontSize(9).font("Helvetica-Bold").text(order.seller.companyName, 20, 230);
    doc.fontSize(8).font("Helvetica").text(`${order.seller.city || "Hub"}, ${order.seller.state || ""}`, 20, 243);
    if (order.seller.gstNo) doc.text(`GSTIN: ${order.seller.gstNo}`, 20, 255);

    // Divider
    doc.moveTo(12, 272).lineTo(276, 272).stroke();

    // Order Items Box
    doc.fillColor("#000000").fontSize(8.5).font("Helvetica-Bold").text("PACKAGE CONTENTS:", 20, 280);
    let itemY = 294;
    for (const item of (order.items || []).slice(0, 3)) {
      doc.fontSize(8).font("Helvetica").text(`• ${item.product.name.slice(0, 36)} x${item.quantity}`, 20, itemY);
      itemY += 13;
    }
    if (order.items.length > 3) {
      doc.fontSize(7.5).font("Helvetica-Oblique").text(`+ ${order.items.length - 3} more item(s)...`, 20, itemY);
      itemY += 12;
    }

    // Payment Box at Bottom
    doc.rect(12, 350, 264, 70).stroke();
    const isCod = order.paymentMethod === "COD";
    if (isCod) {
      doc.fillColor("#DC2626").rect(12, 350, 264, 30).fill();
      doc.fillColor("#FFFFFF").fontSize(11).font("Helvetica-Bold").text("CASH ON DELIVERY (COD)", 20, 358);
      doc.fontSize(13).font("Helvetica-Bold").text(`COLLECT: ₹${order.totalAmount.toLocaleString("en-IN")}`, 140, 357, { align: "right", width: 125 });
    } else {
      doc.fillColor("#16A34A").rect(12, 350, 264, 30).fill();
      doc.fillColor("#FFFFFF").fontSize(11).font("Helvetica-Bold").text("PREPAID - DO NOT COLLECT CASH", 20, 358);
      doc.fontSize(12).font("Helvetica-Bold").text(`₹${order.totalAmount.toLocaleString("en-IN")}`, 180, 358, { align: "right", width: 85 });
    }

    doc.fillColor("#000000").fontSize(7.5).font("Helvetica").text(`Handled with automated barcode sorting. For inquiries: ${process.env.SUPPORT_EMAIL || "support@bharathmart.in"}`, 20, 388);
    doc.fontSize(7).font("Helvetica-Oblique").text("Authorized consignor copy. No signature required.", 20, 400);

    doc.end();
  } catch (err: any) {
    console.error("[Shipping] Label generation error:", err);
    return res.status(500).json({ error: "Failed to generate label", ...(process.env.NODE_ENV !== "production" ? { details: err.message } : {}) });
  }
});

/**
 * POST /api/shipping/orders/:id/schedule-pickup
 * Request courier pickup for the shipment
 */
router.post("/orders/:id/schedule-pickup", requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: { seller: true },
    });

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    const isAdmin = req.user!.role === "ADMIN" || req.user!.role === "SUPER_ADMIN";
    if (!isAdmin && order.seller.userId !== req.user!.id) {
      return res.status(403).json({ error: "Unauthorized" });
    }

    const shipmentId = Number(order.shipmentExternalId);
    if (!shipmentId) {
      return res.status(400).json({ error: "Shipment must be booked before scheduling pickup." });
    }

    const pickupDate = req.body.pickupDate; // Optional YYYY-MM-DD
    const result = await shiprocketService.schedulePickup([shipmentId], pickupDate);

    return res.json({ success: true, pickupToken: result.pickupTokenNumber, ...result });
  } catch (err: any) {
    console.error("[Shipping] Pickup scheduling error:", err);
    return res.status(500).json({ error: "Failed to schedule pickup", ...(process.env.NODE_ENV !== "production" ? { details: err.message } : {}) });
  }
});

/**
 * GET /api/shipping/track/:identifier
 * Live checkpoint tracking for buyer or seller
 */
router.get("/track/:identifier", requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const identifier = req.params.identifier;
    if (!process.env.SHIPROCKET_EMAIL || !process.env.SHIPROCKET_PASSWORD) {
      const dbOrder = await prisma.order.findFirst({
        where: { OR: [{ trackingNumber: identifier }, { id: identifier }] },
        select: {
          buyerId: true,
          seller: { select: { userId: true } },
          trackingNumber: true,
          carrier: true,
          status: true,
          confirmedAt: true,
          shippedAt: true,
          outForDeliveryAt: true,
          deliveredAt: true,
        },
      });
      if (dbOrder) {
        const role = req.user!.role;
        const isStaff = ["ADMIN", "SUPER_ADMIN", "LOGISTICS_MANAGER", "WAREHOUSE_MANAGER", "SUPPORT_AGENT", "AGENT"].includes(role);
        if (!isStaff && dbOrder.buyerId !== req.user!.id && dbOrder.seller.userId !== req.user!.id) {
          return res.status(403).json({ error: "Not authorized to track this shipment" });
        }
        const scans = [
          dbOrder.deliveredAt ? { date: dbOrder.deliveredAt.toISOString(), status: "DELIVERED", activity: "Order delivered", location: "Destination" } : null,
          dbOrder.outForDeliveryAt ? { date: dbOrder.outForDeliveryAt.toISOString(), status: "OUT_FOR_DELIVERY", activity: "Out for delivery", location: "Local Hub" } : null,
          dbOrder.shippedAt ? { date: dbOrder.shippedAt.toISOString(), status: "SHIPPED", activity: "Dispatched by seller", location: "Origin" } : null,
          dbOrder.confirmedAt ? { date: dbOrder.confirmedAt.toISOString(), status: "CONFIRMED", activity: "Order confirmed", location: "Seller Facility" } : null,
        ].filter(Boolean);
        return res.json({
          trackingId: dbOrder.trackingNumber || identifier,
          carrier: dbOrder.carrier || "Seller Self-Ship",
          currentStatus: dbOrder.status,
          liveCourierSync: false,
          scans,
        });
      }
      if (process.env.NODE_ENV === "production") {
        return res.status(503).json({
          error: "Live courier tracking unavailable (Shiprocket not configured) and tracking identifier was not found.",
          configured: false,
        });
      }
      return res.json({
        trackingId: identifier,
        carrier: "Sandbox Courier",
        currentStatus: "In Transit (Simulated)",
        simulated: true,
        scans: [
          { date: new Date().toISOString(), status: "In Transit", activity: "Package arrived at regional sorting center (sandbox)", location: "Hub" },
          { date: new Date(Date.now() - 86400000).toISOString(), status: "Picked Up", activity: "Picked up by courier partner (sandbox)", location: "Origin" },
        ],
      });
    }

    const tracking = await shiprocketService.trackShipment(identifier);
    return res.json(tracking);
  } catch (err: any) {
    console.error("[Shipping] Tracking lookup error:", err);
    return res.status(500).json({ error: "Failed to lookup tracking details", ...(process.env.NODE_ENV !== "production" ? { details: err.message } : {}) });
  }
});

/**
 * POST /api/shipping/webhook/shiprocket
 * Shiprocket Webhook: receives real-time tracking updates and auto-advances order state
 */
router.post("/webhook/shiprocket", async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!verifyShiprocketWebhookAuth(req)) {
      return res.status(401).json({ error: "Unauthorized webhook request" });
    }

    const data = shiprocketWebhookSchema.parse(req.body || {});
    const awb = data.awb || data.awb_code;
    const orderId = data.order_id;
    const currentStatus = (data.current_status || data.status || "").toUpperCase();

    if (!awb && !orderId) {
      return res.status(400).json({ error: "Missing awb or order_id" });
    }

    // Locate the matching order in DB
    const order = await prisma.order.findFirst({
      where: {
        OR: [
          ...(awb ? [{ trackingNumber: awb }] : []),
          ...(orderId ? [{ id: orderId }] : []),
        ],
      },
      include: { buyer: true, seller: true },
    });

    if (!order) {
      return res.status(200).json({ received: true, note: "Order not found" });
    }

    const ALLOWED_WEBHOOK_TRANSITIONS: Record<string, string[]> = {
      PLACED: ["CONFIRMED", "SHIPPED", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"],
      CONFIRMED: ["SHIPPED", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"],
      SHIPPED: ["OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"],
      OUT_FOR_DELIVERY: ["DELIVERED", "CANCELLED"],
      DELIVERED: [],
      CANCELLED: [],
    };

    let newStatus: "SHIPPED" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED" | null = null;

    if (currentStatus.includes("PICKED UP") || currentStatus === "IN TRANSIT") {
      newStatus = "SHIPPED";
    } else if (currentStatus.includes("OUT FOR DELIVERY")) {
      newStatus = "OUT_FOR_DELIVERY";
    } else if (currentStatus.includes("DELIVERED")) {
      newStatus = "DELIVERED";
    } else if (currentStatus.includes("CANCELED") || currentStatus.includes("CANCELLED")) {
      newStatus = "CANCELLED";
    }

    const allowedNext = ALLOWED_WEBHOOK_TRANSITIONS[order.status] || [];
    if (newStatus && newStatus !== order.status && allowedNext.includes(newStatus)) {
      const updateData: any = { status: newStatus };
      if (newStatus === "SHIPPED" && !order.shippedAt) updateData.shippedAt = new Date();
      if (newStatus === "OUT_FOR_DELIVERY" && !order.outForDeliveryAt) updateData.outForDeliveryAt = new Date();
      if (newStatus === "DELIVERED") {
        updateData.deliveredAt = new Date();
        if (order.paymentMethod === "COD") {
          updateData.codCollected = true;
          updateData.codCollectedAt = new Date();
        }
      }
      if (newStatus === "CANCELLED") {
        updateData.cancelledAt = new Date();
      }

      await prisma.$transaction(async (tx) => {
        const claimed = await tx.order.updateMany({
          where: { id: order.id, status: order.status },
          data: updateData,
        });
        if (claimed.count > 0 && newStatus === "CANCELLED") {
          const items = await tx.orderItem.findMany({ where: { orderId: order.id } });
          for (const item of items) {
            if (item.offerId) {
              await tx.productOffer.update({ where: { id: item.offerId }, data: { stock: { increment: item.quantity } } });
            } else if (item.variantId) {
              await tx.productVariant.update({ where: { id: item.variantId }, data: { stock: { increment: item.quantity } } });
            } else {
              await tx.product.updateMany({ where: { id: item.productId, stock: { not: null } }, data: { stock: { increment: item.quantity } } });
            }
          }
        }
      });

      if (newStatus === "CANCELLED") {
        await releaseReservationsForOrder(order.id, "SHIPROCKET_CANCELLED").catch(() => undefined);
      }

      notify({
        userId: order.buyerId,
        type: "ORDER_STATUS",
        message: `Your order #${order.id.slice(-8)} status: ${currentStatus}. Courier: ${order.carrier || "Shiprocket"}.`,
        link: `/dashboard/buyer`,
      });

      const frontendBase = (process.env.FRONTEND_URL || "https://bharathmart.in").replace(/\/$/, "");
      sendEmail({
        to: order.buyer.email,
        subject: `Order #${order.id.slice(-8)} Delivery Update: ${newStatus}`,
        text: `Your order #${order.id.slice(-8)} status has updated to: ${currentStatus}.\nCourier: ${order.carrier || "Shiprocket"}\nAWB / Tracking: ${awb || order.trackingNumber}\nTrack online at: ${frontendBase}/track-order?orderId=${order.id}`,
      }).catch((e) => console.warn("[Shipping] Email notification error:", e));
    }

    return res.status(200).json({ success: true });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/shipping/pickup-locations
 * List all pickup warehouses configured in Shiprocket
 */
router.get(
  "/pickup-locations",
  requireAuth,
  requireRole("SELLER", "ADMIN", "SUPER_ADMIN", "LOGISTICS_MANAGER", "WAREHOUSE_MANAGER"),
  async (req: AuthedRequest, res: Response) => {
  try {
    if (!process.env.SHIPROCKET_EMAIL || !process.env.SHIPROCKET_PASSWORD) {
      if (process.env.NODE_ENV === "production") {
        return res.status(503).json({
          error: "Shiprocket credentials are not configured.",
          configured: false,
          pickupLocations: [],
        });
      }
      return res.json({
        simulated: true,
        pickupLocations: [
          { id: 1, pickupLocation: "Primary Warehouse (Dev)", city: "Bengaluru", state: "Karnataka", pinCode: "560001" },
        ],
      });
    }

    const locations = await shiprocketService.getPickupLocations();
    return res.json({ pickupLocations: locations });
  } catch (err: any) {
    console.error("[Shipping] Pickup locations error:", err);
    return res.status(500).json({ error: "Failed to fetch pickup locations", ...(process.env.NODE_ENV !== "production" ? { details: err.message } : {}) });
  }
});

const rtoSchema = z.object({
  rtoStatus: z.enum(["RTO_INITIATED", "RTO_DELIVERED"]),
  rtoReason: z.string().trim().min(2).max(300).default("Undeliverable / Buyer refused shipment"),
});

router.post("/orders/:id/mark-rto", requireAuth, async (req: AuthedRequest, res: Response, next: NextFunction) => {
  try {
    const body = rtoSchema.parse(req.body || {});
    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: { seller: true, items: true },
    });
    if (!order) return res.status(404).json({ error: "Order not found" });

    const isAdmin = req.user!.role === "ADMIN" || req.user!.role === "SUPER_ADMIN";
    if (!isAdmin && order.seller.userId !== req.user!.id) {
      return res.status(403).json({ error: "Unauthorized" });
    }
    if (!["SHIPPED", "OUT_FOR_DELIVERY"].includes(order.status)) {
      return res.status(400).json({ error: `RTO can only be recorded for SHIPPED or OUT_FOR_DELIVERY orders (current: ${order.status})` });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const nextOrder = await tx.order.update({
        where: { id: order.id },
        data: {
          rtoStatus: body.rtoStatus,
          rtoReason: body.rtoReason,
          ...(body.rtoStatus === "RTO_DELIVERED"
            ? {
                status: "CANCELLED",
                cancelledAt: new Date(),
              }
            : {}),
        },
      });

      if (body.rtoStatus === "RTO_DELIVERED") {
        for (const item of order.items) {
          if (item.offerId) {
            await tx.productOffer.update({ where: { id: item.offerId }, data: { stock: { increment: item.quantity } } });
          } else if (item.variantId) {
            await tx.productVariant.update({ where: { id: item.variantId }, data: { stock: { increment: item.quantity } } });
          } else {
            await tx.product.update({ where: { id: item.productId }, data: { stock: { increment: item.quantity } } });
          }
          await tx.stockMovement.create({
            data: {
              sellerId: order.sellerId,
              productId: item.productId,
              variantId: item.variantId,
              changeQty: item.quantity,
              movementType: "RETURN",
              referenceId: order.id,
              note: `RTO Delivered restock: ${body.rtoReason}`,
            },
          });
        }
      }
      return nextOrder;
    });

    if (body.rtoStatus === "RTO_DELIVERED") {
      order.items.forEach((item) => checkBackInStock(item.productId).catch(() => undefined));
    }

    notify({
      userId: order.buyerId,
      type: "ORDER_STATUS",
      message: `Shipment update for order #${order.id.slice(-8)}: ${body.rtoStatus.replace(/_/g, " ")} (${body.rtoReason}).`,
      link: "/dashboard/buyer",
    });

    res.json({ ok: true, order: updated });
  } catch (err) {
    next(err);
  }
});

export default router;

