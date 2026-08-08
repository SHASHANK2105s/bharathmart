import "dotenv/config";
import bcrypt from "bcryptjs";
import { prisma } from "./lib/prisma";

async function main() {
  console.log("Seeding BharathMart...");

  // --- Categories ---
  const electronics = await prisma.category.upsert({
    where: { slug: "electronics" },
    update: {},
    create: { name: "Electronics & Electricals", slug: "electronics", icon: "cpu" },
  });
  const textiles = await prisma.category.upsert({
    where: { slug: "textiles" },
    update: {},
    create: { name: "Textiles & Fabrics", slug: "textiles", icon: "shirt" },
  });
  const machinery = await prisma.category.upsert({
    where: { slug: "machinery" },
    update: {},
    create: { name: "Industrial Machinery", slug: "machinery", icon: "cog" },
  });
  await prisma.category.upsert({
    where: { slug: "electronics-cables" },
    update: {},
    create: { name: "Cables & Wires", slug: "electronics-cables", icon: "cable", parentId: electronics.id },
  });
  await prisma.category.upsert({
    where: { slug: "textiles-cotton" },
    update: {},
    create: { name: "Cotton Fabrics", slug: "textiles-cotton", icon: "layers", parentId: textiles.id },
  });

  // --- Admin ---
  await prisma.user.upsert({
    where: { email: "admin@bharathmart.local" },
    update: {},
    create: {
      name: "Platform Admin",
      email: "admin@bharathmart.local",
      passwordHash: await bcrypt.hash("Admin@123", 10),
      role: "ADMIN",
      isVerified: true,
    },
  });

  // --- Sample seller ---
  const sellerUser = await prisma.user.upsert({
    where: { email: "seller@bharathmart.local" },
    update: {},
    create: {
      name: "Ramesh Traders",
      email: "seller@bharathmart.local",
      passwordHash: await bcrypt.hash("Seller@123", 10),
      role: "SELLER",
      isVerified: true,
    },
  });

  const sellerProfile = await prisma.sellerProfile.upsert({
    where: { userId: sellerUser.id },
    update: {},
    create: {
      userId: sellerUser.id,
      companyName: "Ramesh Traders Pvt. Ltd.",
      gstNo: "29ABCDE1234F1Z5",
      city: "Bengaluru",
      state: "Karnataka",
      aboutUs: "Leading manufacturer of industrial cables and electrical components since 1998.",
      yearsInBusiness: 26,
      membershipTier: "GOLD",
      status: "APPROVED",
      rating: 4.4,
    },
  });

  const product1 = await prisma.product.upsert({
    where: { id: "seed-product-1" },
    update: {},
    create: {
      id: "seed-product-1",
      sellerId: sellerProfile.id,
      name: "Copper Armoured Power Cable",
      description: "High-durability copper armoured cable suitable for industrial and commercial wiring.",
      categoryId: electronics.id,
      priceMin: 120,
      priceMax: 340,
      moq: 500,
      images: [],
      specs: { material: "Copper", insulation: "PVC", voltage: "1.1kV" },
      status: "ACTIVE",
      views: 340,
    },
  });

  const product2 = await prisma.product.upsert({
    where: { id: "seed-product-2" },
    update: {},
    create: {
      id: "seed-product-2",
      sellerId: sellerProfile.id,
      name: "Industrial Cotton Canvas Roll",
      description: "Heavy-duty cotton canvas fabric rolls, ideal for tarpaulin and bag manufacturing.",
      categoryId: textiles.id,
      priceMin: 80,
      priceMax: 150,
      moq: 100,
      images: [],
      specs: { width: "60 inch", gsm: "400" },
      status: "ACTIVE",
      views: 212,
    },
  });

  // --- Sample buyer + inquiries (mix of statuses so the lead funnel / response rate aren't zero) ---
  const buyerUser = await prisma.user.upsert({
    where: { email: "buyer@bharathmart.local" },
    update: {},
    create: {
      name: "Anita Deshmukh",
      email: "buyer@bharathmart.local",
      passwordHash: await bcrypt.hash("Buyer@123", 10),
      role: "BUYER",
      isVerified: true,
    },
  });

  const inquiryStatuses: Array<"NEW" | "RESPONDED" | "CLOSED"> = ["NEW", "RESPONDED", "RESPONDED", "CLOSED", "CLOSED", "NEW", "RESPONDED"];
  for (let i = 0; i < inquiryStatuses.length; i++) {
    await prisma.inquiry.upsert({
      where: { id: `seed-inquiry-${i + 1}` },
      update: {},
      create: {
        id: `seed-inquiry-${i + 1}`,
        buyerId: buyerUser.id,
        sellerId: sellerProfile.id,
        productId: i % 2 === 0 ? product1.id : product2.id,
        name: buyerUser.name,
        phone: "9876543210",
        message: "Please share your best price and lead time for a bulk order.",
        status: inquiryStatuses[i],
        createdAt: new Date(Date.now() - i * 1000 * 60 * 60 * 24),
      },
    });
  }

  // --- Sample reviews ---
  await prisma.review.upsert({
    where: { id: "seed-review-1" },
    update: {},
    create: {
      id: "seed-review-1",
      sellerId: sellerProfile.id,
      buyerId: buyerUser.id,
      rating: 5,
      comment: "Quality matched the spec sheet exactly and dispatch was quick.",
    },
  });
  await prisma.review.upsert({
    where: { id: "seed-review-2" },
    update: {},
    create: {
      id: "seed-review-2",
      sellerId: sellerProfile.id,
      buyerId: buyerUser.id,
      rating: 4,
      comment: "Good product overall, packaging could be sturdier for long-distance transport.",
    },
  });
  const ratingAgg = await prisma.review.aggregate({ where: { sellerId: sellerProfile.id }, _avg: { rating: true } });
  await prisma.sellerProfile.update({
    where: { id: sellerProfile.id },
    data: { rating: Math.round((ratingAgg._avg.rating ?? 0) * 10) / 10 },
  });

  // --- Subscription matching the seeded GOLD membership tier ---
  await prisma.subscription.upsert({
    where: { sellerId: sellerProfile.id },
    update: {},
    create: { sellerId: sellerProfile.id, plan: "GOLD", paymentStatus: "ACTIVE" },
  });

  // --- Historical profile views over the last 14 days, so the analytics trend isn't empty ---
  await prisma.profileView.deleteMany({ where: { sellerId: sellerProfile.id } });
  const dailyViewCounts = [12, 15, 9, 18, 16, 21, 23, 19, 25, 28, 24, 30, 33, 35];
  for (let i = 0; i < dailyViewCounts.length; i++) {
    const dayOffset = dailyViewCounts.length - 1 - i;
    const rows = Array.from({ length: dailyViewCounts[i] }, () => ({
      sellerId: sellerProfile.id,
      createdAt: new Date(Date.now() - dayOffset * 1000 * 60 * 60 * 24),
    }));
    await prisma.profileView.createMany({ data: rows });
  }

  console.log("Seed complete. Admin login: admin@bharathmart.local / Admin@123");
  console.log("Seller login: seller@bharathmart.local / Seller@123");
  console.log("Buyer login: buyer@bharathmart.local / Buyer@123");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
