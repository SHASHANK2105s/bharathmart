import { mediaFiltration } from "./src/utils/mediaFiltration";
import { Jimp } from "jimp";

async function verifyRouteLogic() {
  console.log("=== Verifying Route Logic for AI Media Filtration ===");

  // 1. Prepare an original product image for Seller A
  const imgA = new Jimp({ width: 100, height: 100, color: 0x123456FF });
  const bufA = await imgA.getBuffer("image/png");
  const testUrlA = "http://localhost:4000/uploads/sellerA-original.png";

  await mediaFiltration.registerMedia({
    url: testUrlA,
    mediaType: "image",
    buffer: bufA,
    ownerUserId: "seller-user-A",
    sellerId: "seller-profile-A",
    ownerRole: "SELLER",
    sourceType: "PRODUCT",
    sourceId: "prod-A",
    sourceTitle: "Industrial Copper Wire",
  });

  // 2. Seller B tries to validate a product payload that references Seller A's image URL
  console.log("-> Testing product media list validation for Seller B referencing Seller A's image...");
  const validationResultB = await mediaFiltration.validateProductMediaList([testUrlA], {
    userId: "seller-user-B",
    sellerId: "seller-profile-B",
  });

  console.log("Validation valid?", validationResultB.valid);
  console.log("Violations found:", validationResultB.violations.length);
  if (validationResultB.valid || validationResultB.violations.length === 0) {
    throw new Error("FAIL: Seller B was not blocked from using Seller A's image in product listing!");
  }
  console.log("Violation message:", validationResultB.violations[0].result.message);

  // 3. Seller A uses the same image URL for their own product -> Must be VALID
  console.log("-> Testing product media list validation for Seller A reusing own image...");
  const validationResultA = await mediaFiltration.validateProductMediaList([testUrlA], {
    userId: "seller-user-A",
    sellerId: "seller-profile-A",
  });
  console.log("Seller A self-use valid?", validationResultA.valid);
  if (!validationResultA.valid) {
    throw new Error("FAIL: Seller A was blocked from using their own image!");
  }

  console.log("\nROUTE LOGIC VERIFICATION PASSED! ✅");
}

verifyRouteLogic().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});

