# api-kontal

API do **Kontal** — gestão financeira e contábil para micro e pequenas
empresas do Simples Nacional e escritórios de contabilidade
terceirizados. NestJS 12 + Prisma 7 + PostgreSQL, no padrão de projeto
da `api-presencia`.

Substitui o backend Django (`accountflow-api`, no monorepo `grupo04`).

## Arquitetura

Camadas na raiz de `src/`: `domain` (entidades, papéis, erros,
interfaces de repositório; TypeScript puro), `application` (services),
`infrastructure` (Prisma, Firebase, guards, logging), `presentation`
(controllers, módulos, filtro global) e `config` (env com Zod).

- **Auth:** access token do auth no `Authorization: Bearer` (ver [Autenticação](#autenticação)).
  Acesso restrito a `INTERNAL_ADMIN` e `INTERNAL_BILLING`.
- **Empresa:** header `X-Tenant-Id` (= `companyId`). `INTERNAL_ADMIN` →
  `OWNER`; `INTERNAL_BILLING` → `SUPPORT` (somente leitura).
- **Imports:** alias `@/` mantendo o sufixo `.js`
  (`import { x } from '@/utils/x.js'`).

## Autenticação

O login é do auth (`AUTH_ISSUER`). A API valida o access token com `@usepresencia/auth`: assinatura,
emissor, audience `api-kontal`, escopo `api`, validade e `firebase_project` igual a
`FIREBASE_PROJECT_ID`. Token recusado responde 401, sem o escopo 403 e, se as chaves do auth não
puderem ser obtidas, 503. O ID token do Firebase não é aceito.

No `AUTH_CLIENTS` do auth, o client do Kontal precisa pedir as claims `kontalMemberships` e
`platformRole`: sem elas, os vínculos de origem claim são removidos no login. Um token vale até
10 minutos após logout, desativação ou mudança de acesso. Foto e telefone não vêm no token.

O pacote é privado: para instalar, exporte `NODE_AUTH_TOKEN` com um token do GitHub com escopo
`read:packages`. No GitHub, o pacote precisa liberar a leitura para este repositório.

## Recursos

- **Empresas** (plataforma, sem `X-Tenant-Id`): `POST/GET /api/v1/companies`, `DELETE /api/v1/companies/:id`
  (escrita só `INTERNAL_ADMIN`).
- **Empresa corrente** (`X-Tenant-Id`): `GET/PUT /api/v1/company` e o logo
  (`POST /company/logo/signature`, `PUT/DELETE /company/logo`).
- **Plano de contas** (`X-Tenant-Id`): `/api/v1/billing-plans` e `/api/v1/billing-accounts`, com hierarquia
  de até 5 níveis, código gerado e isolamento por empresa.
- **Paginação:** `page` e `pageSize` (padrão 10, máximo 100); resposta `{ items, page, pageSize, total }`.
- **Logo:** o front envia a imagem direto ao Cloudinary com a assinatura gerada pela API e depois informa
  a URL. Defina `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` e `CLOUDINARY_API_SECRET` juntas (sem elas,
  as rotas de logo respondem 503 `MEDIA_NOT_CONFIGURED`). Para limitar o tamanho do arquivo, configure um
  _upload preset_ no Cloudinary.
- **Desempenho:** leituras em uma query (`relationLoadStrategy: 'join'`) e listagens sempre paginadas; os
  testes e2e garantem que o número de queries não cresce com o número de linhas.

## Núcleo contábil

- **Presets** (`/api/v1/presets`): atalho de lançamento com as contas a receber, a pagar, de receita,
  de despesa e as de juros, descontos e perdas. Cada conta é validada pela natureza do papel.
- **Contrapartes** (`/api/v1/parties`, `X-Tenant-Id`): clientes (`CLIENT`), fornecedores (`SUPPLIER`) ou
  ambos (`BOTH`) do tenant, com CPF/CNPJ único por empresa, endereço opcional e o preset padrão dos seus
  títulos. Filtros `kind`, `isActive` e `search`; a exclusão é recusada se há títulos. Escrita só para
  quem escreve; `INTERNAL_BILLING` lê.
- **Títulos** (`/api/v1/titles`): a pagar (`EXPENSE`) e a receber (`INCOME`). Todo título tem `partyId`
  (contraparte do tipo compatível); sem `presetId` vale o preset padrão da contraparte. Tipo, valor,
  preset e emissão são imutáveis; a criação grava o lançamento de partida dobrada (competência = emissão).
- **Baixas** (`/api/v1/titles/:id/entries`, `/api/v1/entries`): pagamento com juros, multa e desconto
  (total = principal + juros + multa − desconto) e baixa por perda (`POST /titles/:id/write-off`).
  Excluir uma baixa ou um título posta o estorno; o razão nunca é alterado nem apagado.
- **Séries** (`/api/v1/title-series`): parcelado (2 a 60 parcelas) e recorrente (semanal, mensal ou anual,
  com fim por quantidade ou data, até 120 por série), gerados em lote.
- **Valores:** sempre texto com até 2 casas (`"1234.50"`); datas `YYYY-MM-DD`.
- **Consistência:** cada operação roda em uma transação que trava o título; se o lançamento falha, nada
  é gravado. Os testes e2e conferem que o razão fecha (débitos = créditos e saldos de controle = saldos
  em aberto).

## Relatórios e lançamentos manuais

- **Categorias nas contas** (`/api/v1/billing-accounts`): `dreCategory` (linha do DRE por função, CPC 26)
  em receitas e despesas e `balanceCategory` (circulante, não circulante, PL) nas patrimoniais. Contas sem
  categoria usam receita bruta, despesa operacional ou circulante e aparecem em `unclassified`.
- **DRE** (`GET /api/v1/reports/dre`): receita bruta, deduções, líquida, custo, lucro bruto, despesas
  operacionais, outros resultados, resultado financeiro, IR/CSLL e resultado líquido; `groupBy=month`.
- **Balancete** (`GET /api/v1/reports/trial-balance`): saldo anterior, débitos, créditos e saldo final com
  lado (`D`/`C`) por conta, até `maxLevel`, com as provas de fechamento.
- **Balanço patrimonial** (`GET /api/v1/reports/balance-sheet`): ativo e passivo circulante e não circulante,
  PL com o resultado acumulado ainda não apurado; ativo = passivo + PL.
- **Livro diário** (`GET /api/v1/reports/daily-journal`) e **razão da conta**
  (`GET /api/v1/reports/account-ledger`, por lançamento ou `groupBy=day`).
- **Lançamentos** (`/api/v1/journal-entries`): consulta com filtros, lançamento manual balanceado (contas
  analíticas do mesmo plano, fora das contas de controle de títulos) e estorno (`POST /:id/reverse`).
  Lançamentos são numerados e nunca editados nem apagados.
- **Regime:** competência pelo razão; todo relatório é de um plano (`billingPlanId`, opcional quando a
  empresa tem um só). Os testes e2e conferem a conciliação entre os relatórios.

## Caixa, gerencial, ativo, implantação e fechamento

- **Fluxo de caixa** (`GET /api/v1/reports/cash-flow`): entradas e saídas realizadas (baixas de pagamento, pelo
  valor realmente pago) por conta financeira, com `groupBy=month` ou `groupBy=day` (este com os pagamentos de
  cada dia). `GET /api/v1/entries` aceita `paidFrom`, `paidTo`, `titleType` e `billingAccountId`.
- **DRE gerencial** (`GET /api/v1/reports/management-dre`): custos variáveis, margem de contribuição, custos
  fixos, depreciação e resultado, fechando com o DRE contábil. Cada conta de despesa pode ter
  `costBehavior` (`VARIABLE`, `FIXED` ou `DEPRECIATION`); sem ele vale o padrão da categoria do DRE.
- **Compra de ativo:** `destinationAccountId` em títulos e séries a pagar lança a compra em uma conta de
  ativo (ou despesa) em vez da despesa do preset; o DRE não muda.
- **Implantação:** título com `isOpening`, `openingDate` e `settledAmount` lança só o saldo em aberto contra
  a conta de saldos iniciais (papel `openingBalance` do preset), sem alterar o DRE.
- **Fechamento de período** (`/api/v1/period-closings`): fecha um mês por vez, em sequência; lançamentos com
  data fechada respondem 409. O fechamento de dezembro apura o resultado do ano contra a conta de lucros
  acumulados; `DELETE /period-closings/latest` reabre o último fechamento e estorna a apuração.

## Como contribuir

Usamos [Commitizen](https://commitizen.github.io/cz-cli/) e
[Conventional Commits](https://www.conventionalcommits.org/pt-br/v1.0.0/).
Em vez de `git commit`, use:

```bash
npm run commit
```

Commits fora do padrão não passam no CI (`commitlint`).

## Provisionamento por outros sistemas

Com a chave `PROVISIONING_API_KEY` (cabeçalho `X-Service-Key`), o console do Presencia cria o acesso
dos clientes do plano Kontal. As rotas são idempotentes pela chave `eventId`.

- `POST /provisioning/companies` cria a empresa (pelo CNPJ), aplica o plano de contas de tecnologia
  e dá acesso de dono ao e-mail informado. O console só informa nome, CNPJ e dono; abertura, CNAE,
  regime, telefone e endereço entram com valores provisórios (`A informar`) para o dono completar em
  Meu perfil > Empresa.
- `POST /provisioning/access` e `POST /provisioning/access/revoke` dão e tiram o acesso a uma
  empresa que já existe.

## Convite com link

Cada convite tem um link próprio, `<KONTAL_WEB_URL>/convites/<token>`, enviado por e-mail e
WhatsApp. O token é guardado cifrado (`ENCRYPTION_KEY`) e pelo hash; reenviar gera outro e o
anterior deixa de valer.

- `GET /public/invitations/:token`: empresa, papel, e-mail mascarado e se o convidado cria a senha pelo link (`NEW`) ou entra pelo
  login (`PASSWORD`).
- `POST /public/invitations/:token/password-code`: somente para conta nova ou nunca usada (ativa,
  sem forma de entrar e sem acesso concedido). Cria a conta se preciso e devolve o código de
  redefinição de senha do Firebase. A tela do auth grava a senha em `POST /password/define` e abre
  a sessão; depois o convidado aceita o convite.

## Rodando localmente

```bash
cp .env.example .env        # preencher FIREBASE_* (service account)
docker compose up -d db
npm install
npm run prisma:deploy
npm run prisma:generate
npm run start:dev
```

## Testes

Metodologia TDD — testes escritos antes do código de produção,
especialmente na camada de tenant/membership e no motor de partida
dobrada.

```bash
npm run test
npm run test:watch
npm run test:cov
```

Testes e2e (Postgres real do `docker compose` e Firebase Auth/Firestore
Emulators, que o `npm run test:e2e` sobe e desliga sozinho; requer Java 21+):

```bash
docker compose up -d db && npm run prisma:deploy && npm run test:e2e
```

## Mensageria e WhatsApp

Para usar o template de e-mail das notificações, configure
`MAILTRAP_NOTIFICATION_TEMPLATE_UUID` com o UUID do template no Mailtrap. O template
recebe `titulo_email`, `preheader`, `categoria_notificacao`, `id_notificacao`,
`titulo_notificacao`, `resumo_notificacao`, `status_notificacao`, `greeting`, `nome`, `mensagem`,
`titulo_detalhes`, `detalhes`, `detalhes_html`, `url_acao`, `texto_botao`, `url_preferencias` e `ano`.
`detalhes` traz as informações do título numa linha, separadas por " · "; `detalhes_html` traz as mesmas, uma por linha, com o rótulo destacado, e deve ser usada com três chaves (`{{{detalhes_html}}}`) no template, porque já vem escapada. `greeting` é "Bom dia" (06:00–12:00), "Boa tarde" (12:01–19:00) ou "Boa noite", pelo horário de Brasília no momento do envio. Os dados vêm da entrega: título e descrição do aviso, categoria e status do evento,
ID da entrega, nome do destinatário e ano atual no fuso de São Paulo.
Para usuários, `url_acao` abre a home (ou o título com baixa pendente) e `url_preferencias` abre
`/meu-perfil?secao=notificacoes&painel=preferencias`, onde se desligam avisos por tipo e canal. Os
links não carregam credencial: quem não tem sessão passa pelo login.
Clientes/fornecedores recebem o descadastro assinado em `url_preferencias`, sem
ganhar acesso à empresa. Para a contraparte, `url_acao` leva ao pagamento
quando disponível; caso contrário, permite gerenciar os avisos. Sem esse UUID,
o envio continua em texto simples. Convites usam `MAILTRAP_INVITATION_TEMPLATE_UUID`
e suas variáveis próprias.

Os convites e as notificações externas usam uma outbox PostgreSQL gravada na mesma
transação do evento. O dispatcher encaminha os registros ao BullMQ (`outbound-messages`,
prefixo `kontal`) a cada dez segundos. O worker usa três tentativas com intervalo
exponencial, revalida empresa, acesso e preferências e registra o resultado no banco.
A resposta de criação/reenvio do convite informa `deliveryStatus: PENDING`; isso ainda
não significa que o provedor aceitou a mensagem. Jobs contêm somente o ID da entrega.

Configure `REDIS_URL` e inicie `docker compose up -d redis` no desenvolvimento.
`KONTAL_REDIS_PORT` permite outra porta local quando já houver Redis de outro projeto.
Use Redis persistente com política `noeviction` em produção. Sem Redis, a outbox
permanece pendente e pode ser retomada. Workers podem escalar com novas instâncias
da API; a identidade do job e a reserva atômica no banco evitam consumo concorrente.
O transporte é pelo menos uma vez: se o provedor aceitar uma mensagem e a resposta
se perder, uma repetição pode ocorrer. Não há garantia de envio externo exatamente uma vez.

`GET/PUT /notifications/preferences` edita as preferências da identidade autenticada,
compartilhadas entre suas empresas. Notificações automáticas por WhatsApp exigem
preferência habilitada. Convites por WhatsApp dispensam esse opt-in e usam o telefone
salvo na conta identificada pelo e-mail; o formulário não escolhe um número arbitrário.
Novos eventos para clientes/fornecedores devem reutilizar a outbox e os transportes,
com política própria de destinatário e autorização.

Para conectar via Evolution, configure `API_PUBLIC_URL` (incluindo `/api/v1`),
`EVOLUTION_API_URL`, `EVOLUTION_API_KEY` e `EVOLUTION_WEBHOOK_SECRET` (32+ caracteres).
As instâncias usam `kontal-<UUID>` e callback autenticado por segredo derivado para cada
conexão. Somente o proprietário gerencia a conexão da empresa.

A conexão oficial usa Embedded Signup do mesmo app Meta do Presencia. Configure
`META_APP_ID`, `META_APP_SECRET`, `META_CONFIG_ID`, `ENCRYPTION_KEY` (32 bytes em hexadecimal),
`WHATSAPP_ROUTER_URL` (base da api-presencia com `/api/v1`) e `WHATSAPP_ROUTING_SECRET`.
Autorize a origem da web Kontal no app Meta. O callback principal da Meta permanece no Presencia.
Antes de habilitar o Kontal, publique a migration e o roteador da api-presencia, com
o mesmo `WHATSAPP_ROUTING_SECRET` e `KONTAL_WHATSAPP_WEBHOOK_URL` apontando para
`<API_PUBLIC_URL>/webhooks/whatsapp/meta`. O registro compartilhado impede o mesmo
número de ser reservado pelos dois produtos. O roteador repassa somente sinais de
saúde da conexão e metadados mínimos de mensagens recebidas (ID, remetente e horário),
sem conteúdo ou contatos; o processamento contábil de mensagens recebidas será uma etapa separada.

No envio pela Meta, a última mensagem recebida do destinatário abre uma janela de
24 horas por conexão/empresa. Webhooks assinados atualizam esse horário de forma
monotônica: reentregas antigas, status de entrega, ecos de saída e horários futuros
não reabrem a janela. O worker consulta o horário no disparo, incluindo cada repetição.
Com janela aberta, envia texto livre; sem histórico ou com janela encerrada, usa template.
Uma recusa explícita de texto por janela fechada permite a tentativa com template;
falhas de rede não disparam uma segunda mensagem no mesmo processamento.
Mensagens enviadas pela empresa não renovam a janela.

Os templates usados em cada envio são os escolhidos em Meu perfil > WhatsApp > Templates.
Cada variável do corpo é preenchida pelo mapeamento (campo do Kontal ou texto fixo), e o
botão de site leva um link do Kontal (`<KONTAL_WEB_URL>/{{1}}`, com o link de acesso ou de
pagamento). Credenciais dos provedores e tokens cifrados nunca são retornados à web nem
armazenados nos jobs.

O teste real de fila é opcional e exige Redis local com namespace temporário próprio:
`TEST_REDIS_URL=redis://127.0.0.1:6379 npm test -- src/infrastructure/messaging/bull-message-queue.spec.ts`.

### Templates no perfil

O proprietário gerencia templates em Meu perfil → WhatsApp → Templates para
conexões Meta e Evolution: busca em tempo real, filtros, criação, edição,
duplicação, exclusão com confirmação e seleção do uso no campo de cada modelo.
As rotas `/company/whatsapp/templates` mantêm o isolamento por empresa e o
acesso exclusivo do proprietário. IDs Meta são numéricos; modelos locais usam UUID.

Na API oficial, catálogo, aprovação e status vêm da Meta. Os nomes têm namespace
do produto/empresa para separar catálogos em um mesmo WABA. Os exemplos de todas
as variáveis são obrigatórios antes da submissão. Templates de autenticação
continuam usando o formato OTP da Meta. A seleção é revalidada no envio e a
janela de 24 horas continua restrita ao fluxo Meta.

Na Evolution, os modelos são persistidos no Kontal por empresa e ficam `READY`
ao salvar, sem submissão ou aprovação na Meta. Permanecem salvos ao desconectar
e reconectar o número; a seleção de uso pertence à conexão e precisa ser refeita
após uma reconexão. Editar ou excluir limpa a seleção para evitar disparos com
uma configuração que foi alterada. O envio consulta o modelo selecionado,
preenche as variáveis com os dados do evento e usa a Evolution sem consultar a
janela de 24 horas. Sem modelo selecionado, conserva o texto padrão do evento.

Para convites, as quatro variáveis representam nome, empresa, e-mail e link.
Para notificações, são título, descrição e link. O vínculo aceita modelos de
utilidade compatíveis com essa quantidade de variáveis. As variáveis de ambiente
de template permanecem como fallback apenas no transporte Meta.

O editor aceita texto, cabeçalho, rodapé, mídia e botões estáticos. Imagens PNG/JPEG
têm limite de 5 MB; vídeos MP4 e PDFs, 16 MB. Na Meta, o upload é resumível e o
handle fica restrito ao servidor. Na Evolution, o upload temporário é validado
pelo conteúdo, limitado à conexão e copiado para o armazenamento privado do
modelo ao salvar; expirar o upload não invalida o modelo. A listagem nunca retorna
os dados binários. A Evolution aceita até três respostas rápidas ou dois botões
CTA (link/telefone), sem misturar respostas com CTA. Imagem pode acompanhar botões;
vídeo e PDF são enviados sem botões. Templates sem botões usam texto ou mídia.
Um resultado incerto no envio interativo não provoca um segundo envio em texto.

A migration `20261110010000_evolution_local_templates` cria somente a tabela de
modelos locais e sua relação com a empresa. Segue o fluxo normal de migrations
no boot da API pelo CD; não exige alterar a stack Evolution nem o pipeline.

No desenvolvimento, o Evolution pode ser acessado por túnel SSH local; neste
ambiente `EVOLUTION_WEBHOOK_ENABLED=false` desativa callbacks para localhost,
e a UI confirma o pareamento consultando o provedor. Em produção, a variável
padrão é `true`. O QR expira visualmente, mas a consulta continua enquanto a tela
estiver aberta, permitindo reconhecer um pareamento concluído no celular.

### Lembretes de vencimento

O proprietário define em Meu perfil → Notificações → Lembretes de vencimento
quando o Kontal avisa. Cada regra tem um momento (`BEFORE`, `ON_DUE` ou `AFTER`) e
dias (1 a 30; `ON_DUE` não usa dias), em até cinco regras por tipo, com um
template escolhido entre os compatíveis. Contas a pagar avisam os proprietários;
contas a receber avisam a contraparte do título. A empresa começa com o padrão
(pagar: 3 dias antes e no dia; receber: 3 dias antes, no dia e 3 dias depois) e
as rotas ficam em `/company/reminder-rules` e `/company/reminder-deliveries`,
exclusivas do proprietário.

Um job diário às 08:00 de São Paulo (BullMQ, no mesmo Redis da mensageria)
cria as entregas. Cada envio tem a identidade `título:momento:dias:destinatário`,
e a unicidade `(evento, canal)` impede repetição se o job rodar de novo ou se
recuperar a véspera. No envio, o título (em aberto, mesmo vencimento), a regra e o
consentimento são revalidados; se algo mudou, a entrega é cancelada. Contraparte
sem canal permitido gera um registro "Sem canal" no histórico, sem erro.

### Consentimento da contraparte

- **E-mail:** presumido. Todo e-mail leva um link assinado de descadastro
  (`/descadastro` na web, `POST /public/consent/unsubscribe/:token` na API) e os
  cabeçalhos `List-Unsubscribe` e `List-Unsubscribe-Post`. A chave do link deriva de
  `ENCRYPTION_KEY`; não há variável nova.
- **WhatsApp:** explícito. Ao cadastrar um cliente com telefone, e com o WhatsApp da
  empresa conectado, sai o pedido de consentimento (template `consent`) com os botões
  Aceito e Não quero. Só o clique em um botão altera o estado; texto digitado é
  ignorado. A contraparte é achada pelo telefone de quem enviou e pela conexão.
  Cada resposta traz o botão oposto (Parar lembretes, Receber lembretes) e usa as
  respostas automáticas da empresa, editáveis em Meu perfil → WhatsApp → Respostas.
- **Dono:** corrige o consentimento pelos checkboxes do cadastro; reativar quem optou
  por sair exige confirmação e o registro guarda a origem (`OWNER`).

Ao conectar o WhatsApp, o Kontal cria os templates padrão (pedido de consentimento,
lembrete de vencimento e aviso de atraso) e as respostas automáticas, sem
sobrescrever o que a empresa já editou. Na API oficial os templates seguem para
aprovação da Meta e só são vinculados depois de aprovados; a Meta pode reclassificar
um template como marketing, o que o torna incompatível até o dono ajustá-lo.

## Cobranças pelo Asaas

Cada empresa recebe na **própria conta Asaas**: o dono cola a chave em Meu perfil →
Integrações. O Kontal gera a cobrança dos títulos a receber, envia o link de pagamento
ao cliente e dá a baixa sozinho quando o Asaas avisa o pagamento.

- **Conexão** (`/company/integrations/asaas`, só `OWNER`): valida a chave, guarda-a
  cifrada com `ENCRYPTION_KEY` (contexto `<companyId>:asaas`) e **nunca a devolve** (a
  API mostra só os 4 últimos caracteres). O webhook é registrado no Asaas com um token
  por empresa; só o hash do token é guardado. Se o registro falhar, a resposta traz a
  URL e o token para colar no painel do Asaas. O dono escolhe a conta de caixa do plano
  que representa o saldo no Asaas e os meios aceitos (PIX, boleto, cartão de crédito).
- **Cobrança:** título a receber gera uma cobrança por título (`/titles/:id/charge`),
  ao criar o título (padrão da integração ou pedido do formulário) ou depois. Com um
  só meio, a cobrança já nasce nele; com vários, o cliente escolhe na página
  `/pagar/<token>` do web. Baixa manual cancela a cobrança (parcial: reemite com o
  saldo e o mesmo link); excluir o título também a cancela.
- **Webhook** (`POST /public/integrations/asaas/webhook/:integrationId`): autentica
  pelo cabeçalho `asaas-access-token`, grava o evento (dedupe por id) e responde 200.
  A fila processa: o Kontal consulta o pagamento no Asaas e dá a baixa pelo valor
  principal e pelos juros/multa (conta `interestIncome` do histórico padrão), no meio
  realmente usado e na conta de caixa da integração. A baixa acontece **uma única
  vez** por cobrança. Uma conferência horária recupera pagamentos cujo webhook se
  perdeu.
- **Pendências:** o que não pode ser lançado (falta a conta de juros no histórico
  padrão, período fechado, título já baixado, valor diferente do cobrado) vira uma
  pendência, avisa o dono (sino, e-mail e WhatsApp, repetindo a cada 24 horas) e abre
  no título, com a correção em um clique: copiar o vínculo de outro histórico padrão
  do plano, escolher uma conta compatível ou criar a conta padrão. Nada é vinculado
  sem a confirmação do dono; ao corrigir, as baixas pendentes são reprocessadas.
- **Mensagens:** lembretes e avisos de título criado levam o link como 5ª variável do
  template `kontal_cobranca` (conexões antigas sem esse template seguem com o aviso
  comum). O e-mail traz o link no texto e como ação, mantendo o descadastro.
- **Desenvolvimento:** `ASAAS_SIMULATED=true` troca o Asaas por um simulador em
  memória (recusado com `NODE_ENV=production`). Com ele a chave pode ser qualquer
  texto e o botão "Simular pagamento" do título dispara o mesmo fluxo do webhook real
  (`POST /company/integrations/asaas/dev/titles/:id/simulate-payment`).

Pendências conhecidas: botão de URL dinâmico no template (hoje o link vai no corpo da
mensagem), taxas do Asaas e antecipação de cartão como despesa, parcelamento no cartão
e cobrança de séries parceladas. Os nomes dos campos do Asaas (juros e multa chegam
somados em `interestValue`; não há campo de desconto pago) foram conferidos na
documentação, mas ainda **não** foram validados contra a conta Asaas real: valide em
sandbox antes de ligar em produção.
