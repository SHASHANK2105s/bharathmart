import "dotenv/config";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { prisma } from "./lib/prisma";

async function main() {
  console.log("Seeding BharathMart...");

  // --- Categories ---
  // A broad, IndiaMart-style category tree so buyers have real options to pick from
  // when posting a requirement (and sellers have real categories to list under).
  type CategorySeed = { name: string; slug: string; icon: string; children?: { name: string; slug: string; icon: string }[] };

  // Real category tile images for the "Explore by Industry" rows — a
  // custom-generated, single-style set (flat-lay product photography,
  // solid pastel background, no text/people) covering all 38 top-level
  // industries, replacing the earlier mixed-source Unsplash lookup (which
  // looked inconsistent tile-to-tile since each photo had its own real-world
  // lighting/background). Files live in frontend/public/media/categories/,
  // one per top-level slug, and are served by the frontend's own static
  // host — hence the relative (not absolute) URL below, which the browser
  // resolves against whichever origin is actually rendering the page.
  //
  // Subcategories still don't get their own distinct photo (134 of them —
  // not practical to source individually here); each reuses its parent
  // industry's image via the parentSlug fallback in tileImage() below.
  const CATEGORY_IMAGE_SLUGS = new Set([
    "machinery", "electronics", "textiles", "apparel", "construction", "chemicals", "packaging",
    "ayurvedic", "home-furnishing", "health-beauty", "stationery", "kitchenware", "security",
    "computers-it", "bags", "sports-toys", "mechanical-parts", "automobiles", "food-products",
    "agriculture", "medical", "gifts-crafts", "jewelry", "lab-instruments", "financial-legal-services",
    "architecture-interiors", "handicrafts-decoratives", "metals-raw-materials", "plastic-rubber",
    "paper-products", "leather-goods", "furniture", "renewable-energy", "telecom-equipment",
    "pet-supplies", "musical-instruments", "baby-kids-products", "water-treatment",
  ]);

  // Resolves the tile image for a category slug: the matching local asset for
  // one of the 38 top-level industries above; for anything else (a subcategory
  // slug not itself in the set), falls back to its parent's image via the
  // optional parentSlug argument; and only falls back to the old random-
  // placeholder scheme if neither resolves anything (shouldn't happen for this
  // category tree, but keeps the function from ever returning a broken URL if
  // the tree grows later).
  const tileImage = (slug: string, parentSlug?: string) => {
    const resolvedSlug = CATEGORY_IMAGE_SLUGS.has(slug) ? slug : parentSlug && CATEGORY_IMAGE_SLUGS.has(parentSlug) ? parentSlug : undefined;
    if (resolvedSlug) return `/media/categories/${resolvedSlug}.jpg`;
    // TODO: replace with real imagery once sellers/admins upload category art — see
    // upload.routes.ts. Only reachable if a future category slug isn't in the set above.
    return `https://picsum.photos/seed/bharathmart-${slug}/400/300`;
  };

  const categoryTree: CategorySeed[] = [
    {
      name: "Industrial Machinery",
      slug: "machinery",
      icon: "cog",
      children: [
        { name: "Packaging Machinery", slug: "machinery-packaging", icon: "package" },
        { name: "Textile Machinery", slug: "machinery-textile", icon: "cog" },
        { name: "Construction Machinery", slug: "machinery-construction", icon: "truck" },
        { name: "Food Processing Machinery", slug: "machinery-food-processing", icon: "utensils" },
      ],
    },
    {
      name: "Electronics & Electricals",
      slug: "electronics",
      icon: "cpu",
      children: [
        { name: "Cables & Wires", slug: "electronics-cables", icon: "cable" },
        { name: "Home Appliances", slug: "electronics-appliances", icon: "tv" },
        { name: "Batteries & UPS", slug: "electronics-batteries", icon: "battery" },
        { name: "LED Lights & Fixtures", slug: "electronics-led-lights", icon: "lightbulb" },
      ],
    },
    {
      name: "Textiles, Yarn & Fabrics",
      slug: "textiles",
      icon: "shirt",
      children: [
        { name: "Cotton Fabrics", slug: "textiles-cotton", icon: "layers" },
        { name: "Silk Fabrics", slug: "textiles-silk", icon: "layers" },
        { name: "Denim Fabrics", slug: "textiles-denim", icon: "layers" },
        { name: "Knitted Fabrics", slug: "textiles-knitted", icon: "layers" },
      ],
    },
    {
      name: "Apparel & Fashion",
      slug: "apparel",
      icon: "shirt",
      children: [
        { name: "Men's Clothing", slug: "apparel-mens", icon: "shirt" },
        { name: "Women's Clothing", slug: "apparel-womens", icon: "shirt" },
        { name: "Kids Wear", slug: "apparel-kids", icon: "shirt" },
        { name: "Footwear", slug: "apparel-footwear", icon: "footprints" },
      ],
    },
    {
      name: "Construction & Real Estate",
      slug: "construction",
      icon: "building",
      children: [
        { name: "Building Materials", slug: "construction-materials", icon: "bricks" },
        { name: "Sanitary & Bathroom Fittings", slug: "construction-sanitary", icon: "droplet" },
        { name: "Doors & Windows", slug: "construction-doors-windows", icon: "door-open" },
        { name: "Tiles & Flooring", slug: "construction-tiles", icon: "grid" },
      ],
    },
    {
      name: "Chemicals & Dyes",
      slug: "chemicals",
      icon: "flask-conical",
      children: [
        { name: "Industrial Chemicals", slug: "chemicals-industrial", icon: "flask-conical" },
        { name: "Dyes & Pigments", slug: "chemicals-dyes", icon: "palette" },
        { name: "Adhesives & Sealants", slug: "chemicals-adhesives", icon: "droplet" },
        { name: "Agrochemicals", slug: "chemicals-agro", icon: "leaf" },
      ],
    },
    {
      name: "Packaging Material & Machines",
      slug: "packaging",
      icon: "package",
      children: [
        { name: "Corrugated Boxes", slug: "packaging-boxes", icon: "box" },
        { name: "Plastic Packaging", slug: "packaging-plastic", icon: "package" },
        { name: "Bottles & Containers", slug: "packaging-bottles", icon: "package" },
        { name: "Packaging Machines", slug: "packaging-machines", icon: "cog" },
      ],
    },
    {
      name: "Ayurvedic & Herbal Products",
      slug: "ayurvedic",
      icon: "leaf",
      children: [
        { name: "Herbal Extracts", slug: "ayurvedic-extracts", icon: "leaf" },
        { name: "Ayurvedic Medicines", slug: "ayurvedic-medicines", icon: "pill" },
        { name: "Essential Oils", slug: "ayurvedic-oils", icon: "droplet" },
      ],
    },
    {
      name: "Home Furnishing & Furniture",
      slug: "home-furnishing",
      icon: "sofa",
      children: [
        { name: "Curtains & Blinds", slug: "home-curtains", icon: "layers" },
        { name: "Bedsheets & Linen", slug: "home-linen", icon: "layers" },
        { name: "Office Furniture", slug: "home-office-furniture", icon: "sofa" },
        { name: "Home Decor", slug: "home-decor", icon: "lamp" },
      ],
    },
    {
      name: "Health & Beauty",
      slug: "health-beauty",
      icon: "sparkles",
      children: [
        { name: "Cosmetics", slug: "beauty-cosmetics", icon: "sparkles" },
        { name: "Personal Care", slug: "beauty-personal-care", icon: "heart" },
        { name: "Salon Equipment", slug: "beauty-salon-equipment", icon: "scissors" },
      ],
    },
    {
      name: "Books, Stationery & Publications",
      slug: "stationery",
      icon: "book",
      children: [
        { name: "School Stationery", slug: "stationery-school", icon: "pencil" },
        { name: "Printing Services", slug: "stationery-printing", icon: "printer" },
        { name: "Office Supplies", slug: "stationery-office", icon: "book" },
      ],
    },
    {
      name: "Kitchen Containers, Utensils & Cookware",
      slug: "kitchenware",
      icon: "utensils",
      children: [
        { name: "Steel Utensils", slug: "kitchenware-steel", icon: "utensils" },
        { name: "Non-stick Cookware", slug: "kitchenware-nonstick", icon: "utensils" },
        { name: "Kitchen Appliances", slug: "kitchenware-appliances", icon: "microwave" },
      ],
    },
    {
      name: "Security Devices & Systems",
      slug: "security",
      icon: "shield",
      children: [
        { name: "CCTV Cameras", slug: "security-cctv", icon: "camera" },
        { name: "Access Control Systems", slug: "security-access-control", icon: "lock" },
        { name: "Fire Safety Equipment", slug: "security-fire-safety", icon: "flame" },
      ],
    },
    {
      name: "Computers, Software & IT",
      slug: "computers-it",
      icon: "laptop",
      children: [
        { name: "Laptops & Desktops", slug: "it-laptops-desktops", icon: "laptop" },
        { name: "Networking Equipment", slug: "it-networking", icon: "router" },
        { name: "Software Services", slug: "it-software", icon: "code" },
      ],
    },
    {
      name: "Bags, Belts & Wallets",
      slug: "bags",
      icon: "briefcase",
      children: [
        { name: "Leather Bags", slug: "bags-leather", icon: "briefcase" },
        { name: "Travel Bags & Luggage", slug: "bags-travel", icon: "luggage" },
        { name: "Wallets & Purses", slug: "bags-wallets", icon: "wallet" },
      ],
    },
    {
      name: "Sports Goods, Games & Toys",
      slug: "sports-toys",
      icon: "dumbbell",
      children: [
        { name: "Fitness Equipment", slug: "sports-fitness", icon: "dumbbell" },
        { name: "Outdoor Sports", slug: "sports-outdoor", icon: "trophy" },
        { name: "Toys & Games", slug: "sports-toys-games", icon: "puzzle" },
      ],
    },
    {
      name: "Mechanical Parts & Spares",
      slug: "mechanical-parts",
      icon: "wrench",
      children: [
        { name: "Bearings", slug: "parts-bearings", icon: "circle" },
        { name: "Fasteners & Fittings", slug: "parts-fasteners", icon: "wrench" },
        { name: "Hydraulic & Pneumatic Parts", slug: "parts-hydraulic-pneumatic", icon: "gauge" },
      ],
    },
    {
      name: "Automobiles, Spare Parts & Accessories",
      slug: "automobiles",
      icon: "car",
      children: [
        { name: "Car Accessories", slug: "auto-car-accessories", icon: "car" },
        { name: "Two Wheeler Parts", slug: "auto-two-wheeler-parts", icon: "bike" },
        { name: "Tyres & Batteries", slug: "auto-tyres-batteries", icon: "circle" },
      ],
    },
    {
      name: "Food Products, Grains & Bakery",
      slug: "food-products",
      icon: "wheat",
      children: [
        { name: "Spices & Masala", slug: "food-spices", icon: "flame" },
        { name: "Pulses & Grains", slug: "food-grains", icon: "wheat" },
        { name: "Bakery Products", slug: "food-bakery", icon: "cake" },
        { name: "Beverages", slug: "food-beverages", icon: "cup-soda" },
      ],
    },
    {
      name: "Agriculture Products & Equipment",
      slug: "agriculture",
      icon: "tractor",
      children: [
        { name: "Seeds & Saplings", slug: "agri-seeds", icon: "sprout" },
        { name: "Fertilizers", slug: "agri-fertilizers", icon: "leaf" },
        { name: "Farm Machinery", slug: "agri-machinery", icon: "tractor" },
      ],
    },
    {
      name: "Medical, Pharma & Surgical",
      slug: "medical",
      icon: "stethoscope",
      children: [
        { name: "Surgical Instruments", slug: "medical-surgical", icon: "stethoscope" },
        { name: "Pharmaceutical Products", slug: "medical-pharma", icon: "pill" },
        { name: "Diagnostic Equipment", slug: "medical-diagnostic", icon: "activity" },
      ],
    },
    {
      name: "Gifts & Crafts",
      slug: "gifts-crafts",
      icon: "gift",
      children: [
        { name: "Corporate Gifts", slug: "gifts-corporate", icon: "gift" },
        { name: "Handicrafts", slug: "gifts-handicrafts", icon: "palette" },
        { name: "Wedding Gifts", slug: "gifts-wedding", icon: "heart" },
      ],
    },
    {
      name: "Jewelry & Watches",
      slug: "jewelry",
      icon: "gem",
      children: [
        { name: "Gold Jewelry", slug: "jewelry-gold", icon: "gem" },
        { name: "Fashion Jewelry", slug: "jewelry-fashion", icon: "gem" },
        { name: "Watches", slug: "jewelry-watches", icon: "watch" },
      ],
    },
    {
      name: "Scientific & Laboratory Instruments",
      slug: "lab-instruments",
      icon: "microscope",
      children: [
        { name: "Lab Equipment", slug: "lab-equipment", icon: "microscope" },
        { name: "Testing Instruments", slug: "lab-testing", icon: "gauge" },
        { name: "Measuring Tools", slug: "lab-measuring", icon: "ruler" },
      ],
    },
    // --- Added for "Explore by Industry" (spec #1) — the industries above already
    // cover most of the requested IndiaMART-style list (Automobiles ~ Automobile Parts
    // & Spares, Chemicals ~ Chemicals Dyes & Solvents, Health & Beauty ~ Cosmetics &
    // Personal Care, Home Furnishing ~ Housewares & Supplies, Electronics ~ Consumer
    // Electronics / Electrical Equipment, Food Products ~ Food & Beverages,
    // Agriculture ~ Agriculture & Farming, Textiles/Apparel already split out, Gifts &
    // Crafts ~ Handicrafts & Decoratives). These three fill the remaining gaps.
    {
      name: "Financial & Legal Services",
      slug: "financial-legal-services",
      icon: "landmark",
      children: [
        { name: "Accounting Software", slug: "finance-accounting-software", icon: "calculator" },
        { name: "Business Loans", slug: "finance-business-loans", icon: "landmark" },
        { name: "Insurance Services", slug: "finance-insurance", icon: "shield-check" },
        { name: "GST & Tax Consultancy", slug: "finance-tax-consultancy", icon: "receipt" },
        { name: "Legal & Compliance Services", slug: "finance-legal-services", icon: "scale" },
        { name: "Payroll & HR Services", slug: "finance-payroll-hr", icon: "users" },
      ],
    },
    {
      name: "Architecture & Interiors",
      slug: "architecture-interiors",
      icon: "ruler",
      children: [
        { name: "Architectural Design Services", slug: "arch-design-services", icon: "compass" },
        { name: "Interior Design Services", slug: "arch-interior-design", icon: "sofa" },
        { name: "False Ceiling & POP", slug: "arch-false-ceiling", icon: "layers" },
        { name: "Modular Kitchens", slug: "arch-modular-kitchens", icon: "utensils" },
        { name: "Wallpapers & Wall Panels", slug: "arch-wallpapers", icon: "image" },
        { name: "Landscaping & Gardening", slug: "arch-landscaping", icon: "trees" },
      ],
    },
    {
      name: "Handicrafts & Decoratives",
      slug: "handicrafts-decoratives",
      icon: "palette",
      children: [
        { name: "Wooden Handicrafts", slug: "handicrafts-wooden", icon: "trees" },
        { name: "Brass & Metal Decor", slug: "handicrafts-metal-decor", icon: "gem" },
        { name: "Handmade Paper Products", slug: "handicrafts-paper", icon: "book" },
        { name: "Home & Wall Decor", slug: "handicrafts-home-decor", icon: "lamp" },
        { name: "Pottery & Terracotta", slug: "handicrafts-pottery", icon: "amphora" },
        { name: "Textile Handicrafts", slug: "handicrafts-textile", icon: "shirt" },
      ],
    },
    // --- Additional categories: raw materials, home/lifestyle, and a few
    // verticals not covered by the industries above.
    {
      name: "Metals, Alloys & Raw Materials",
      slug: "metals-raw-materials",
      icon: "gem",
      children: [
        { name: "Steel & Iron Products", slug: "metals-steel-iron", icon: "wrench" },
        { name: "Aluminium Products", slug: "metals-aluminium", icon: "layers" },
        { name: "Copper & Brass Products", slug: "metals-copper-brass", icon: "gem" },
        { name: "Scrap & Recycled Metals", slug: "metals-scrap", icon: "recycle" },
      ],
    },
    {
      name: "Plastic & Rubber Products",
      slug: "plastic-rubber",
      icon: "package",
      children: [
        { name: "Plastic Raw Materials", slug: "plastic-raw-materials", icon: "flask-conical" },
        { name: "Rubber Products", slug: "rubber-products", icon: "circle" },
        { name: "Molded Plastic Components", slug: "plastic-molded-components", icon: "cog" },
      ],
    },
    {
      name: "Paper & Paper Products",
      slug: "paper-products",
      icon: "book",
      children: [
        { name: "Printing Paper", slug: "paper-printing", icon: "printer" },
        { name: "Paper Boards & Cartons", slug: "paper-boards-cartons", icon: "box" },
        { name: "Tissue & Hygiene Paper", slug: "paper-tissue-hygiene", icon: "droplet" },
      ],
    },
    {
      name: "Leather & Leather Goods",
      slug: "leather-goods",
      icon: "briefcase",
      children: [
        { name: "Finished Leather", slug: "leather-finished", icon: "layers" },
        { name: "Leather Footwear", slug: "leather-footwear", icon: "footprints" },
        { name: "Leather Garments", slug: "leather-garments", icon: "shirt" },
      ],
    },
    {
      name: "Furniture & Furnishings",
      slug: "furniture",
      icon: "sofa",
      children: [
        { name: "Wooden Furniture", slug: "furniture-wooden", icon: "trees" },
        { name: "Steel & Metal Furniture", slug: "furniture-metal", icon: "wrench" },
        { name: "Modular & Office Furniture", slug: "furniture-modular-office", icon: "sofa" },
        { name: "Outdoor & Garden Furniture", slug: "furniture-outdoor", icon: "trees" },
      ],
    },
    {
      name: "Renewable Energy & Solar",
      slug: "renewable-energy",
      icon: "sun",
      children: [
        { name: "Solar Panels & Modules", slug: "solar-panels", icon: "sun" },
        { name: "Solar Inverters & Batteries", slug: "solar-inverters-batteries", icon: "battery" },
        { name: "Wind & Other Renewable Equipment", slug: "renewable-wind-other", icon: "wind" },
      ],
    },
    {
      name: "Telecom & Networking Equipment",
      slug: "telecom-equipment",
      icon: "router",
      children: [
        { name: "Mobile Phones & Accessories", slug: "telecom-mobiles-accessories", icon: "smartphone" },
        { name: "Telecom Towers & Infrastructure", slug: "telecom-infrastructure", icon: "radio-tower" },
        { name: "Networking Devices", slug: "telecom-networking-devices", icon: "router" },
      ],
    },
    {
      name: "Pet Supplies & Veterinary",
      slug: "pet-supplies",
      icon: "dog",
      children: [
        { name: "Pet Food", slug: "pet-food", icon: "bone" },
        { name: "Pet Accessories", slug: "pet-accessories", icon: "dog" },
        { name: "Veterinary Products", slug: "pet-veterinary", icon: "stethoscope" },
      ],
    },
    {
      name: "Musical Instruments & Equipment",
      slug: "musical-instruments",
      icon: "music",
      children: [
        { name: "String Instruments", slug: "music-string-instruments", icon: "music" },
        { name: "Percussion Instruments", slug: "music-percussion", icon: "music" },
        { name: "Audio & Sound Equipment", slug: "music-audio-equipment", icon: "speaker" },
      ],
    },
    {
      name: "Baby & Kids Products",
      slug: "baby-kids-products",
      icon: "baby",
      children: [
        { name: "Baby Care & Feeding", slug: "baby-care-feeding", icon: "baby" },
        { name: "Diapers & Hygiene", slug: "baby-diapers-hygiene", icon: "droplet" },
        { name: "Prams, Cribs & Furniture", slug: "baby-prams-cribs-furniture", icon: "sofa" },
      ],
    },
    {
      name: "Water Treatment & Environment",
      slug: "water-treatment",
      icon: "droplet",
      children: [
        { name: "Water Purifiers & RO Systems", slug: "water-purifiers-ro", icon: "droplet" },
        { name: "Water Treatment Plants", slug: "water-treatment-plants", icon: "cog" },
        { name: "Waste Management Equipment", slug: "water-waste-management", icon: "recycle" },
      ],
    },
  ];

  const categoryBySlug: Record<string, { id: string }> = {};
  for (const cat of categoryTree) {
    const parent = await prisma.category.upsert({
      where: { slug: cat.slug },
      update: { imageUrl: tileImage(cat.slug) },
      create: { name: cat.name, slug: cat.slug, icon: cat.icon, imageUrl: tileImage(cat.slug) },
    });
    categoryBySlug[cat.slug] = parent;
    for (const child of cat.children ?? []) {
      const created = await prisma.category.upsert({
        where: { slug: child.slug },
        update: { imageUrl: tileImage(child.slug, cat.slug) },
        create: {
          name: child.name,
          slug: child.slug,
          icon: child.icon,
          imageUrl: tileImage(child.slug, cat.slug),
          parentId: parent.id,
        },
      });
      categoryBySlug[child.slug] = created;
    }
  }

  const electronics = categoryBySlug["electronics"];
  const textiles = categoryBySlug["textiles"];
  const machinery = categoryBySlug["machinery"];

  // --- Admin ---
  await prisma.user.upsert({
    where: { email: "admin@bharathmart.local" },
    update: {},
    create: {
      name: "Platform Admin",
      email: "admin@bharathmart.local",
      phone: "9000000001",
      passwordHash: await bcrypt.hash("Admin@123", 10),
      role: "ADMIN",
      isVerified: true,
    },
  });

  // --- Finance Admin (restricted admin variant — see Role enum comment in
  // schema.prisma) — payout-account verification + read-only financial
  // reconciliation only, none of the seller/product moderation or user
  // management screens the full Admin sees.
  await prisma.user.upsert({
    where: { email: "finance@bharathmart.local" },
    update: {},
    create: {
      name: "Finance Team",
      email: "finance@bharathmart.local",
      phone: "9000000009",
      passwordHash: await bcrypt.hash("Finance@123", 10),
      role: "FINANCE_ADMIN",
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
      phone: "9000000002",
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
      accountType: "B2B",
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
      priceSlabs: [
        { minQty: 500, price: 340 },
        { minQty: 2000, price: 280 },
        { minQty: 5000, price: 210 },
      ],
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

  // --- Sample B2C (retail) seller — fixed price + stock, no MOQ/quote flow ---
  const retailSellerUser = await prisma.user.upsert({
    where: { email: "retail.seller@bharathmart.local" },
    update: {},
    create: {
      name: "Kavya Nair",
      email: "retail.seller@bharathmart.local",
      phone: "9000000020",
      passwordHash: await bcrypt.hash("Seller@123", 10),
      role: "SELLER",
      isVerified: true,
    },
  });

  const retailSellerProfile = await prisma.sellerProfile.upsert({
    where: { userId: retailSellerUser.id },
    update: {},
    create: {
      userId: retailSellerUser.id,
      companyName: "UrbanNest Home Store",
      accountType: "B2C",
      city: "Kochi",
      state: "Kerala",
      aboutUs: "Curated home & kitchen essentials, shipped straight to your door — no bulk orders needed.",
      yearsInBusiness: 4,
      membershipTier: "SILVER",
      status: "APPROVED",
      rating: 4.6,
    },
  });

  await prisma.product.upsert({
    where: { id: "seed-product-retail-1" },
    update: {},
    create: {
      id: "seed-product-retail-1",
      sellerId: retailSellerProfile.id,
      name: "Stainless Steel Insulated Water Bottle (1L)",
      description: "Double-wall vacuum insulated bottle — keeps drinks cold for 24h, hot for 12h.",
      categoryId: electronics.id,
      priceFixed: 649,
      stock: 84,
      images: [],
      specs: { capacity: "1 Litre", material: "304 Stainless Steel" },
      status: "ACTIVE",
      views: 158,
    },
  });

  await prisma.product.upsert({
    where: { id: "seed-product-retail-2" },
    update: {},
    create: {
      id: "seed-product-retail-2",
      sellerId: retailSellerProfile.id,
      name: "Non-Stick Ceramic Cookware Set (5-piece)",
      description: "PFOA-free ceramic non-stick set for everyday home cooking.",
      categoryId: electronics.id,
      priceFixed: 2499,
      stock: 0,
      images: [],
      specs: { pieces: "5", coating: "Ceramic non-stick" },
      status: "ACTIVE",
      views: 92,
    },
  });

  // --- Sample buyer + inquiries (mix of statuses so the lead funnel / response rate aren't zero) ---
  const buyerUser = await prisma.user.upsert({
    where: { email: "buyer@bharathmart.local" },
    update: {},
    create: {
      name: "Anita Deshmukh",
      email: "buyer@bharathmart.local",
      phone: "9876543210",
      passwordHash: await bcrypt.hash("Buyer@123", 10),
      role: "BUYER",
      accountType: "B2B",
      isVerified: true,
    },
  });

  await prisma.user.upsert({
    where: { email: "retail.buyer@bharathmart.local" },
    update: {},
    create: {
      name: "Priya Menon",
      email: "retail.buyer@bharathmart.local",
      phone: "9876543211",
      passwordHash: await bcrypt.hash("Buyer@123", 10),
      role: "BUYER",
      accountType: "B2C",
      isVerified: true,
    },
  });

  const agentUser = await prisma.user.upsert({
    where: { email: "agent@bharathmart.local" },
    update: {},
    create: {
      name: "Ramesh Sharma",
      email: "agent@bharathmart.local",
      phone: "9876543220",
      passwordHash: await bcrypt.hash("Agent@123", 10),
      role: "AGENT",
      isVerified: true,
    },
  });
  await prisma.agentProfile.upsert({
    where: { userId: agentUser.id },
    update: { status: "APPROVED" },
    create: {
      userId: agentUser.id,
      serviceArea: "Quality Inspection & Sourcing Facilitation",
      city: "Bengaluru",
      state: "Karnataka",
      yearsExperience: 7,
      status: "APPROVED",
    },
  });

  // --- Ecosystem & Enterprise Admin Panel Seed Accounts ---
  const affiliateUser = await prisma.user.upsert({
    where: { email: "affiliate@bharathmart.local" },
    update: {},
    create: {
      name: "Arjun Mehta (Associate Partner)",
      email: "affiliate@bharathmart.local",
      phone: "9876543221",
      passwordHash: await bcrypt.hash("Affiliate@123", 10),
      role: "AFFILIATE",
      isVerified: true,
    },
  });
  await prisma.affiliateProfile.upsert({
    where: { userId: affiliateUser.id },
    update: {},
    create: {
      userId: affiliateUser.id,
      affiliateCode: "BHARATHPARTNER1",
      channelName: "Industrial Tech Reviews India",
      platformType: "CONTENT_CREATOR",
      status: "ACTIVE",
      commissionRatePercent: 4,
    },
  });

  const deliveryUser = await prisma.user.upsert({
    where: { email: "delivery@bharathmart.local" },
    update: {},
    create: {
      name: "Vikram Fleet Services",
      email: "delivery@bharathmart.local",
      phone: "9876543222",
      passwordHash: await bcrypt.hash("Delivery@123", 10),
      role: "DELIVERY_PARTNER",
      isVerified: true,
    },
  });
  await prisma.deliveryPartnerProfile.upsert({
    where: { userId: deliveryUser.id },
    update: {},
    create: {
      userId: deliveryUser.id,
      fullName: "Vikram Fleet Services",
      phone: "9876543222",
      vehicleType: "MINI_TRUCK",
      vehicleRegNumber: "KA01AB4421",
      operatingCities: ["Bengaluru", "Chennai", "Coimbatore"],
      operatingStates: ["Karnataka", "Tamil Nadu"],
      isAvailable: true,
      verificationStatus: "VERIFIED",
    },
  });

  const panelStaffAccounts: Array<{
    email: string;
    phone: string;
    name: string;
    password: string;
    role: "SUPER_ADMIN" | "SUPPORT_AGENT" | "LOGISTICS_MANAGER" | "SECURITY_OFFICER" | "COMPLIANCE_OFFICER" | "DEVOPS_ENGINEER";
  }> = [
    { email: "superadmin@bharathmart.local", phone: "9000000003", name: "Super Admin", password: "Admin@123", role: "SUPER_ADMIN" },
    { email: "support@bharathmart.local", phone: "9000000004", name: "Support Desk Lead", password: "Support@123", role: "SUPPORT_AGENT" },
    { email: "logistics@bharathmart.local", phone: "9000000005", name: "Logistics Operations", password: "Logistics@123", role: "LOGISTICS_MANAGER" },
    { email: "security@bharathmart.local", phone: "9000000006", name: "Security Operations", password: "Security@123", role: "SECURITY_OFFICER" },
    { email: "compliance@bharathmart.local", phone: "9000000007", name: "Compliance Officer", password: "Compliance@123", role: "COMPLIANCE_OFFICER" },
    { email: "devops@bharathmart.local", phone: "9000000008", name: "DevOps Lead", password: "Devops@123", role: "DEVOPS_ENGINEER" },
  ];
  for (const staff of panelStaffAccounts) {
    await prisma.user.upsert({
      where: { email: staff.email },
      update: {},
      create: {
        name: staff.name,
        email: staff.email,
        phone: staff.phone,
        passwordHash: await bcrypt.hash(staff.password, 10),
        role: staff.role,
        isVerified: true,
      },
    });
  }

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

  // --- Promo banners (spec #3) — matches the reference video's "Find the Verified
  // Suppliers", accounting-software, and BharathMart Videos cards. ---
  const promoBanners: {
    title: string;
    subtitle: string;
    ctaText: string;
    ctaLink: string;
    imageUrl: string;
    badges: string[];
    sortOrder: number;
  }[] = [
    {
      title: "Find the Verified Suppliers",
      subtitle: "Search from 25,000+ GST-verified suppliers across India, ready to fulfil your order.",
      ctaText: "Search Suppliers",
      ctaLink: "/search",
      imageUrl: "https://images.unsplash.com/photo-1521791136064-7986c2920216?auto=format&fit=crop&w=500&h=360&q=80",
      badges: ["25,000+ verified suppliers", "Pan-India coverage"],
      sortOrder: 1,
    },
    {
      title: "Accounting Software for Small & Medium Businesses",
      subtitle: "GST billing, inventory and payments — manage your whole business from one dashboard.",
      ctaText: "Explore Software",
      ctaLink: "/category/finance-accounting-software",
      imageUrl: "https://images.unsplash.com/photo-1649209979970-f01d950cc5ed?auto=format&fit=crop&w=500&h=360&q=80",
      badges: ["Free 14-day trial", "GST-ready"],
      sortOrder: 2,
    },
    {
      title: "Join BharathMart Videos",
      subtitle: "Showcase your products with short video listings and reach buyers who want to see it in action.",
      ctaText: "Start Uploading",
      ctaLink: "/dashboard/seller",
      imageUrl: "https://images.unsplash.com/photo-1635360381874-edd74cbd57f3?auto=format&fit=crop&w=500&h=360&q=80",
      badges: ["Free for all sellers"],
      sortOrder: 3,
    },
  ];
  for (const banner of promoBanners) {
    const existing = await prisma.promoBanner.findFirst({ where: { title: banner.title } });
    if (!existing) {
      await prisma.promoBanner.create({ data: banner });
    }
  }

  // --- Additional sellers across major cities (spec #5: "Find Suppliers From Top
  // Cities") so the city grid links to non-empty results out of the box. ---
  const citySellers: { email: string; phone: string; name: string; company: string; city: string; state: string }[] = [
    { email: "delhi.seller@bharathmart.local", phone: "9000000010", name: "Anil Gupta", company: "Gupta Industrial Supplies", city: "Delhi", state: "Delhi" },
    { email: "mumbai.seller@bharathmart.local", phone: "9000000011", name: "Farhan Sheikh", company: "Sheikh Textiles Mumbai", city: "Mumbai", state: "Maharashtra" },
    { email: "chennai.seller@bharathmart.local", phone: "9000000012", name: "Karthik Subramaniam", company: "Subramaniam Auto Parts", city: "Chennai", state: "Tamil Nadu" },
    { email: "ahmedabad.seller@bharathmart.local", phone: "9000000013", name: "Priyanka Shah", company: "Shah Chemicals & Dyes", city: "Ahmedabad", state: "Gujarat" },
    { email: "kolkata.seller@bharathmart.local", phone: "9000000014", name: "Sourav Das", company: "Das Handicrafts Exports", city: "Kolkata", state: "West Bengal" },
    { email: "pune.seller@bharathmart.local", phone: "9000000015", name: "Snehal Joshi", company: "Joshi Precision Engineering", city: "Pune", state: "Maharashtra" },
    { email: "surat.seller@bharathmart.local", phone: "9000000016", name: "Ketan Patel", company: "Patel Diamond & Textiles", city: "Surat", state: "Gujarat" },
    { email: "jaipur.seller@bharathmart.local", phone: "9000000017", name: "Meera Rathore", company: "Rathore Handicrafts & Decoratives", city: "Jaipur", state: "Rajasthan" },
    { email: "hyderabad.seller@bharathmart.local", phone: "9000000018", name: "Vamsi Reddy", company: "Reddy Pharma & Surgical", city: "Hyderabad", state: "Telangana" },
  ];
  for (let i = 0; i < citySellers.length; i++) {
    const s = citySellers[i];
    const user = await prisma.user.upsert({
      where: { email: s.email },
      update: {},
      create: {
        name: s.name,
        email: s.email,
        phone: s.phone,
        passwordHash: await bcrypt.hash("Seller@123", 10),
        role: "SELLER",
        isVerified: true,
      },
    });
    await prisma.sellerProfile.upsert({
      where: { userId: user.id },
      update: {},
      create: {
        userId: user.id,
        companyName: s.company,
        // Mix of both segments among the directory-filler sellers so
        // Suppliers/search pages show a realistic blend of wholesale and
        // retail storefronts rather than an all-B2B catalog.
        accountType: i % 3 === 0 ? "B2C" : "B2B",
        city: s.city,
        state: s.state,
        yearsInBusiness: 5 + Math.floor(Math.random() * 20),
        membershipTier: "FREE",
        status: "APPROVED",
        rating: 3.5 + Math.random() * 1.5,
      },
    });
  }

  // --- Amazon + IndiaMART Operations Panel Starter Data (idempotent) ---
  if ((await prisma.sellerAccountAssignment.count()) === 0) {
    await prisma.sellerAccountAssignment.upsert({
      where: { sellerId: sellerProfile.id },
      update: {},
      create: {
        sellerId: sellerProfile.id,
        accountManagerName: "Karthik Subramaniam (Senior Growth RM)",
        accountManagerPhone: "+91-98400-11223",
        accountManagerEmail: "karthik.rm@bharathmart.local",
        telesalesStage: "TRIAL_NURTURE",
        recommendedPlan: "PLATINUM",
        renewalDueDate: new Date(Date.now() + 25 * 24 * 60 * 60 * 1000),
        nextFollowUpAt: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
        lastCallNotes: "Introduced BharathMart Export Verified & Gold catalog uplift plan.",
        nachMandateStatus: "NOT_ENROLLED",
        nachMaxAmountInr: 25000,
      },
    });
  }

  if ((await prisma.tradeKhataEntry.count()) === 0) {
    await prisma.tradeKhataEntry.createMany({
      data: [
        {
          sellerId: sellerProfile.id,
          partyName: "Sri Murugan Agro Foods",
          partyPhone: "9842211009",
          partyGstin: "33AAACS1234F1Z2",
          entryType: "GAVE_CREDIT",
          amountInr: 85000,
          invoiceNumber: "INV-KH-2026-101",
          dueDate: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
          paymentMode: "NEFT",
          notes: "B2B bulk dispatch credit terms (Net 15)",
        },
        {
          sellerId: sellerProfile.id,
          partyName: "Sri Murugan Agro Foods",
          partyPhone: "9842211009",
          entryType: "RECEIVED_PAYMENT",
          amountInr: 35000,
          invoiceNumber: "INV-KH-2026-101",
          paymentMode: "UPI",
          notes: "Part payment settled via UPI",
        },
      ],
    });
  }

  if ((await prisma.sellerPolicyViolation.count()) === 0) {
    await prisma.sellerPolicyViolation.create({
      data: {
        sellerId: sellerProfile.id,
        category: "ORDER_DEFECT",
        severity: "LOW",
        pointsDeducted: 15,
        title: "Dispatch SLA Packaging Photo Verification Pending",
        description: "Sample compliance advisory item demonstrating Account Health Rating & Plan-of-Action appeal flow.",
        status: "OPEN",
      },
    });
  }

  if ((await prisma.developerApp.count()) === 0) {
    const sampleSecret = "bm_sec_demo_" + crypto.randomBytes(12).toString("hex");
    await prisma.developerApp.create({
      data: {
        ownerUserId: sellerUser.id,
        organizationName: sellerProfile.companyName,
        appName: "Ramesh ERP Inventory Bridge",
        appType: "PRIVATE_SELLER_ERP",
        description: "Automated stock and order fulfillment connector for warehouse ERP sync.",
        callbackUrl: "https://erp.example.com/bharathmart/oauth/callback",
        webhookUrl: "https://erp.example.com/bharathmart/webhooks",
        scopes: ["products:read", "orders:read", "orders:ship"],
        clientId: `bm_app_seed_${crypto.randomBytes(4).toString("hex")}`,
        clientSecretHash: crypto.createHash("sha256").update(sampleSecret).digest("hex"),
        clientSecretPrefix: sampleSecret.slice(0, 14),
        environment: "SANDBOX",
        reviewStatus: "APPROVED",
      },
    });
  }

  // --- Technopac Packaging Automation & Turnkey Machinery ---
  try {
    const { seedTechnopac } = await import("./seed-technopac");
    await seedTechnopac();
  } catch (err) {
    console.warn("Could not run seedTechnopac:", err);
  }

  console.log("Seed complete. Admin login: admin@bharathmart.local / Admin@123");
  console.log("Finance login: finance@bharathmart.local / Finance@123");
  console.log("Wholesale (B2B) seller login: seller@bharathmart.local / Seller@123");
  console.log("Retail (B2C) seller login: retail.seller@bharathmart.local / Seller@123");
  console.log("Business (B2B) buyer login: buyer@bharathmart.local / Buyer@123");
  console.log("Retail (B2C) buyer login: retail.buyer@bharathmart.local / Buyer@123");
  console.log("Agent login: agent@bharathmart.local / Agent@123");
  console.log("Affiliate login: affiliate@bharathmart.local / Affiliate@123");
  console.log("Delivery Partner login: delivery@bharathmart.local / Delivery@123");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
