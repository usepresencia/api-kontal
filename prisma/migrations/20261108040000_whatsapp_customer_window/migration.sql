CREATE TABLE "WhatsAppCustomerWindow" (
    "connectionId" TEXT NOT NULL,
    "recipientPhone" TEXT NOT NULL,
    "lastInboundAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WhatsAppCustomerWindow_pkey" PRIMARY KEY ("connectionId", "recipientPhone")
);
ALTER TABLE "WhatsAppCustomerWindow" ADD CONSTRAINT "WhatsAppCustomerWindow_connectionId_fkey"
    FOREIGN KEY ("connectionId") REFERENCES "WhatsAppConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
