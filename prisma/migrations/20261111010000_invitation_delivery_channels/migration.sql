ALTER TABLE "CompanyInvitation" ADD COLUMN "deliveryChannels" "MessageChannel"[] NOT NULL DEFAULT ARRAY['EMAIL']::"MessageChannel"[];
UPDATE "CompanyInvitation" SET "deliveryChannels" = ARRAY["deliveryChannel"];
ALTER TABLE "CompanyInvitation" DROP COLUMN "deliveryChannel";
