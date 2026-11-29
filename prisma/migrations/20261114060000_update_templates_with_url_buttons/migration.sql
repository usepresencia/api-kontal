-- Atualiza os templates padrão na tabela WhatsAppLocalTemplate com os botões de URL

UPDATE "WhatsAppLocalTemplate"
SET "content" = '{
  "name": "kontal_cobranca",
  "category": "UTILITY",
  "language": "pt_BR",
  "bodyText": "Olá, {{1}}! Segue o aviso de {{2}}, no valor de {{3}}, com vencimento em {{4}}. Clique no botão abaixo para pagar.",
  "bodyExamples": ["Maria", "Mensalidade de novembro", "R$ 1.250,00", "15/11/2026"],
  "buttons": [
    {
      "type": "URL",
      "text": "Pagar agora",
      "url": "https://app.kontal.com.br/pagar/{{1}}"
    }
  ],
  "variables": [
    { "source": "RECIPIENT_NAME" },
    { "source": "TITLE_DESCRIPTION" },
    { "source": "TITLE_AMOUNT" },
    { "source": "TITLE_DUE_DATE" }
  ]
}'::jsonb,
"updatedAt" = NOW()
WHERE "name" = 'kontal_cobranca' AND "language" = 'pt_BR';

DELETE FROM "WhatsAppTemplateVariable"
WHERE "templateId" IN (SELECT id FROM "WhatsAppLocalTemplate" WHERE "name" = 'kontal_cobranca')
  AND position = 5;

UPDATE "WhatsAppLocalTemplate"
SET "content" = '{
  "name": "kontal_convite_usuario",
  "category": "UTILITY",
  "language": "pt_BR",
  "bodyText": "Olá, {{1}}! Você foi convidado para acessar {{2}} no Kontal. Entre com o e-mail {{3}} e clique no botão abaixo para aceitar.",
  "bodyExamples": ["João Silva", "Empresa Exemplo Ltda", "joao@empresa.com.br"],
  "buttons": [
    {
      "type": "URL",
      "text": "Aceitar convite",
      "url": "https://app.kontal.com.br/convites"
    }
  ],
  "variables": [
    { "source": "RECIPIENT_NAME" },
    { "source": "COMPANY_NAME" },
    { "source": "MANUAL" }
  ]
}'::jsonb,
"updatedAt" = NOW()
WHERE "name" = 'kontal_convite_usuario' AND "language" = 'pt_BR';

DELETE FROM "WhatsAppTemplateVariable"
WHERE "templateId" IN (SELECT id FROM "WhatsAppLocalTemplate" WHERE "name" = 'kontal_convite_usuario')
  AND position = 4;
