// Storage adapter for product images/catalogs, selected by STORAGE_PROVIDER.
// Same pattern as Phase 3's paymentAdapter/notificationAdapter/searchAdapter:
// one file, env-var switch, real SDK calls commented in and ready to enable.
//
// Leave STORAGE_PROVIDER=local (default) to save files to backend/uploads and
// serve them statically — good enough for a dev/demo environment. Set to "s3"
// or "cloudinary" once you have credentials.

import fs from "fs";
import path from "path";

const provider = process.env.STORAGE_PROVIDER || "local";
const UPLOAD_DIR = path.join(__dirname, "..", "..", "uploads");

if (provider === "local" && !fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

export interface StoredFile {
  url: string;
}

// `verifiedExt` must come from fileValidation.ts's magic-byte check, never
// from the client-supplied originalname — trusting the client's extension
// is exactly how Finding 5's stored-XSS (a .html file spoofed as an image)
// got through. The filename we write is entirely server-generated.
export async function saveFile(file: Express.Multer.File, verifiedExt: string): Promise<StoredFile> {
  const safeExt = verifiedExt.replace(/[^a-z0-9]/gi, "");
  switch (provider) {
    case "s3": {
      // import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
      // const s3 = new S3Client({ region: process.env.AWS_REGION });
      // const key = `${Date.now()}-${crypto.randomUUID()}.${safeExt}`;
      // await s3.send(new PutObjectCommand({
      //   Bucket: process.env.AWS_S3_BUCKET,
      //   Key: key,
      //   Body: file.buffer,
      //   ContentType: file.mimetype,
      // }));
      // return { url: `https://${process.env.AWS_S3_BUCKET}.s3.amazonaws.com/${key}` };
      throw new Error("STORAGE_PROVIDER=s3 requires AWS SDK credentials — see the commented block in storageAdapter.ts");
    }
    case "cloudinary": {
      // import { v2 as cloudinary } from "cloudinary";
      // cloudinary.config({ /* from CLOUDINARY_URL env var */ });
      // const uploadResult = await new Promise((resolve, reject) => {
      //   const stream = cloudinary.uploader.upload_stream((err, result) => (err ? reject(err) : resolve(result)));
      //   stream.end(file.buffer);
      // });
      // return { url: uploadResult.secure_url };
      throw new Error("STORAGE_PROVIDER=cloudinary requires Cloudinary credentials — see the commented block in storageAdapter.ts");
    }
    case "local":
    default: {
      // Filename is fully server-generated (timestamp + random suffix +
      // verified extension) — the client's original filename/extension is
      // never used, so it can't smuggle a dangerous extension like .html.
      const filename = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${safeExt}`;
      const filePath = path.join(UPLOAD_DIR, filename);
      fs.writeFileSync(filePath, file.buffer);
      const baseUrl = (process.env.PUBLIC_ASSET_BASE_URL || process.env.APP_URL || "").replace(/\/$/, "");
      return { url: baseUrl ? `${baseUrl}/uploads/${filename}` : `/uploads/${filename}` };
    }
  }
}
