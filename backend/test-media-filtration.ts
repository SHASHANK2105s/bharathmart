import {
  mediaFiltration,
  calculateSha256,
  calculateImageSimilarity,
  computeImageFingerprint,
  computeVideoFingerprint,
  calculateVideoSimilarity,
} from "./src/utils/mediaFiltration";
import { Jimp } from "jimp";

async function runTests() {
  console.log("=== Testing AI Media Filtration System ===");

  // 1. Create a synthetic test image A
  const imgA = new Jimp({ width: 120, height: 120 });
  for (let x = 0; x < 120; x++) {
    for (let y = 0; y < 120; y++) {
      // create a striped pattern
      const color = (x % 20 < 10 && y % 20 < 10) ? 0x2288FFFF : 0xFFFFFFFF;
      imgA.setPixelColor(color, x, y);
    }
  }
  const bufA = await imgA.getBuffer("image/png");

  // 2. Register Image A as uploaded by Seller 1 ("seller-abc", user "user-1")
  console.log("-> Registering original image from Seller 1...");
  await mediaFiltration.registerMedia({
    url: "http://localhost:4000/uploads/product-1-main.png",
    mediaType: "image",
    buffer: bufA,
    ownerUserId: "user-1",
    sellerId: "seller-abc",
    ownerRole: "SELLER",
    sourceType: "PRODUCT",
    sourceId: "prod-101",
    sourceTitle: "Industrial Valve SS 304",
  });

  // 3. Seller 1 re-uses the exact same image for another variant/product -> Should be ALLOWED
  console.log("-> Testing Seller 1 reusing own image...");
  const selfCheck = await mediaFiltration.checkBufferDuplication(bufA, "image", {
    userId: "user-1",
    sellerId: "seller-abc",
  });
  console.log("Self-check allowed?", !selfCheck.isDuplicate);
  if (selfCheck.isDuplicate) {
    throw new Error("FAIL: Seller was blocked from using their own image!");
  }

  // 4. Seller 2 tries to upload the EXACT SAME image -> Should be BLOCKED
  console.log("-> Testing Seller 2 uploading exact copy of Seller 1's image...");
  const copyCheck1 = await mediaFiltration.checkBufferDuplication(bufA, "image", {
    userId: "user-2",
    sellerId: "seller-xyz",
  });
  console.log("Exact copy detected?", copyCheck1.isDuplicate, "| Code:", copyCheck1.code, "| Similarity:", copyCheck1.similarity);
  if (!copyCheck1.isDuplicate || copyCheck1.similarity !== 1.0) {
    throw new Error("FAIL: Exact duplicate was not blocked!");
  }

  // 5. Seller 2 resizes the image to 60x60 and converts to JPEG (perceptual copy) -> Should be BLOCKED
  console.log("-> Testing Seller 2 resizing & re-encoding the copied image...");
  const imgResized = imgA.clone().resize({ w: 60, h: 60 });
  const bufResized = await imgResized.getBuffer("image/jpeg");

  const copyCheck2 = await mediaFiltration.checkBufferDuplication(bufResized, "image", {
    userId: "user-2",
    sellerId: "seller-xyz",
  });
  console.log("Perceptual copy detected?", copyCheck2.isDuplicate, "| Code:", copyCheck2.code, "| Similarity:", copyCheck2.similarity);
  if (!copyCheck2.isDuplicate || copyCheck2.similarity < 0.85) {
    throw new Error("FAIL: Resized/recompressed copy was not blocked!");
  }

  // 6. Customer uploads a review photo
  console.log("-> Registering customer review photo from Buyer 99...");
  const imgReview = new Jimp({ width: 80, height: 80 });
  for (let x = 0; x < 80; x++) {
    for (let y = 0; y < 80; y++) {
      imgReview.setPixelColor(x > y ? 0x00FF88FF : 0x8800FFFF, x, y);
    }
  }
  const bufReview = await imgReview.getBuffer("image/png");

  await mediaFiltration.registerMedia({
    url: "http://localhost:4000/uploads/review-photo-unboxing.png",
    mediaType: "image",
    buffer: bufReview,
    ownerUserId: "buyer-99",
    ownerRole: "BUYER",
    sourceType: "REVIEW",
    sourceId: "rev-555",
    sourceTitle: "Customer Review Photo",
  });

  // 7. Seller 2 tries to steal the Customer's review photo for their product -> Should be BLOCKED with clear policy violation
  console.log("-> Testing Seller 2 attempting to steal customer review photo...");
  const reviewStealCheck = await mediaFiltration.checkBufferDuplication(bufReview, "image", {
    userId: "user-2",
    sellerId: "seller-xyz",
  });
  console.log("Customer media theft detected?", reviewStealCheck.isDuplicate, "| Message:", reviewStealCheck.message);
  if (!reviewStealCheck.isDuplicate || !reviewStealCheck.message?.includes("customer review")) {
    throw new Error("FAIL: Customer review media theft was not blocked with proper customer warning!");
  }

  // 8. Video duplicate check
  console.log("-> Testing Video copy detection...");
  // Construct a synthetic MP4 buffer with ftyp and moov atom
  const videoHeader = Buffer.from([
    0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, // size 24, 'ftyp'
    0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00, // isom
    0x69, 0x73, 0x6f, 0x6d, 0x69, 0x73, 0x6f, 0x32,
  ]);
  const videoPayload = Buffer.alloc(10000);
  for (let i = 0; i < 10000; i++) {
    videoPayload[i] = (i * 7) % 256;
  }
  const fakeVideoBuf = Buffer.concat([videoHeader, videoPayload]);

  await mediaFiltration.registerMedia({
    url: "http://localhost:4000/uploads/customer-unboxing.mp4",
    mediaType: "video",
    buffer: fakeVideoBuf,
    ownerUserId: "buyer-99",
    ownerRole: "BUYER",
    sourceType: "REVIEW",
    sourceId: "rev-556",
    sourceTitle: "Unboxing Video Demo",
  });

  const videoStealCheck = await mediaFiltration.checkBufferDuplication(fakeVideoBuf, "video", {
    userId: "user-2",
    sellerId: "seller-xyz",
  });
  console.log("Video copy detected?", videoStealCheck.isDuplicate, "| Similarity:", videoStealCheck.similarity);
  if (!videoStealCheck.isDuplicate || videoStealCheck.similarity !== 1.0) {
    throw new Error("FAIL: Video copy was not blocked!");
  }

  console.log("\nALL AI MEDIA FILTRATION TESTS PASSED SUCCESSFULLY! ✅");
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});

