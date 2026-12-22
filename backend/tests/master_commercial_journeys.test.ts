import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import http from "http";
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma";
import { signAccessToken } from "../src/utils/jwt";
import { errorHandler } from "../src/middleware/errorHandler";
import productRoutes from "../src/routes/product.routes";
import quotationRoutes from "../src/routes/quotation.routes";
import b2bProcurementRoutes from "../src/routes/b2bProcurement.routes";
import servicesRoutes from "../src/routes/services.routes";
import commercialExpansionRoutes from "../src/routes/commercialExpansion.routes";

process.env.DATABASE_URL =
  process.env.DATABASE_URL ||
  "postgresql://bharathmart:bharathmart@127.0.0.1:15432/bharathmart?schema=public";

async function startServer() {
  const app = express();
  app.use(express.json());
  app.use("/api/products", productRoutes);
  app.use("/api/quotations", quotationRoutes);
  app.use("/api/procurement", b2bProcurementRoutes);
  app.use("/api/services", servicesRoutes);
  app.use("/api/commerce", commercialExpansionRoutes);
  app.use(errorHandler);
  return new Promise<{ server: http.Server; baseUrl: string }>((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address() as any;
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}/api` });
    });
  });
}

async function reqJson(baseUrl: string, path: string, opts: { method?: string; token?: string; body?: any } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method || "GET",
    headers: {
      "Content-Type": "application/json",
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

describe("BharathMart Master Commercial Marketplace — Journeys C, D, F, G, H, K, L & B2B/Catalogue", () => {
  let server: http.Server;
  let baseUrl: string;
  const suffix = Date.now().toString(36);

  let adminUser: any;
  let sellerUser: any;
  let sellerProfile: any;
  let buyerUser: any;
  let buyer2User: any;
  let techUser: any;
  let buyerProfile: any;

  let adminToken: string;
  let sellerToken: string;
  let buyerToken: string;
  let buyer2Token: string;
  let techToken: string;

  let prodCategory: any;
  let mainProduct: any;
  let spareProduct: any;
  let buyerAddress: any;
  let serviceCat: any;
  let providerProfile: any;
  let serviceListing: any;
  let technician: any;

  beforeAll(async () => {
    const started = await startServer();
    server = started.server;
    baseUrl = started.baseUrl;

    const hash = await bcrypt.hash("Test@1234", 8);
    adminUser = await prisma.user.create({
      data: { name: "QA Master Admin", email: `mc_admin_${suffix}@bharathmart.test`, passwordHash: hash, role: "SUPER_ADMIN", isVerified: true },
    });
    sellerUser = await prisma.user.create({
      data: { name: "QA Unified Seller", email: `mc_seller_${suffix}@bharathmart.test`, passwordHash: hash, role: "SELLER", isVerified: true },
    });
    sellerProfile = await prisma.sellerProfile.create({
      data: { userId: sellerUser.id, companyName: `Alpha Engineering ${suffix}`, accountType: "B2C", status: "APPROVED", verificationStatus: "VERIFIED", city: "Coimbatore", state: "Tamil Nadu" },
    });
    buyerUser = await prisma.user.create({
      data: { name: "QA Enterprise Buyer", email: `mc_buyer_${suffix}@bharathmart.test`, passwordHash: hash, role: "BUYER", accountType: "B2B", isVerified: true },
    });
    buyer2User = await prisma.user.create({
      data: { name: "QA Competitor Buyer", email: `mc_buyer2_${suffix}@bharathmart.test`, passwordHash: hash, role: "BUYER", isVerified: true },
    });
    techUser = await prisma.user.create({
      data: { name: "QA Field Tech", email: `mc_tech_${suffix}@bharathmart.test`, passwordHash: hash, role: "BUYER", isVerified: true },
    });
    buyerProfile = await prisma.buyerProfile.create({
      data: { userId: buyerUser.id, businessName: `Beta Foods Pvt Ltd ${suffix}`, gstNo: "33ABCDE1234F1Z5", verificationStatus: "PENDING", city: "Chennai", state: "Tamil Nadu" },
    });
    buyerAddress = await prisma.address.create({
      data: { userId: buyerUser.id, label: "Plant 1", line1: "Plot 12 SIDCO", city: "Chennai", state: "Tamil Nadu", pincode: "600001", phone: "9876543210", isDefault: true },
    });

    prodCategory = await prisma.category.create({
      data: { name: `MC Packing ${suffix}`, slug: `mc-packing-${suffix}` },
    });
    await prisma.categoryAttribute.create({
      data: { categoryId: prodCategory.id, key: "voltage", label: "Voltage", dataType: "SELECT", options: ["220V", "415V"], isRequired: true },
    });

    mainProduct = await prisma.product.create({
      data: {
        sellerId: sellerProfile.id,
        categoryId: prodCategory.id,
        name: `VFFS Pouch Machine ${suffix}`,
        description: "Industrial servo pouch packaging machine",
        productType: "MACHINERY",
        modelNumber: "TP-VFFS-900",
        installationAvailable: true,
        priceFixed: 50000,
        stock: 5,
        status: "ACTIVE",
        specs: { voltage: "415V" },
      },
    });
    spareProduct = await prisma.product.create({
      data: {
        sellerId: sellerProfile.id,
        categoryId: prodCategory.id,
        name: `Heating Jaw Kit ${suffix}`,
        description: "Compatible PTFE heating jaw kit",
        productType: "SPARE_PART",
        priceFixed: 1500,
        stock: 10,
        status: "ACTIVE",
      },
    });

    adminToken = signAccessToken({ sub: adminUser.id, role: "SUPER_ADMIN" });
    sellerToken = signAccessToken({ sub: sellerUser.id, role: "SELLER" });
    buyerToken = signAccessToken({ sub: buyerUser.id, role: "BUYER" });
    buyer2Token = signAccessToken({ sub: buyer2User.id, role: "BUYER" });
    techToken = signAccessToken({ sub: techUser.id, role: "BUYER" });
  });

  afterAll(async () => {
    try {
      await prisma.complianceChecklistItem.deleteMany({ where: { ruleRef: { startsWith: "CPR-2027-" } } });
      await prisma.financialLedgerEntry.deleteMany({ where: { entryGroupId: { startsWith: "srv_settle_" } } });
      await prisma.financialLedgerEntry.deleteMany({ where: { buyerId: buyerUser.id } });
      await prisma.serviceReview.deleteMany({ where: { buyerId: buyerUser.id } });
      await prisma.serviceAmcContract.deleteMany({ where: { buyerId: buyerUser.id } });
      await prisma.serviceWorkOrder.deleteMany({ where: { buyerId: buyerUser.id } });
      await prisma.serviceBooking.deleteMany({ where: { buyerId: buyerUser.id } });
      await prisma.sponsoredServiceBoost.deleteMany({ where: { provider: { userId: sellerUser.id } } });
      await prisma.productServiceAddon.deleteMany({ where: { productId: mainProduct.id } });
      await prisma.serviceListing.deleteMany({ where: { provider: { userId: sellerUser.id } } });
      await prisma.technicianProfile.deleteMany({ where: { provider: { userId: sellerUser.id } } });
      await prisma.serviceProviderProfile.deleteMany({ where: { userId: sellerUser.id } });
      if (serviceCat?.id) await prisma.serviceCategory.delete({ where: { id: serviceCat.id } }).catch(() => undefined);
      await prisma.marketplaceTransaction.deleteMany({ where: { buyerId: buyerUser.id } });
      await prisma.orderItem.deleteMany({ where: { order: { buyerId: buyerUser.id } } });
      await prisma.stockReservation.deleteMany({ where: { userId: buyerUser.id } });
      await prisma.order.deleteMany({ where: { buyerId: buyerUser.id } });
      await prisma.savedCart.deleteMany({ where: { userId: buyerUser.id } });
      await prisma.productRelation.deleteMany({ where: { sourceProductId: mainProduct.id } });
      await prisma.businessPaymentTermApproval.deleteMany({ where: { buyerProfileId: buyerProfile.id } });
      await prisma.purchaseOrderShipment.deleteMany({ where: { purchaseOrder: { buyerProfileId: buyerProfile.id } } });
      await prisma.buyerPurchaseOrder.deleteMany({ where: { buyerProfileId: buyerProfile.id } });
      await prisma.commercialEntitlementSubscription.deleteMany({ where: { userId: sellerUser.id } });
      await prisma.quotationRevision.deleteMany({ where: { actorId: { in: [sellerUser.id, buyerUser.id] } } });
      await prisma.quotation.deleteMany({ where: { sellerId: sellerProfile.id } });
      await prisma.inquiry.deleteMany({ where: { buyerId: buyerUser.id } });
      await prisma.product.deleteMany({ where: { id: { in: [mainProduct.id, spareProduct.id] } } });
      await prisma.categoryAttribute.deleteMany({ where: { categoryId: prodCategory.id } });
      await prisma.category.delete({ where: { id: prodCategory.id } }).catch(() => undefined);
      await prisma.notification.deleteMany({ where: { userId: { in: [adminUser.id, sellerUser.id, buyerUser.id, buyer2User.id, techUser.id] } } });
      await prisma.address.deleteMany({ where: { userId: buyerUser.id } });
      await prisma.buyerProfile.deleteMany({ where: { id: buyerProfile.id } });
      await prisma.sellerProfile.deleteMany({ where: { id: sellerProfile.id } });
      await prisma.user.deleteMany({ where: { id: { in: [adminUser.id, sellerUser.id, buyerUser.id, buyer2User.id, techUser.id] } } });
    } finally {
      server?.close();
    }
  });

  it("Journey C & F: Unified Seller Service Provider onboarding, service listing, sponsored disclosure, technician, quotation + 12-state WorkOrder, payment settlement & ServiceReview", async () => {
    // 1. Admin creates configurable ServiceCategory
    const catRes = await reqJson(baseUrl, "/services/admin/categories", {
      method: "POST",
      token: adminToken,
      body: { name: `Machinery Commissioning ${suffix}`, commissionPercent: 12 },
    });
    expect(catRes.status).toBe(201);
    serviceCat = catRes.data;

    // 2. Seller enables Service Providing on the SAME unified Seller account
    const provRes = await reqJson(baseUrl, "/services/providers/me", {
      method: "PUT",
      token: sellerToken,
      body: {
        businessName: `Alpha Field Services ${suffix}`,
        city: "Coimbatore",
        state: "Tamil Nadu",
        experienceYears: 8,
        qualifications: ["ISO 9001 Lead"],
        serviceAreas: ["Coimbatore", "Chennai"],
      },
    });
    expect(provRes.status).toBe(200);
    expect(provRes.data.sellerProfileId).toBe(sellerProfile.id);
    expect(provRes.data.verificationStatus).toBe("VERIFIED"); // inherited verified KYC from SellerProfile
    providerProfile = provRes.data;

    const refreshedSeller = await prisma.sellerProfile.findUnique({ where: { id: sellerProfile.id } });
    expect(refreshedSeller?.isServiceProvider).toBe(true);

    // 3. Create Service Listing + Sponsored Service boost (transparently disclosed)
    const listRes = await reqJson(baseUrl, "/services/listings", {
      method: "POST",
      token: sellerToken,
      body: {
        categoryId: serviceCat.id,
        title: `Turnkey VFFS Commissioning ${suffix}`,
        description: "Full mechanical & PLC installation and calibration",
        scopeOfWork: "Leveling, wiring, 100-pouch FAT signoff",
        pricingModel: "FIXED",
        basePrice: 5000,
        travelCharge: 500,
        warrantyDays: 90,
        serviceAreas: ["Chennai", "Coimbatore"],
      },
    });
    expect(listRes.status).toBe(201);
    serviceListing = listRes.data;

    const boostRes = await reqJson(baseUrl, "/commerce/monetisation/sponsored-services", {
      method: "POST",
      token: sellerToken,
      body: { serviceListingId: serviceListing.id, planType: "SEARCH_TOP", days: 7 },
    });
    expect(boostRes.status).toBe(201);
    expect(boostRes.data.disclosureLabel).toBe("Sponsored Service");

    const pubList = await reqJson(baseUrl, `/services/listings?q=${encodeURIComponent(suffix)}`);
    expect(pubList.status).toBe(200);
    expect(pubList.data[0].isSponsoredDisplay).toBe(true);
    expect(pubList.data[0].disclosureLabel).toBe("Sponsored Service");

    // 4. Add Technician linked to techUser
    const techRes = await reqJson(baseUrl, "/services/technicians", {
      method: "POST",
      token: sellerToken,
      body: { name: "Murugan K", phone: "9876500001", userId: techUser.id, skills: ["Servo", "PLC"], serviceAreas: ["Chennai"] },
    });
    expect(techRes.status).toBe(201);
    technician = techRes.data;

    // 5. Buyer books Service -> Provider sends Quotation + Revision -> Buyer accepts
    const bookRes = await reqJson(baseUrl, "/services/bookings", {
      method: "POST",
      token: buyerToken,
      body: {
        serviceListingId: serviceListing.id,
        bookingType: "QUOTE_REQUEST",
        preferredDate: new Date(Date.now() + 2 * 86400000).toISOString(),
        serviceAddress: { street: "Plot 12 SIDCO", city: "Chennai", state: "Tamil Nadu", pincode: "600001" },
      },
    });
    expect(bookRes.status).toBe(201);
    const bookingId = bookRes.data.booking.id;
    const workOrderId = bookRes.data.workOrder.id;

    // Cross-account RBAC negative test (Journey L): buyer2 cannot view or mutate buyer's work order
    const idorWo = await reqJson(baseUrl, `/services/work-orders/${workOrderId}`, { token: buyer2Token });
    expect(idorWo.status).toBe(403);

    const quoteRes = await reqJson(baseUrl, `/services/bookings/${bookingId}/quotations`, {
      method: "POST",
      token: sellerToken,
      body: { labourCost: 4000, materialCost: 1000, travelCost: 500, inspectionCost: 0, taxRatePercent: 18, note: "Initial estimate" },
    });
    expect(quoteRes.status).toBe(201);
    const quoteId = quoteRes.data.id;

    const revRes = await reqJson(baseUrl, `/services/quotations/${quoteId}/revise`, {
      method: "POST",
      token: sellerToken,
      body: { labourCost: 3500, materialCost: 1000, travelCost: 500, inspectionCost: 0, taxRatePercent: 18, note: "Revised loyalty discount" },
    });
    expect(revRes.status).toBe(200);
    expect(revRes.data.versionNumber).toBe(2);
    expect(revRes.data.totalAmount).toBe(5900);

    const accRes = await reqJson(baseUrl, `/services/quotations/${quoteId}/respond`, {
      method: "POST",
      token: buyerToken,
      body: { action: "ACCEPT", note: "Approved v2" },
    });
    expect(accRes.status).toBe(200);
    expect(accRes.data.status).toBe("ACCEPTED");

    // 6. Full Work Order lifecycle + invalid transition check + technician self-scope
    const badJump = await reqJson(baseUrl, `/services/work-orders/${workOrderId}/status`, {
      method: "PATCH",
      token: sellerToken,
      body: { status: "SETTLED" },
    });
    expect(badJump.status).toBe(400);

    expect((await reqJson(baseUrl, `/services/work-orders/${workOrderId}/status`, { method: "PATCH", token: sellerToken, body: { status: "SCHEDULED" } })).status).toBe(200);
    expect((await reqJson(baseUrl, `/services/work-orders/${workOrderId}/status`, { method: "PATCH", token: sellerToken, body: { status: "ASSIGNED", technicianId: technician.id } })).status).toBe(200);

    // Technician sees assigned job cleanly
    const techJobs = await reqJson(baseUrl, "/services/technician/work-orders", { token: techToken });
    expect(techJobs.status).toBe(200);
    expect(techJobs.data.some((w: any) => w.id === workOrderId)).toBe(true);

    // Technician executes IN_PROGRESS -> ON_HOLD -> IN_PROGRESS -> COMPLETED
    expect((await reqJson(baseUrl, `/services/work-orders/${workOrderId}/status`, { method: "PATCH", token: techToken, body: { status: "IN_PROGRESS", beforePhotos: ["/uploads/before.jpg"] } })).status).toBe(200);
    expect((await reqJson(baseUrl, `/services/work-orders/${workOrderId}/status`, { method: "PATCH", token: techToken, body: { status: "ON_HOLD", workNotes: "Waiting for 3-phase power lock" } })).status).toBe(200);
    expect((await reqJson(baseUrl, `/services/work-orders/${workOrderId}/status`, { method: "PATCH", token: techToken, body: { status: "IN_PROGRESS" } })).status).toBe(200);
    expect((await reqJson(baseUrl, `/services/work-orders/${workOrderId}/status`, { method: "PATCH", token: techToken, body: { status: "COMPLETED", labourHours: 4.5, completionReport: "Tested at 100 PPM cleanly", afterPhotos: ["/uploads/after.jpg"] } })).status).toBe(200);

    // Provider cannot approve CUSTOMER_APPROVED; strictly buyer must approve
    const illegalCustApprove = await reqJson(baseUrl, `/services/work-orders/${workOrderId}/status`, {
      method: "PATCH",
      token: sellerToken,
      body: { status: "CUSTOMER_APPROVED" },
    });
    expect(illegalCustApprove.status).toBe(403);

    expect((await reqJson(baseUrl, `/services/work-orders/${workOrderId}/status`, { method: "PATCH", token: buyerToken, body: { status: "CUSTOMER_APPROVED", customerSignoffName: "Plant Head" } })).status).toBe(200);

    // Direct gateway settlement + Commission + Ledger
    const payRes = await reqJson(baseUrl, `/services/work-orders/${workOrderId}/pay`, { method: "POST", token: buyerToken, body: { action: "INITIATE" } });
    expect(payRes.status).toBe(200);
    expect(payRes.data.status).toBe("PAID");

    const settleRes = await reqJson(baseUrl, `/services/work-orders/${workOrderId}/status`, {
      method: "PATCH",
      token: sellerToken,
      body: { status: "SETTLED" },
    });
    expect(settleRes.status).toBe(200);
    expect(settleRes.data.commissionAmount).toBe(708); // 12% of 5900
    expect(settleRes.data.providerPayoutAmount).toBe(5192);
    expect(settleRes.data.invoiceNumber).toMatch(/^SRV-INV-/);

    // Separate ServiceReview updates provider rating
    const revPost = await reqJson(baseUrl, `/services/work-orders/${workOrderId}/review`, {
      method: "POST",
      token: buyerToken,
      body: { workQuality: 5, punctuality: 4, professionalism: 5, communication: 5, valueForMoney: 5, comment: "Prompt PLC tuning" },
    });
    expect(revPost.status).toBe(201);
    expect(revPost.data.overallRating).toBe(4.8);

    // AMC contract + visit log
    const amcRes = await reqJson(baseUrl, "/services/amc-contracts", {
      method: "POST",
      token: buyerToken,
      body: { providerId: providerProfile.id, serviceListingId: serviceListing.id, linkedProductId: mainProduct.id, frequency: "QUARTERLY", contractValue: 24000 },
    });
    expect(amcRes.status).toBe(201);
    const amcPatch = await reqJson(baseUrl, `/services/amc-contracts/${amcRes.data.id}`, {
      method: "PATCH",
      token: sellerToken,
      body: { action: "LOG_VISIT", note: "Q1 alignment complete" },
    });
    expect(amcPatch.status).toBe(200);
  });

  it("Journey D & Unified Catalogue: Ecosystem relations, CategoryAttribute validation, SavedCart, and Unified Product + Linked Installation Checkout", async () => {
    // 1. Validate category attributes dynamically
    const validSpecs = await reqJson(baseUrl, `/commerce/products/${mainProduct.id}/validate-specs`, {
      method: "POST",
      token: sellerToken,
      body: { specs: { voltage: "415V" } },
    });
    expect(validSpecs.status).toBe(200);
    expect(validSpecs.data.valid).toBe(true);

    const invalidSpecs = await reqJson(baseUrl, `/commerce/products/${mainProduct.id}/validate-specs`, {
      method: "POST",
      token: sellerToken,
      body: { specs: { voltage: "999V" } },
    });
    expect(invalidSpecs.status).toBe(200);
    expect(invalidSpecs.data.valid).toBe(false);

    // 2. Link compatible spare part + link service add-on (dark-pattern: isDefaultChecked stays false)
    const relRes = await reqJson(baseUrl, `/commerce/products/${mainProduct.id}/relations`, {
      method: "POST",
      token: sellerToken,
      body: { relatedProductId: spareProduct.id, relationType: "COMPATIBLE_SPARE", compatibilityNote: "Fits TP-VFFS-900" },
    });
    expect(relRes.status).toBe(201);

    const addonRes = await reqJson(baseUrl, `/commerce/products/${mainProduct.id}/service-addons`, {
      method: "POST",
      token: sellerToken,
      body: { serviceListingId: serviceListing.id, addonType: "INSTALLATION", bundlePriceInr: 4500 },
    });
    expect(addonRes.status).toBe(201);
    expect(addonRes.data.isDefaultChecked).toBe(false);

    const ecoRes = await reqJson(baseUrl, `/commerce/products/${mainProduct.id}/ecosystem`);
    expect(ecoRes.status).toBe(200);
    expect(ecoRes.data.compatibleSpares.length).toBe(1);
    expect(ecoRes.data.serviceAddons.length).toBe(1);

    // 3. Saved Cart save & restore
    const scRes = await reqJson(baseUrl, "/commerce/saved-carts", {
      method: "POST",
      token: buyerToken,
      body: { name: "Machine + Spares Template", items: [{ productId: mainProduct.id, quantity: 1 }] },
    });
    expect(scRes.status).toBe(201);

    // 4. Unified Product + Service Checkout creates Order (stock 5->4) + linked ServiceBooking/WorkOrder under common MarketplaceTransaction
    const chkRes = await reqJson(baseUrl, "/commerce/unified-checkout", {
      method: "POST",
      token: buyerToken,
      body: {
        addressId: buyerAddress.id,
        paymentMethod: "ONLINE",
        items: [
          { productId: mainProduct.id, quantity: 1 },
          { productId: spareProduct.id, quantity: 2 },
        ],
        serviceAddons: [
          {
            serviceListingId: serviceListing.id,
            linkedProductId: mainProduct.id,
            addonType: "INSTALLATION",
            preferredDate: new Date(Date.now() + 5 * 86400000).toISOString(),
          },
        ],
      },
    });
    expect(chkRes.status).toBe(201);
    expect(chkRes.data.transaction.transactionKind).toBe("HYBRID_PRODUCT_SERVICE");
    expect(chkRes.data.transaction.productTotal).toBe(53000);
    expect(chkRes.data.transaction.serviceTotal).toBe(4500);
    expect(chkRes.data.transaction.grandTotal).toBe(57500);
    expect(chkRes.data.orders.length).toBe(1);
    expect(chkRes.data.serviceBookings.length).toBe(1);
    expect(chkRes.data.serviceBookings[0].booking.linkedOrderId).toBe(chkRes.data.orders[0].id);

    const updatedMain = await prisma.product.findUnique({ where: { id: mainProduct.id } });
    expect(updatedMain?.stock).toBe(4);

    // Booking Reschedule & Cancellation (Journey K)
    const linkedBookingId = chkRes.data.serviceBookings[0].booking.id;
    const resched = await reqJson(baseUrl, `/services/bookings/${linkedBookingId}/reschedule`, {
      method: "PATCH",
      token: buyerToken,
      body: { preferredDate: new Date(Date.now() + 6 * 86400000).toISOString(), timeSlot: "02:00 PM - 05:00 PM" },
    });
    expect(resched.status).toBe(200);
    expect(resched.data.status).toBe("RESCHEDULED");

    const cancelBook = await reqJson(baseUrl, `/services/bookings/${linkedBookingId}/cancel`, {
      method: "POST",
      token: buyerToken,
      body: { reason: "Site power readiness delayed" },
    });
    expect(cancelBook.status).toBe(200);
    expect(cancelBook.data.status).toBe("CANCELLED");
  });

  it("Journey B, G, H, I, L: B2B Payment Terms Gating, Quotation Revisions, PO Supplier Fulfillment, Unified Search, Monetisation, Consolidated BI & 2027 Compliance", async () => {
    // 1. Business Payment Terms strictly blocked while BuyerProfile is PENDING verification
    const termBlocked = await reqJson(baseUrl, "/commerce/b2b/payment-terms/approve", {
      method: "POST",
      token: sellerToken,
      body: { buyerProfileId: buyerProfile.id, sellerId: sellerProfile.id, approvedTerms: ["ADVANCE", "APPROVED_CREDIT"], netDays: 30 },
    });
    expect(termBlocked.status).toBe(400);

    // Verify buyer business profile -> now Payment Term approval succeeds cleanly
    await prisma.buyerProfile.update({ where: { id: buyerProfile.id }, data: { verificationStatus: "VERIFIED" } });
    const termOk = await reqJson(baseUrl, "/commerce/b2b/payment-terms/approve", {
      method: "POST",
      token: sellerToken,
      body: { buyerProfileId: buyerProfile.id, sellerId: sellerProfile.id, approvedTerms: ["ADVANCE", "APPROVED_CREDIT"], creditLimitInr: 200000, netDays: 30 },
    });
    expect(termOk.status).toBe(200);
    expect(termOk.data.status).toBe("APPROVED");

    // 2. B2B Inquiry -> Quotation -> Revision -> Comparison Matrix -> Buyer PO -> Supplier Accept -> Partial Shipment -> Invoice Reconcile
    const inq = await prisma.inquiry.create({
      data: { productId: mainProduct.id, buyerId: buyerUser.id, sellerId: sellerProfile.id, name: buyerUser.name, phone: "9876543210", message: "Need 2 VFFS lines" },
    });
    const quot = await prisma.quotation.create({
      data: {
        inquiryId: inq.id,
        sellerId: sellerProfile.id,
        unitPrice: 48000,
        moq: 2,
        deliveryTimeDays: 14,
        validUntil: new Date(Date.now() + 10 * 86400000),
        proposedBy: "SELLER",
        proposedByUserId: sellerUser.id,
      },
    });
    const qRev = await reqJson(baseUrl, `/commerce/b2b/quotations/${quot.id}/revise`, {
      method: "POST",
      token: buyerToken,
      body: { unitPrice: 46500, paymentTerms: "APPROVED_CREDIT", note: "Target counter price" },
    });
    expect(qRev.status).toBe(200);
    expect(qRev.data.quotation.versionNumber).toBe(2);

    const matrix = await reqJson(baseUrl, `/commerce/b2b/quotations/${quot.id}/comparison-matrix`, { token: buyerToken });
    expect(matrix.status).toBe(200);
    expect(matrix.data[0].unitPrice).toBe(46500);

    const po = await prisma.buyerPurchaseOrder.create({
      data: {
        poNumber: `PO-${suffix}`,
        buyerProfileId: buyerProfile.id,
        sellerId: sellerProfile.id,
        createdByUserId: buyerUser.id,
        shippingAddress: "Plot 12 SIDCO, Chennai",
        subtotalInr: 93000,
        gstAmountInr: 16740,
        totalAmountInr: 109740,
        status: "ISSUED",
        items: { create: [{ productId: mainProduct.id, itemName: mainProduct.name, quantity: 2, unitPriceInr: 46500, lineTotalInr: 93000 }] },
      },
    });
    const poAccept = await reqJson(baseUrl, `/commerce/b2b/purchase-orders/${po.id}/supplier-respond`, {
      method: "POST",
      token: sellerToken,
      body: { action: "ACCEPT" },
    });
    expect(poAccept.status).toBe(200);
    expect(poAccept.data.supplierStatus).toBe("ACCEPTED");

    const poShip = await reqJson(baseUrl, `/commerce/b2b/purchase-orders/${po.id}/shipments`, {
      method: "POST",
      token: sellerToken,
      body: { carrier: "BlueDart Freight", trackingNumber: `BD-${suffix}`, shippedQty: 1, invoiceNumber: `INV-P1-${suffix}` },
    });
    expect(poShip.status).toBe(201);
    expect(poShip.data.purchaseOrder.status).toBe("PARTIALLY_FULFILLED");

    const poReconcile = await reqJson(baseUrl, `/commerce/b2b/purchase-orders/${po.id}/reconcile-invoice`, {
      method: "POST",
      token: buyerToken,
      body: { invoiceNumber: `INV-P1-${suffix}` },
    });
    expect(poReconcile.status).toBe(200);
    expect(poReconcile.data.invoiceReconciled).toBe(true);

    // 3. Monetisation: Service Provider Plan Subscribe + Cancel Grace Period
    const subRes = await reqJson(baseUrl, "/commerce/monetisation/subscriptions/subscribe", {
      method: "POST",
      token: sellerToken,
      body: { targetRole: "SERVICE_PROVIDER", planCode: "PROVIDER_PROFESSIONAL" },
    });
    expect(subRes.status).toBe(200);
    expect(subRes.data.invoiceNumber).toMatch(/^SUB-INV-/);

    const cancelSub = await reqJson(baseUrl, "/commerce/monetisation/subscriptions/cancel", {
      method: "POST",
      token: sellerToken,
      body: { targetRole: "SERVICE_PROVIDER" },
    });
    expect(cancelSub.status).toBe(200);
    expect(cancelSub.data.status).toBe("GRACE_PERIOD");

    // 4. Unified Search Intent + Consolidated BI + E-Commerce 2027 Compliance Checklist + Negative Admin RBAC
    const unifiedSearch = await reqJson(baseUrl, `/commerce/search/unified?q=${encodeURIComponent(`commissioning ${suffix}`)}`);
    expect(unifiedSearch.status).toBe(200);
    expect(unifiedSearch.data.detectedIntent).toBe("SERVICE");
    expect(unifiedSearch.data.services.length).toBeGreaterThanOrEqual(1);

    const biForbidden = await reqJson(baseUrl, "/commerce/analytics/consolidated", { token: buyerToken });
    expect(biForbidden.status).toBe(403);

    const biRes = await reqJson(baseUrl, "/commerce/analytics/consolidated", { token: adminToken });
    expect(biRes.status).toBe(200);
    expect(biRes.data.services.completedWorkOrders).toBeGreaterThanOrEqual(1);

    const compRes = await reqJson(baseUrl, "/commerce/compliance/ecommerce-2027", { token: adminToken });
    expect(compRes.status).toBe(200);
    expect(compRes.data.totalItems).toBeGreaterThanOrEqual(6);

    const compPatch = await reqJson(baseUrl, "/commerce/compliance/ecommerce-2027/CPR-2027-DARK-PATTERNS", {
      method: "PATCH",
      token: adminToken,
      body: { legalCounselStatus: "APPROVED", reviewerNote: "Verified unchecked add-ons" },
    });
    expect(compPatch.status).toBe(200);
    expect(compPatch.data.legalCounselStatus).toBe("APPROVED");

    const slaSweep = await reqJson(baseUrl, "/services/admin/sla-sweep", { method: "POST", token: adminToken });
    expect(slaSweep.status).toBe(200);
  });
});
