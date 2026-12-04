-- IndiaMART-parity chat attachments: a ChatMessage can now carry an image
-- or PDF instead of (or alongside) text. text-or-attachment is enforced in
-- chatSocket.ts's message:send handler, not as a DB constraint here.

-- CreateEnum
CREATE TYPE "AttachmentType" AS ENUM ('IMAGE', 'PDF');

-- AlterTable
ALTER TABLE "ChatMessage" ALTER COLUMN "text" DROP NOT NULL;
ALTER TABLE "ChatMessage" ADD COLUMN "attachmentUrl" TEXT;
ALTER TABLE "ChatMessage" ADD COLUMN "attachmentType" "AttachmentType";
