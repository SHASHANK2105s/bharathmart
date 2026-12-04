import "dotenv/config";
import { prisma } from "./lib/prisma";
import { resolveProductBuyBox } from "./utils/buyBoxEngine";

async function main() {
  console.log("Seeding sample multi-seller offers for Buy Box...");

  // Fetch all sellers and products
  const sellers = await prisma.sellerProfile.findMany({
    include: { user: true },
    take: 10,
  });

  const products = await prisma.product.findMany({
    take: 10,
  });

  if (sellers.length < 2 || products.length === 0) {
    console.log(`Not enough sellers (${sellers.length}) or products (${products.length}) found.`);
    return;
  }

  console.log(`Found ${products.length} products and ${sellers.length} sellers.`);

  let totalOffersCreated = 0;

  for (const product of products) {
    const basePrice = product.priceFixed ?? product.priceMin ?? 1000;
    // Competing sellers (excluding the product's original creator)
    const competingSellers = sellers.filter((s) => s.id !== product.sellerId);

    // Pick 2-4 competing sellers to offer this product
    const selectedSellers = competingSellers.slice(0, 3);

    for (let i = 0; i < selectedSellers.length; i++) {
      const seller = selectedSellers[i];
      // Generate realistic price variation (-8% to +12%)
      const priceModifier = 0.92 + (i * 0.08); // e.g. 0.92, 1.00, 1.08
      const offerPrice = Math.round(basePrice * priceModifier);
      const deliverySpeeds: Array<"STANDARD" | "EXPRESS" | "SAME_DAY"> = ["STANDARD", "EXPRESS", "SAME_DAY"];
      const speed = deliverySpeeds[i % deliverySpeeds.length];
      const shippingFee = speed === "SAME_DAY" ? 149 : speed === "EXPRESS" ? 49 : 0;
      const conditions: Array<"NEW" | "REFURBISHED" | "OPEN_BOX"> = ["NEW", "NEW", "OPEN_BOX"];
      const condition = conditions[i % conditions.length];

      await prisma.productOffer.upsert({
        where: {
          productId_sellerId: {
            productId: product.id,
            sellerId: seller.id,
          },
        },
        update: {
          price: offerPrice,
          compareAtPrice: Math.round(offerPrice * 1.25),
          stock: 15 + (i * 10),
          condition: condition as any,
          deliverySpeed: speed as any,
          shippingFee,
          warranty: `${1 + i} Year Comprehensive Warranty`,
          isActive: true,
        },
        create: {
          productId: product.id,
          sellerId: seller.id,
          price: offerPrice,
          compareAtPrice: Math.round(offerPrice * 1.25),
          stock: 15 + (i * 10),
          condition: condition as any,
          deliverySpeed: speed as any,
          shippingFee,
          warranty: `${1 + i} Year Comprehensive Warranty`,
          isActive: true,
        },
      });

      totalOffersCreated++;
    }

    // Resolve Buy Box winner for this product
    const resolution = await resolveProductBuyBox(product.id);
    if (resolution) {
      console.log(`Product "${product.name.slice(0, 35)}...": Buy Box Winner -> ${resolution.winner.sellerName} at Rs. ${resolution.winner.landedCost} (Total sellers: ${resolution.totalSellers})`);
    }
  }

  console.log(`Successfully seeded ${totalOffersCreated} multi-seller offers across ${products.length} products!`);
}

main()
  .catch((e) => {
    console.error("Error seeding offers:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

