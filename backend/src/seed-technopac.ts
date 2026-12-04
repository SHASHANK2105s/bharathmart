import "dotenv/config";
import bcrypt from "bcryptjs";
import { prisma } from "./lib/prisma";
import productsData from "./data/technopac-products.json";

export async function seedTechnopac(force = false) {
  if (!force) {
    const existingCount = await prisma.product.count({
      where: { brand: "Technopac Automation" },
    });
    if (existingCount >= 100) {
      console.log(`Technopac catalog already seeded (${existingCount} machines present). Startup auto-sync skipped for efficiency.`);
      return;
    }
  }

  console.log("Seeding all 12 Technopac Categories & 320+ Machinery models from www.technopac.net into TechnoMart...");

  // 1. Ensure Top-Level Parent Categories exist
  const machineryParent = await prisma.category.upsert({
    where: { slug: "machinery" },
    update: {
      name: "Industrial Machinery",
      icon: "cog",
      imageUrl: "/media/categories/machinery.jpg",
    },
    create: {
      name: "Industrial Machinery",
      slug: "machinery",
      icon: "cog",
      imageUrl: "/media/categories/machinery.jpg",
    },
  });

  const categories = [
    { name: "Processing Machines", slug: "processing-machines", icon: "cog", imageUrl: "/media/categories/machinery.jpg" },
    { name: "Filling Machines", slug: "filling-machines", icon: "layers", imageUrl: "/media/categories/packaging.jpg" },
    { name: "Packing Machines", slug: "packing-machines", icon: "package", imageUrl: "/media/categories/packaging.jpg" },
    { name: "Secondary Packaging", slug: "secondary-packaging-machines", icon: "truck", imageUrl: "/media/categories/mechanical-parts.jpg" },
    { name: "Industrial Conveyors", slug: "conveyors", icon: "trending-up", imageUrl: "/media/categories/mechanical-parts.jpg" },
    { name: "Bagging Machines", slug: "bagging-mc", icon: "package", imageUrl: "/media/categories/agriculture.jpg" },
    { name: "Special Purpose Machines & Robotics", slug: "special-purpose-machines", icon: "cpu", imageUrl: "/media/categories/machinery.jpg" },
    { name: "Industrial Projects", slug: "industrial-projects", icon: "briefcase", imageUrl: "/media/categories/machinery.jpg" },
    { name: "Design Solutions", slug: "design-solutions", icon: "compass", imageUrl: "/media/categories/machinery.jpg" },
    { name: "Turnkey Projects", slug: "turnkey", icon: "check-circle", imageUrl: "/media/categories/machinery.jpg" },
    { name: "Inspection & Quality Control", slug: "inspection-qc", icon: "shield-check", imageUrl: "/media/categories/lab-instruments.jpg" },
    { name: "Industrial Machines", slug: "industrial-machine", icon: "tool", imageUrl: "/media/categories/machinery.jpg" },
  ];

  const categoryMap = new Map<string, string>();
  for (const cat of categories) {
    const upserted = await prisma.category.upsert({
      where: { slug: cat.slug },
      update: { name: cat.name, icon: cat.icon, imageUrl: cat.imageUrl, parentId: machineryParent.id },
      create: { name: cat.name, slug: cat.slug, icon: cat.icon, imageUrl: cat.imageUrl, parentId: machineryParent.id },
    });
    categoryMap.set(cat.slug, upserted.id);
  }

  // 2. Technopac Seller Account
  const sellerUser = await prisma.user.upsert({
    where: { email: "technopac@technomart.in" },
    update: {
      name: "Technopac Automation Coimbatore",
      phone: "9843262378",
      role: "SELLER",
      isVerified: true,
    },
    create: {
      name: "Technopac Automation Coimbatore",
      email: "technopac@technomart.in",
      passwordHash: await bcrypt.hash("Technopac@2026!", 10),
      phone: "9843262378",
      role: "SELLER",
      isVerified: true,
    },
  });

  const sellerProfile = await prisma.sellerProfile.upsert({
    where: { userId: sellerUser.id },
    update: {
      companyName: "Technopac Automation",
      city: "Coimbatore",
      state: "Tamil Nadu",
      address: "Sf. No. 10/2B, V.K.V Kumaraguru Nagar, Saravanampatti Post, Coimbatore - 641035",
      accountType: "B2B",
      gstNo: "33AABCT9843F1Z8",
      gstinStatus: "VERIFIED",
      gstinLegalName: "TECHNOPAC AUTOMATION PRIVATE LIMITED",
      gstinTradeName: "Technopac Automation",
      gstinRegisteredState: "Tamil Nadu",
      iecCode: "3310023780",
      aboutUs: "Leading manufacturer of automated industrial packaging, powder processing, and turnkey packaging lines with 25+ years of engineering excellence. ISO 9001:2015 and CE certified.",
      yearsInBusiness: 25,
      membershipTier: "PLATINUM",
      trustBadgeTier: "TRUSTSEAL",
      status: "APPROVED",
      rating: 4.9,
    },
    create: {
      userId: sellerUser.id,
      companyName: "Technopac Automation",
      city: "Coimbatore",
      state: "Tamil Nadu",
      address: "Sf. No. 10/2B, V.K.V Kumaraguru Nagar, Saravanampatti Post, Coimbatore - 641035",
      accountType: "B2B",
      gstNo: "33AABCT9843F1Z8",
      gstinStatus: "VERIFIED",
      gstinLegalName: "TECHNOPAC AUTOMATION PRIVATE LIMITED",
      gstinTradeName: "Technopac Automation",
      gstinRegisteredState: "Tamil Nadu",
      iecCode: "3310023780",
      aboutUs: "Leading manufacturer of automated industrial packaging, powder processing, and turnkey packaging lines with 25+ years of engineering excellence. ISO 9001:2015 and CE certified.",
      yearsInBusiness: 25,
      membershipTier: "PLATINUM",
      trustBadgeTier: "TRUSTSEAL",
      status: "APPROVED",
      rating: 4.9,
    },
  });

  // 3. Upsert all Technopac Machinery Models
  console.log(`Upserting ${productsData.length} Technopac machines...`);
  let count = 0;
  for (const prod of productsData) {
    let categoryId = categoryMap.get(prod.categorySlug);
    if (!categoryId) {
      categoryId = categoryMap.get("processing-machines") || machineryParent.id;
    }

    await prisma.product.upsert({
      where: { id: prod.id },
      update: {
        name: prod.name,
        description: prod.description,
        categoryId: categoryId,
        sellerId: sellerProfile.id,
        priceMin: prod.priceMin,
        priceMax: prod.priceMax,
        moq: prod.moq,
        priceSlabs: prod.priceSlabs,
        images: prod.images,
        hsnCode: prod.hsnCode,
        gstRatePercent: prod.gstRatePercent,
        brand: prod.brand,
        specs: prod.specs,
        status: "ACTIVE",
      },
      create: {
        id: prod.id,
        name: prod.name,
        description: prod.description,
        categoryId: categoryId,
        sellerId: sellerProfile.id,
        priceMin: prod.priceMin,
        priceMax: prod.priceMax,
        moq: prod.moq,
        priceSlabs: prod.priceSlabs,
        images: prod.images,
        hsnCode: prod.hsnCode,
        gstRatePercent: prod.gstRatePercent,
        brand: prod.brand,
        specs: prod.specs,
        status: "ACTIVE",
      },
    });
    count++;
  }

  console.log(`Successfully seeded ${count} Technopac machines and 12 categories into TechnoMart!`);
}

if (require.main === module) {
  seedTechnopac()
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
