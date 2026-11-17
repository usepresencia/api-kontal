-- O convite padrão guardava o e-mail do convidado ({{3}}) como preenchimento manual.
-- Liga a variável ao campo de e-mail do destinatário, no mapeamento e no conteúdo do template.
UPDATE "WhatsAppTemplateVariable" v
SET "source" = 'RECIPIENT_EMAIL'
FROM "WhatsAppLocalTemplate" t
WHERE v."templateId" = t."id"
  AND v."companyId" = t."companyId"
  AND t."name" = 'kontal_convite_usuario'
  AND v."position" = 3
  AND v."source" = 'MANUAL';

UPDATE "WhatsAppLocalTemplate"
SET "content" = jsonb_set("content", '{variables,2,source}', '"RECIPIENT_EMAIL"'),
    "updatedAt" = NOW()
WHERE "name" = 'kontal_convite_usuario'
  AND "content" #>> '{variables,2,source}' = 'MANUAL';
