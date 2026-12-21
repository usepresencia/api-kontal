-- Descontos de tarifa do Asaas (PROMOTIONAL_CODE_CREDIT) chegaram como OTHER e ficaram pendentes;
-- passam a FEE de entrada para o reprocessamento das tarifas lançá-los.
UPDATE "BankMovement"
SET "kind" = 'FEE'
WHERE "status" = 'PENDING'
  AND "direction" = 'IN'
  AND "kind" = 'OTHER'
  AND "pendingReason" = 'UNSUPPORTED_KIND'
  AND "description" ILIKE 'Desconto na %';
