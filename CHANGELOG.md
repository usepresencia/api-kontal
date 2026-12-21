# Changelog

All notable changes to this project will be documented in this file. See [standard-version](https://github.com/conventional-changelog/standard-version) for commit guidelines.

### [0.0.27](https://github.com/usepresencia/api-kontal/compare/v0.0.26...v0.0.27) (2026-12-21)

### Features

- **banking:** informar o banco de cada movimentação pendente ([ccfa353](https://github.com/usepresencia/api-kontal/commit/ccfa353502cb6ccfb5f99522234badcf54f35d43))
- **banking:** lançar o desconto de tarifa do Asaas como crédito na conta de tarifas ([ee5f2e1](https://github.com/usepresencia/api-kontal/commit/ee5f2e17d8512f4f9389a58fc3fb11d340bcfaf7))

### [0.0.26](https://github.com/usepresencia/api-kontal/compare/v0.0.25...v0.0.26) (2026-12-08)

### Features

- **asaas:** configurar a conta de tarifas da conexão ([#324](https://github.com/usepresencia/api-kontal/issues/324)) ([31fe26c](https://github.com/usepresencia/api-kontal/commit/31fe26c4c93be26351304fbde39a795005ea26e8))
- **banking:** API para o dono resolver as movimentações pendentes ([#315](https://github.com/usepresencia/api-kontal/issues/315)) ([f3439e3](https://github.com/usepresencia/api-kontal/commit/f3439e338851678b4eecb7b59c884e5c9a5be2b4))
- **banking:** avisar o dono das movimentações pendentes ([#314](https://github.com/usepresencia/api-kontal/issues/314)) ([d5ec2c0](https://github.com/usepresencia/api-kontal/commit/d5ec2c0e1c60f715408a01853c80625f7dc1e8c7))
- **banking:** casar as duas pontas de transferência entre bancos da empresa ([#335](https://github.com/usepresencia/api-kontal/issues/335)) ([a0ce944](https://github.com/usepresencia/api-kontal/commit/a0ce94481da2317e76d493ac379f8bca8f98d003))
- **banking:** classificar transferências e estornos das movimentações ([#333](https://github.com/usepresencia/api-kontal/issues/333)) ([69a1f09](https://github.com/usepresencia/api-kontal/commit/69a1f09cf7c57057e924fb4778867f5af6b9ce53))
- **banking:** conciliar as entradas do banco com os títulos abertos do pagador ([#299](https://github.com/usepresencia/api-kontal/issues/299)) ([acc2daa](https://github.com/usepresencia/api-kontal/commit/acc2daa3fb353ffe30bc5a04ca32fb7957ed0355))
- **banking:** conciliar e criar título a pagar nas saídas a terceiros ([#322](https://github.com/usepresencia/api-kontal/issues/322)) ([98445e5](https://github.com/usepresencia/api-kontal/commit/98445e5b9a974685821220e7475925ed3c8bff7e))
- **banking:** criar o título pelo histórico do pagador e baixar no mesmo ato ([#313](https://github.com/usepresencia/api-kontal/issues/313)) ([976225e](https://github.com/usepresencia/api-kontal/commit/976225ea25c36ab9aacbb2e135b44284c4d34417))
- **banking:** guardar sugestões e o estado das pendências de movimentação ([#312](https://github.com/usepresencia/api-kontal/issues/312)) ([1d036b4](https://github.com/usepresencia/api-kontal/commit/1d036b486b9aca1e84ab90e2e8cd7b696033bc5b))
- **banking:** lançar a transferência com a conta escolhida pelo dono ([#334](https://github.com/usepresencia/api-kontal/issues/334)) ([84ef1ac](https://github.com/usepresencia/api-kontal/commit/84ef1ac942e5765f47ee8a808f68b2c6b18b4879))
- **banking:** lançar as tarifas do banco na conta de tarifas ([#325](https://github.com/usepresencia/api-kontal/issues/325)) ([7bf55e3](https://github.com/usepresencia/api-kontal/commit/7bf55e3e9c50d6a306918522e55e5d51929481a2))
- **banking:** ler o extrato e os pagamentos do Asaas como movimentações ([#298](https://github.com/usepresencia/api-kontal/issues/298)) ([a155b11](https://github.com/usepresencia/api-kontal/commit/a155b11f054b26a1100a1e87985cde3b607c5fea))
- **banking:** ligar a baixa por cobrança à movimentação do extrato ([#301](https://github.com/usepresencia/api-kontal/issues/301)) ([54e62aa](https://github.com/usepresencia/api-kontal/commit/54e62aabbc471653142291f01a33a430f0cf770e))
- **banking:** ligar a ponta de transferência que chega depois de resolvida ([#336](https://github.com/usepresencia/api-kontal/issues/336)) ([535fb3b](https://github.com/usepresencia/api-kontal/commit/535fb3bd194d3c2607e0f6d3894f9ea41ad2bfca))
- **banking:** registrar as movimentações do banco sem duplicidade ([#297](https://github.com/usepresencia/api-kontal/issues/297)) ([f37278f](https://github.com/usepresencia/api-kontal/commit/f37278f2661e9b678fb57377d6e735d1e4ed292d))
- **banking:** reprocessar tarifas paradas e registrar pendência como tarifa ([#326](https://github.com/usepresencia/api-kontal/issues/326)) ([0076a09](https://github.com/usepresencia/api-kontal/commit/0076a09ef01aa04f7bafac0640038ab63d3d2ae7))
- **banking:** resolver saídas pendentes pela API ([#323](https://github.com/usepresencia/api-kontal/issues/323)) ([09bca54](https://github.com/usepresencia/api-kontal/commit/09bca54a4eabcdfea818610a8a8239b35cd2d072))
- **banking:** sincronizar o extrato e conciliar os pagamentos sem cobrança do Kontal ([#300](https://github.com/usepresencia/api-kontal/issues/300)) ([b358f98](https://github.com/usepresencia/api-kontal/commit/b358f983718456785d47f952bd13db402fcb87be))
- **banking:** traduzir as saídas e o favorecido do extrato do Asaas ([#321](https://github.com/usepresencia/api-kontal/issues/321)) ([a0d4829](https://github.com/usepresencia/api-kontal/commit/a0d48296350c800070af3fd947a767dd4844eabc))
- **notifications:** aceitar aviso de movimentação pendente sem título ([#311](https://github.com/usepresencia/api-kontal/issues/311)) ([0c42fb7](https://github.com/usepresencia/api-kontal/commit/0c42fb79465a5d8c86f3a932646890eeeaa31788))
- **notifications:** enviar o aviso de movimentação pendente por template no WhatsApp ([#311](https://github.com/usepresencia/api-kontal/issues/311)) ([917e63d](https://github.com/usepresencia/api-kontal/commit/917e63d1ae6f67eab01c460525f338e51b50828b))
- **whatsapp:** padronizar templates por público e enviar lembretes só com cobrança ([#293](https://github.com/usepresencia/api-kontal/issues/293)) ([e295214](https://github.com/usepresencia/api-kontal/commit/e295214762bb8529f5a98b17d6058bf6ffb3b393))

### [0.0.25](https://github.com/usepresencia/api-kontal/compare/v0.0.24...v0.0.25) (2026-12-04)

### Features

- **acesso:** ler e gravar o acesso e o plano da empresa no workspace do Firestore ([#290](https://github.com/usepresencia/api-kontal/issues/290)) ([5e1b299](https://github.com/usepresencia/api-kontal/commit/5e1b2993f81b954089ca52493c7ab816d7fd8875))

### [0.0.24](https://github.com/usepresencia/api-kontal/compare/v0.0.23...v0.0.24) (2026-12-03)

### Features

- **assinatura:** ler o plano da assinatura do Kontal no Firestore ([#287](https://github.com/usepresencia/api-kontal/issues/287)) ([124c36e](https://github.com/usepresencia/api-kontal/commit/124c36e86c135c9f882d37d5bcd6ce1faa845e5b))

### [0.0.23](https://github.com/usepresencia/api-kontal/compare/v0.0.22...v0.0.23) (2026-11-29)

### [0.0.22](https://github.com/usepresencia/api-kontal/compare/v0.0.21...v0.0.22) (2026-11-29)

### Features

- **auth:** aceitar somente o access token do auth ([#273](https://github.com/usepresencia/api-kontal/issues/273)) ([33ce526](https://github.com/usepresencia/api-kontal/commit/33ce5269ddb3f9137402b0d84363280a50194c84))
- **convites:** criar a senha do convidado com código de uso único ([#271](https://github.com/usepresencia/api-kontal/issues/271)) ([5d4b92a](https://github.com/usepresencia/api-kontal/commit/5d4b92a05f10b6fe07611dfda6b2528eabd58c5b))

### [0.0.21](https://github.com/usepresencia/api-kontal/compare/v0.0.20...v0.0.21) (2026-11-18)

### Bug Fixes

- **deps:** corrige vulnerabilidades altas do npm audit ([7f30d7c](https://github.com/usepresencia/api-kontal/commit/7f30d7c6d3f70eb17aa6d4f386f0d8049967bd5e))
- **deps:** regenera o lock com npm 10 para o npm ci do CI ([e6573d8](https://github.com/usepresencia/api-kontal/commit/e6573d8a275b1baec339733e40d02130d7b02b90))
- mantém exports de tipos usados em assinaturas públicas ([5128f35](https://github.com/usepresencia/api-kontal/commit/5128f3574d684bb86fafb4b5ec3b2c89af74fef3))

### [0.0.20](https://github.com/usepresencia/api-kontal/compare/v0.0.19...v0.0.20) (2026-11-17)

### Features

- **whatsapp:** envia a imagem de prévia do link junto do botão de site ([022f648](https://github.com/usepresencia/api-kontal/commit/022f6484910dac6b40d1767f5084f6dc1cf73549))

### [0.0.19](https://github.com/usepresencia/api-kontal/compare/v0.0.18...v0.0.19) (2026-11-17)

### Features

- **notificacoes:** dá contexto e tom humano aos textos do e-mail ([20d84b7](https://github.com/usepresencia/api-kontal/commit/20d84b7c09ffc107c006d9ac76f84be15f69b7a6))
- **notificacoes:** envia o template de e-mail com as variáveis da notificação ([95a4ad7](https://github.com/usepresencia/api-kontal/commit/95a4ad71147f1f421ee3a2fedf7ec664f1ab2b48))
- **notificacoes:** mostra os detalhes do e-mail uma informação por linha ([1d3d4f3](https://github.com/usepresencia/api-kontal/commit/1d3d4f3c8b2dfe92d7593cdc88812cb6a7b58b88))
- **notificacoes:** saúda por horário no e-mail com bom dia, boa tarde e boa noite ([4a2d631](https://github.com/usepresencia/api-kontal/commit/4a2d6315fefb6d5c496e050cc03008cfbed3c680))

### Bug Fixes

- **notificacoes:** chama o fornecedor do e-mail pela razão social ([3b2b301](https://github.com/usepresencia/api-kontal/commit/3b2b301fd7d7e24978b334e86cb9658b435e4f7b))

### [0.0.18](https://github.com/usepresencia/api-kontal/compare/v0.0.17...v0.0.18) (2026-11-17)

### Features

- **consentimento:** envia o pedido do cliente pela fila de entregas ([c54ac17](https://github.com/usepresencia/api-kontal/commit/c54ac17f5b419b32c7877788bcc48e5f0aab3ecd))
- **consentimento:** pede o consentimento do membro ao aceitar o convite ([0414b58](https://github.com/usepresencia/api-kontal/commit/0414b58d76b96929b9db069cfadd60575ab9fa35))
- **notificacoes:** envia pelos campos do template e registra o motivo da falha ([b04cc7f](https://github.com/usepresencia/api-kontal/commit/b04cc7fc952a9dca712b676a820dfa61dae95c4b))
- **notificacoes:** mostra avisos de movimentação e o motivo da falha nos envios recentes ([2a09187](https://github.com/usepresencia/api-kontal/commit/2a09187380bf7cb34c499f8425edc9239dfb063c))
- **whatsapp:** lista todos os templates prontos em cada uso, com avisos ([5145259](https://github.com/usepresencia/api-kontal/commit/51452590db8960c2ef19899a9ca1af81c07e2743))
- **whatsapp:** revalida os vínculos dos templates no deploy ([5fd7e94](https://github.com/usepresencia/api-kontal/commit/5fd7e94319fc49e3d2797779d9621e28f8fa4538))

### Bug Fixes

- **whatsapp:** aceita vincular o template a qualquer uso pela API ([0b6a39e](https://github.com/usepresencia/api-kontal/commit/0b6a39e6ebcafb35ffe218e40b8a473f7a077335))
- **whatsapp:** mantém os vínculos válidos ao editar um template local ([621427b](https://github.com/usepresencia/api-kontal/commit/621427b806c590792bedeb2d0be2a3f11540876b))
- **whatsapp:** vincula os templates padrão uma vez só e registra cada mudança ([be3d2eb](https://github.com/usepresencia/api-kontal/commit/be3d2eba9ac22044006988f14aae49e91ee0b8b1))

### [0.0.17](https://github.com/usepresencia/api-kontal/compare/v0.0.16...v0.0.17) (2026-11-17)

### Bug Fixes

- **auth:** devolve uma sessão nova ao definir a senha pelo convite ([9b94efe](https://github.com/usepresencia/api-kontal/commit/9b94efeee0a3623fc74b172b735a7e7c354f545f))

### [0.0.16](https://github.com/usepresencia/api-kontal/compare/v0.0.15...v0.0.16) (2026-11-17)

### Bug Fixes

- **convites:** repete conflitos de escrita do adaptador PostgreSQL ([6525098](https://github.com/usepresencia/api-kontal/commit/6525098b5f19235b29fae4aa32dcd26f736df07a))
- **parties:** nomeia cliente, fornecedor ou os dois conforme o tipo do cadastro ([7831dc8](https://github.com/usepresencia/api-kontal/commit/7831dc8e61e36d325422f2d9c22d01e29351f85b))
- **parties:** troca contraparte por cliente ou fornecedor nas mensagens ([e22db1b](https://github.com/usepresencia/api-kontal/commit/e22db1b396e656bee94bedc13129d15d6d50d450))

### [0.0.15](https://github.com/usepresencia/api-kontal/compare/v0.0.14...v0.0.15) (2026-11-17)

### Features

- **convites:** abre a sessão pelo link do convite e define a senha ([4582f80](https://github.com/usepresencia/api-kontal/commit/4582f80f825a61133b63376e4e5f13033cda4403))
- **convites:** gera o link do convite com token próprio ([5e5d6bc](https://github.com/usepresencia/api-kontal/commit/5e5d6bc980986d6fe3842196693d2c3b79d4198a))
- **convites:** grava o acesso ao Kontal na conta ao aceitar o convite ([4f5a6ad](https://github.com/usepresencia/api-kontal/commit/4f5a6ad508a31875126b2ca8eaeb10f3d5d40a56))
- **whatsapp:** guarda os links dos botões e o token do convite ([e532e87](https://github.com/usepresencia/api-kontal/commit/e532e87e68e3f6bb7fcee73f9b485000d95bbc47))
- **whatsapp:** mapeia o link do botão e exige o mapeamento das variáveis ([e309bc0](https://github.com/usepresencia/api-kontal/commit/e309bc0bc71b1cf9d65a93c72bc30d486bf62a06))
- **whatsapp:** migra templates e convites para o link do Kontal ([647e9f3](https://github.com/usepresencia/api-kontal/commit/647e9f362c4361d25f6065ff12d39c83d2e2a1fb))
- **whatsapp:** preenche o botão de link no envio dos templates ([a4247a4](https://github.com/usepresencia/api-kontal/commit/a4247a4d1f9231e793722653382ae1e7377ccf38))
- **whatsapp:** salva botões com o link do Kontal nos templates ([ab9a07a](https://github.com/usepresencia/api-kontal/commit/ab9a07ae18bd8ca0a288635eae78af2e1429b86e))

### Bug Fixes

- **convites:** devolve o papel que vale no aceite e trata o clique duplo no link ([a7a9569](https://github.com/usepresencia/api-kontal/commit/a7a956922b545554a15f37265140312f4d4f44f7))
- **convites:** marca o e-mail do convite como verificado ao entrar pelo link ([7e93042](https://github.com/usepresencia/api-kontal/commit/7e930422b56e2326ab8e4461da67c57b3f8d2c29))
- **convites:** o link só abre sessão de conta nova e o limite conta por convite ([c0a3777](https://github.com/usepresencia/api-kontal/commit/c0a37772f9824028dfe3a6489fb0f3b7d5c67968))
- **convites:** tira o limite por IP e devolve o id do convite no link ([3867c9c](https://github.com/usepresencia/api-kontal/commit/3867c9c5231701d3db14b819804a700fef3f9521))
- **links:** mantém o caminho do endereço do app nos links enviados ([73d11ca](https://github.com/usepresencia/api-kontal/commit/73d11ca284fdc7451a334a8728905cf6fcec9930))
- **logs:** esconde os tokens dos links públicos nos logs de erro ([3527d2c](https://github.com/usepresencia/api-kontal/commit/3527d2cd58497fbbffa5e40766b7364641f4ac30))
- **whatsapp:** corrige a posição do link e o mapeamento vazio na migração dos templates ([203cc21](https://github.com/usepresencia/api-kontal/commit/203cc210979cf6e4754e9edefa60578406d997ae))
- **whatsapp:** recusa na conversa template com botão de site ([9fe7c56](https://github.com/usepresencia/api-kontal/commit/9fe7c566cd62eb7f4e451230165d48b17680282f))
- **whatsapp:** versiona o script de migração dos links dos templates ([cefb819](https://github.com/usepresencia/api-kontal/commit/cefb8194b5af8cf762ed9686118e6a00b71bd83a))

### [0.0.14](https://github.com/usepresencia/api-kontal/compare/v0.0.13...v0.0.14) (2026-11-17)

### Features

- **provisionamento:** cria a empresa de um cliente do console com o dono ([6837c1c](https://github.com/usepresencia/api-kontal/commit/6837c1c2d7a942ce2ee92aae61b18d7e7401c21e))

### [0.0.13](https://github.com/usepresencia/api-kontal/compare/v0.0.12...v0.0.13) (2026-11-17)

### Bug Fixes

- **whatsapp:** liga o e-mail do convite padrão ao campo de e-mail do destinatário ([e51fb68](https://github.com/usepresencia/api-kontal/commit/e51fb688330dd487a79334a8897ac2068764aec6))

### [0.0.12](https://github.com/usepresencia/api-kontal/compare/v0.0.11...v0.0.12) (2026-11-16)

### [0.0.11](https://github.com/usepresencia/api-kontal/compare/v0.0.10...v0.0.11) (2026-11-16)

### Features

- **whatsapp:** monta os envios automáticos pelo mapeamento das variáveis ([e19e346](https://github.com/usepresencia/api-kontal/commit/e19e346ef0746f49bd8df2a964d9ef11d5040501))

### Bug Fixes

- **whatsapp:** aponta os botões dos templates padrão para o endereço do app ([b5f50e4](https://github.com/usepresencia/api-kontal/commit/b5f50e485cd56fee87823cca0f1f817269392dba))
- **whatsapp:** vincula os templates padrão aprovados pela Meta no primeiro envio ([6e7e047](https://github.com/usepresencia/api-kontal/commit/6e7e047c52501d98cfd9e306c1983b60dc8d90f2))

### [0.0.10](https://github.com/usepresencia/api-kontal/compare/v0.0.9...v0.0.10) (2026-11-14)

### Features

- **prisma:** adiciona migration para atualizar templates com botões de URL ([944fe98](https://github.com/usepresencia/api-kontal/commit/944fe980cbb2750ab0b3afee96d78e42e1688ebb))
- **whatsapp:** adiciona suporte e obrigatoriedade de botões URL em convites e cobranças ([3f28ec4](https://github.com/usepresencia/api-kontal/commit/3f28ec4cdfe56693454f7007d7530648e9a1a642))

### Bug Fixes

- **notifications:** remove parâmetro não utilizado em sendWithLink ([63d6d70](https://github.com/usepresencia/api-kontal/commit/63d6d701ce6b5cf5042ae9b85cebfb8e4e30a876))
- **test:** adiciona retry com backoff contra deadlock no resetDatabase do e2e ([e100b2d](https://github.com/usepresencia/api-kontal/commit/e100b2d095cdfefbfcb081ec99f0beed8ec7016b))
- **whatsapp:** adiciona template padrão de convite de usuário ([c71af76](https://github.com/usepresencia/api-kontal/commit/c71af7657db04087745b9613cf938da5693a583a))

### [0.0.9](https://github.com/usepresencia/api-kontal/compare/v0.0.8...v0.0.9) (2026-11-14)

### Features

- **cobrancas:** adiciona a página pública de pagamento ([661c64f](https://github.com/usepresencia/api-kontal/commit/661c64ffbd9e0f50a8040c93ea092b6f4643a5db))
- **cobrancas:** adiciona a porta do gateway do Asaas e o simulador ([219b2ba](https://github.com/usepresencia/api-kontal/commit/219b2ba9d6d06cacb4cdf6048762b0d487c84de4))
- **cobrancas:** adiciona a simulação de pagamento para desenvolvimento ([f951169](https://github.com/usepresencia/api-kontal/commit/f951169dcb3ead111e24265b37c4bedc8cf9b01f))
- **cobrancas:** adiciona o adaptador HTTP do Asaas ([4bc97b3](https://github.com/usepresencia/api-kontal/commit/4bc97b388bfa948de659ca375dbc4f0165dbb585))
- **cobrancas:** adiciona o esquema das cobranças do Asaas e o meio boleto ([14d8362](https://github.com/usepresencia/api-kontal/commit/14d8362eaa939e8e0b0871b78d1ed3cd1d7a0794))
- **cobrancas:** conecta a conta Asaas de cada empresa ([e57ef77](https://github.com/usepresencia/api-kontal/commit/e57ef773b8861ae665ae057759509a7ae05c18d9))
- **cobrancas:** corrige o histórico padrão e reprocessa baixas pendentes ([3833d88](https://github.com/usepresencia/api-kontal/commit/3833d88846222e158cf9170a3b63f15f539f5667))
- **cobrancas:** dá baixa automática nos pagamentos do Asaas ([547f155](https://github.com/usepresencia/api-kontal/commit/547f15571072e5fb21cb96da237ee2dc99df52a2))
- **cobrancas:** envia o link de pagamento pelo template e pelo e-mail ([a69160e](https://github.com/usepresencia/api-kontal/commit/a69160e8fac5e0eee342aa95f620f8da6546e4f4))
- **cobrancas:** expõe as opções de cobrança para o formulário de título ([4c451f0](https://github.com/usepresencia/api-kontal/commit/4c451f06163065d6c05f16dfc7c573789eb1d26b))
- **cobrancas:** gera, atualiza e cancela a cobrança do título ([f32b702](https://github.com/usepresencia/api-kontal/commit/f32b70275008faeb0c71fd22bbf40e8036428ae8))
- **cobrancas:** recebe o webhook do Asaas com token por empresa ([dd46e26](https://github.com/usepresencia/api-kontal/commit/dd46e265c207dec51a761b1e4880cf2a58527a9a))
- **cobrancas:** reconcilia cobranças e verifica o histórico padrão ao ativar ([4604df7](https://github.com/usepresencia/api-kontal/commit/4604df78df23c7fb820d80a917199518898d884d))
- **consentimento:** adiciona descadastro de e-mail por link assinado ([ccb8469](https://github.com/usepresencia/api-kontal/commit/ccb8469ae9771171f910d39ba6a70d629da10551))
- **consentimento:** adiciona o modelo de consentimento por canal ([58af9bd](https://github.com/usepresencia/api-kontal/commit/58af9bd4dac1afb5071736c4dce33ad29e5a4159))
- **consentimento:** pede consentimento de WhatsApp ao cadastrar a contraparte ([f6c2484](https://github.com/usepresencia/api-kontal/commit/f6c2484a7b3e681d398356b325ba17bac8436744))
- **consentimento:** permite ao dono corrigir o consentimento no cadastro ([5341ece](https://github.com/usepresencia/api-kontal/commit/5341ece357164669e581cb1f49b3e389145090c0))
- **consentimento:** trata aceite, recusa e parada pelos botões do WhatsApp ([639c884](https://github.com/usepresencia/api-kontal/commit/639c884fa277f3ae4598f64c00594b66af3b8223))
- **lembretes:** adiciona API de regras de lembrete por empresa ([8216c58](https://github.com/usepresencia/api-kontal/commit/8216c58e709c1880a667ed5debfa909047fe7a2f))
- **lembretes:** adiciona regra pura de data-alvo e validação ([8a23d0e](https://github.com/usepresencia/api-kontal/commit/8a23d0e6b17b41b55c518dfd7ba82624f2ccade6))
- **lembretes:** agenda e enfileira lembretes de vencimento todos os dias ([561d671](https://github.com/usepresencia/api-kontal/commit/561d6711c2e4417f7e0a95d5a0263ea4e70cbb2b))
- **lembretes:** avisa o dono e o cliente quando um título é criado ou baixado ([a0040ca](https://github.com/usepresencia/api-kontal/commit/a0040ca30ffe4e1ef748afc4fe769e91eec561f8))
- **lembretes:** envia lembretes de contas a receber à contraparte ([1407467](https://github.com/usepresencia/api-kontal/commit/140746784d43e05074e1dee0179658b444a81f35))
- **lembretes:** escolhe o template de cada regra ([0d45415](https://github.com/usepresencia/api-kontal/commit/0d45415d44e7bdbebeb2982a47a8b6ea6b5d77d4))
- **lembretes:** lista o histórico de envios de lembrete ([6b56f14](https://github.com/usepresencia/api-kontal/commit/6b56f14fbd6561925c1a8b29d38e72078aeb969c))
- **lembretes:** valida e envia lembretes de contas a pagar ao dono ([fbaa7ba](https://github.com/usepresencia/api-kontal/commit/fbaa7bab142f4937db0232b3e8dce414f78fe7c1))
- **notificacoes:** guarda o título de origem em cada notificação ([aae0fbd](https://github.com/usepresencia/api-kontal/commit/aae0fbd1c5672b46f093dcc8936fa9c04862b23f))
- **prisma:** adiciona regras de lembrete e vínculos de entrega ([43c779e](https://github.com/usepresencia/api-kontal/commit/43c779e2b24dde6a5fa712aa0fc1a2afea64933a))
- **whatsapp:** permite editar as respostas automáticas de consentimento ([8ff0121](https://github.com/usepresencia/api-kontal/commit/8ff012144491c1670b9ba6e0bada90575988fc9f))
- **whatsapp:** provisiona os templates e respostas padrão ao conectar ([50371c5](https://github.com/usepresencia/api-kontal/commit/50371c54a053f31ab0d7d2643770f7402f5248d2))

### Bug Fixes

- **cobrancas:** fecha as lacunas da revisão final na baixa, na conferência e nas pendências ([e69d722](https://github.com/usepresencia/api-kontal/commit/e69d7224c62ed137f22051049818bf93cf803cd1))
- **cobrancas:** responde com objeto quando não há integração ou cobrança ([30cbc17](https://github.com/usepresencia/api-kontal/commit/30cbc17cff2114532028772131a5f3903d30f75c))
- **cobrancas:** usa o dia do fuso de negócio no pagamento simulado do Asaas ([b919eef](https://github.com/usepresencia/api-kontal/commit/b919eef11251e28ef3ee0ed866ad8aff31ef3492))
- **consentimento:** aplica o clique a todas as contrapartes com o mesmo telefone ([e1ea13c](https://github.com/usepresencia/api-kontal/commit/e1ea13c5a7e35c9b0ae61279ddce9a1a2ed849df))
- **lembretes:** aviso ao dono usa o template escolhido na regra ([b1e609e](https://github.com/usepresencia/api-kontal/commit/b1e609efb9a97cad7260fead0db1db35fa1d1d55))
- **lembretes:** remove import não usado ([1474c6b](https://github.com/usepresencia/api-kontal/commit/1474c6b1810b8b773f97c4b596ea00f7c42499b3))

### [0.0.8](https://github.com/usepresencia/api-kontal/compare/v0.0.7...v0.0.8) (2026-11-13)

### Features

- **convites:** envia convites por vários canais com telefone do convidado ([e92e5b8](https://github.com/usepresencia/api-kontal/commit/e92e5b8d6f827b6c4e04b93d6753f5505ea455db))
- **notificacoes:** entrega por canal via fila com preferências ([e7301c2](https://github.com/usepresencia/api-kontal/commit/e7301c2c661b0eae2dc67e37ac10af47a8a65a2a))
- **prisma:** adiciona modelos e migrations de WhatsApp, mensagens e convites ([b6182f8](https://github.com/usepresencia/api-kontal/commit/b6182f891e04367b5cdb9d89bf18ab9f7125e0dc))
- **whatsapp:** adiciona domínio, clientes Evolution e Meta e serviços ([bfa15e5](https://github.com/usepresencia/api-kontal/commit/bfa15e583148f3dad1398344a80c2941ccdf7d32))
- **whatsapp:** expõe conexões, templates, conversa e webhooks ([c03e4d8](https://github.com/usepresencia/api-kontal/commit/c03e4d8c08979b5d502aa567273730028ed5c581))

### Bug Fixes

- **deps:** sincroniza peer TypeScript no lockfile do CI ([7970167](https://github.com/usepresencia/api-kontal/commit/7970167ed14b7145dd5505238387340db1961e9f))
- **whatsapp:** alinha o e2e ao serviço de envio e ao telefone do convite ([28856a0](https://github.com/usepresencia/api-kontal/commit/28856a03b4088590553f316734052c6aaf267fa0))
- **whatsapp:** informa o telefone no convite que aguarda a janela ([90d1838](https://github.com/usepresencia/api-kontal/commit/90d1838e21bd2bfc14da350394a58a2c3badbf7f))

### [0.0.7](https://github.com/usepresencia/api-kontal/compare/v0.0.6...v0.0.7) (2026-11-08)

### Features

- **perfil:** integra dados pessoais, convites e notificações ([af0d17f](https://github.com/usepresencia/api-kontal/commit/af0d17fbb0e8255d913fe20a370ff08f865b5b02))

### Bug Fixes

- **deps:** sincroniza peer TypeScript no lockfile do CI ([d0b7228](https://github.com/usepresencia/api-kontal/commit/d0b72284e95393f6f217d9ddb70e0554538a186f))

### [0.0.6](https://github.com/usepresencia/api-kontal/compare/v0.0.5...v0.0.6) (2026-10-24)

### Bug Fixes

- **scripts:** troca os travessões dos nomes do plano de tecnologia ([e050856](https://github.com/usepresencia/api-kontal/commit/e0508569cea93394150664d7dca82111e3f2c810))
- **series:** troca a numeração (n) pela referência de mês/ano no título ([75d5079](https://github.com/usepresencia/api-kontal/commit/75d5079b958fbebe3b6de82825afc91fe8247a52))
- **series:** troca o formato da referência para "Ref.: mês/ano" ([1e741e7](https://github.com/usepresencia/api-kontal/commit/1e741e7b2a3ac7266e9e48c92cac449a2f61e987))

### [0.0.5](https://github.com/usepresencia/api-kontal/compare/v0.0.4...v0.0.5) (2026-10-20)

### Features

- **auth:** alinha os vínculos à claim kontalMemberships do Firebase ([0ea249b](https://github.com/usepresencia/api-kontal/commit/0ea249baee432632d0a3ab64f5979eb846c0bdab))
- **auth:** libera o Kontal a usuários com empresa e restringe a lista de empresas à plataforma ([2f9f5d7](https://github.com/usepresencia/api-kontal/commit/2f9f5d72476e4c659c6fd740276a2a26f303df96))
- **provisioning:** adiciona a regra de conceder e revogar acesso por claim ([a7a85b3](https://github.com/usepresencia/api-kontal/commit/a7a85b3dcd47156bf84aa799485ea32a082e213e))
- **provisioning:** expõe POST /provisioning/access e a revogação ([9caf502](https://github.com/usepresencia/api-kontal/commit/9caf50207937ec3496759cacc84fc430b2c9f058))
- **provisioning:** persiste os eventos e integra o Firebase Admin e a chave de serviço ([2fdb60b](https://github.com/usepresencia/api-kontal/commit/2fdb60bfd9c22ad117db97a3fb5340f9019a3bbc))
- **scripts:** adiciona o plano de contas padrão de empresa de tecnologia ([dfd5097](https://github.com/usepresencia/api-kontal/commit/dfd509740b71ea0334e5726b43b0b24241671ff5))
- **scripts:** aplica o modelo de plano pelos serviços de domínio ([11c3da5](https://github.com/usepresencia/api-kontal/commit/11c3da5204cd9c46a112064a05aff095f5e1cec0))
- **scripts:** provisiona a Presencia Ltda com plano de contas e acesso dos sócios ([95aee91](https://github.com/usepresencia/api-kontal/commit/95aee91a7c561ba3a6c9689fee97dfc7033a5e6a))

### [0.0.4](https://github.com/usepresencia/api-kontal/compare/v0.0.3...v0.0.4) (2026-10-19)

### [0.0.3](https://github.com/usepresencia/api-kontal/compare/v0.0.2...v0.0.3) (2026-10-19)

### Features

- **app:** conecta AppModule, bootstrap e remove o scaffold inicial ([72a67df](https://github.com/usepresencia/api-kontal/commit/72a67df634b40c530e5410ccc379209ef6aa72d4))
- **auth:** adiciona FirebaseAuthStrategy, guard global e decorator @Public ([4dfdef2](https://github.com/usepresencia/api-kontal/commit/4dfdef2b363aa7a40e86aea3ff9310d410a4ecde))
- **auth:** adiciona isolamento por empresa com resolver de papel e decorators ([e4c48de](https://github.com/usepresencia/api-kontal/commit/e4c48de571679b630360e87c8d1929d63a8b15bb))
- **auth:** adiciona PlatformStaffGuard, @Roles e RolesGuard ([d850016](https://github.com/usepresencia/api-kontal/commit/d8500163db40094a22132deeb4b1f21ab96b892b))
- **auth:** adiciona services de sessão e empresas acessíveis, rotas de auth e healthcheck ([052a96a](https://github.com/usepresencia/api-kontal/commit/052a96a50ff67731071197105f6c4a091276c09d))
- **auth:** extrai o token Bearer e a verificação Firebase ([9aeb1f5](https://github.com/usepresencia/api-kontal/commit/9aeb1f5082c9bd1edeb6c78b8b1d3cfc875f874d))
- **auth:** extrai provisionamento de usuário, papel de plataforma e montagem do SessionUser ([49e602c](https://github.com/usepresencia/api-kontal/commit/49e602cf4a6b5e785d574015ec98495011dc93c4))
- **auth:** inicializa o Firebase Admin com entry points modulares ([3bfe823](https://github.com/usepresencia/api-kontal/commit/3bfe823aac43211eb18c0b13dfd8cbbf22b1f543))
- **billing:** adiciona casos de uso de planos e contas ([ce67d43](https://github.com/usepresencia/api-kontal/commit/ce67d43706541aad827e9e35e9b7229cbbdd6326))
- **billing:** adiciona categorias de DRE e de balanço nas contas ([492cbd5](https://github.com/usepresencia/api-kontal/commit/492cbd53aff63884de678b835b002e7a22a7e778))
- **billing:** adiciona natureza das contas e bloqueia conta em uso ([29c5902](https://github.com/usepresencia/api-kontal/commit/29c5902c983c5b803b7f3068261c88568232d9f7))
- **billing:** adiciona o comportamento de custo nas contas de despesa ([718c0b4](https://github.com/usepresencia/api-kontal/commit/718c0b4d65f8b0e17fae7baa9714a698190781b7))
- **billing:** adiciona rotas de planos e contas ([c3271cc](https://github.com/usepresencia/api-kontal/commit/c3271cc174cc36f8f73ed94773e3e32dbad7ac10))
- **billing:** permite escolher o plano de contas padrão da empresa ([0419746](https://github.com/usepresencia/api-kontal/commit/04197461599958580d0745226adaeff684666868))
- **billing:** permite mover a conta para outro pai recodificando a subárvore ([d23bd09](https://github.com/usepresencia/api-kontal/commit/d23bd0950fed0a7e249a7bb31e56ab0e10ac0367))
- **companies:** adiciona casos de uso de empresa e logo ([3b65737](https://github.com/usepresencia/api-kontal/commit/3b657374847096780ffacf18491be84129b92f41))
- **companies:** adiciona rotas de empresa, endereço e logo ([4711640](https://github.com/usepresencia/api-kontal/commit/47116404363034b4ec1e3a6bc6fd18a7cc7e2157))
- **config:** adiciona variáveis opcionais do Cloudinary (todas ou nenhuma) ([7b1ba7a](https://github.com/usepresencia/api-kontal/commit/7b1ba7a8bf1e18d615713d25652f3f55a195a4bf))
- **config:** valida variáveis de ambiente com Zod 4 ([10d1ff4](https://github.com/usepresencia/api-kontal/commit/10d1ff411872181d09eafa326796ed902a486a25))
- **domain:** adiciona a baixa com juros, multa, desconto e perda ([5584e5b](https://github.com/usepresencia/api-kontal/commit/5584e5b00da15e1a1cbeab4bb06c099487831e50))
- **domain:** adiciona a série e o cronograma de parcelado e recorrente ([733d40a](https://github.com/usepresencia/api-kontal/commit/733d40ab2dc39f20a18d269a4da7a6fe69fb4efd))
- **domain:** adiciona as regras do fechamento de período e da apuração do exercício ([839c78d](https://github.com/usepresencia/api-kontal/commit/839c78d478f9ede98dd0395348651dfe72e142ab))
- **domain:** adiciona as regras do lançamento manual e do seu estorno ([f991029](https://github.com/usepresencia/api-kontal/commit/f991029ddf5701b6bf900093975f2b7875ad108d))
- **domain:** adiciona cadastro completo da empresa, endereço e paginação ([2564e1b](https://github.com/usepresencia/api-kontal/commit/2564e1b7825345935189076f0e236c8e198a1655))
- **domain:** adiciona categorias de DRE e de balanço e valores com sinal ([dabfe12](https://github.com/usepresencia/api-kontal/commit/dabfe12ae8ea508d64a8821c800ab6fbf8011e65))
- **domain:** adiciona código, política de hierarquia e entidades do plano de contas ([bba1916](https://github.com/usepresencia/api-kontal/commit/bba1916851f0defb5b32a0640696aa9a841e759f))
- **domain:** adiciona códigos de erro de caixa, ativo, implantação e fechamento ([e3d9228](https://github.com/usepresencia/api-kontal/commit/e3d92282a43c9c76c174a5820d64b2593cd33154))
- **domain:** adiciona códigos de erro de empresa, plano de contas e logo ([b70908a](https://github.com/usepresencia/api-kontal/commit/b70908a04a7c59fc91409b5d9789dc86eebd3fbc))
- **domain:** adiciona códigos de erro de relatórios e lançamento manual ([b6591b5](https://github.com/usepresencia/api-kontal/commit/b6591b5722560b88ac601665ffd4861008efa140))
- **domain:** adiciona códigos de erro de título, baixa, preset e série ([bb3d8da](https://github.com/usepresencia/api-kontal/commit/bb3d8da33930b3437c6a7448369b9aa4421b74fd))
- **domain:** adiciona entidades e interfaces de repositório ([021d5aa](https://github.com/usepresencia/api-kontal/commit/021d5aa03b5b715c646c9593dcb04abd33298b99))
- **domain:** adiciona ErrorCode e DomainError ([56fd6e2](https://github.com/usepresencia/api-kontal/commit/56fd6e23a7bf27dbe6bb57411e9a418ef8a5bd18))
- **domain:** adiciona Money em centavos e relógio de negócio ([2925638](https://github.com/usepresencia/api-kontal/commit/29256388dbafbbc1aae8adc9a334d93def6a715c))
- **domain:** adiciona natureza das contas e compatibilidade por papel ([e91a939](https://github.com/usepresencia/api-kontal/commit/e91a93933ffb73947924d18dbc35236fdcc94ec0))
- **domain:** adiciona o cálculo do balancete de verificação ([e99fa59](https://github.com/usepresencia/api-kontal/commit/e99fa5912e7916f7cea01f72781d6941429696e0))
- **domain:** adiciona o cálculo do balanço patrimonial ([d2ed733](https://github.com/usepresencia/api-kontal/commit/d2ed733ca2247a531f0b7071da976cf1854fa33c))
- **domain:** adiciona o cálculo do DRE gerencial com margem de contribuição ([d4ef6c9](https://github.com/usepresencia/api-kontal/commit/d4ef6c91cf54972a735ac605d29b061f57524cea))
- **domain:** adiciona o cálculo do DRE por função e a árvore de contas ([2231567](https://github.com/usepresencia/api-kontal/commit/2231567887ccb55f0345919bcd8172a70e0e36f7))
- **domain:** adiciona o lançamento contábil e a política de postagem ([b6c5cc7](https://github.com/usepresencia/api-kontal/commit/b6c5cc7c4df039eb8e50be15fafbf81c4360c63d))
- **domain:** adiciona o preset (atalho de lançamento) e sua interface ([65c64a1](https://github.com/usepresencia/api-kontal/commit/65c64a1149a8dfb1736ae4f47a0b22f434f5efe6))
- **domain:** adiciona o título com saldo, perda e campos travados ([fd68c27](https://github.com/usepresencia/api-kontal/commit/fd68c27ce3e053cf53b3f9a2faed8a4da1d0db91))
- **domain:** adiciona papéis, matriz de permissões e papel efetivo de plataforma ([9089408](https://github.com/usepresencia/api-kontal/commit/9089408b1b27d752d35cd323e9beb648c8c4371c))
- **domain:** adiciona validação de CNPJ, CEP e UF ([d4e9ac8](https://github.com/usepresencia/api-kontal/commit/d4e9ac8345740e91934766b735935a830454b134))
- **ledger:** adiciona a consulta de lançamentos do razão ([f1dec15](https://github.com/usepresencia/api-kontal/commit/f1dec15e81afad84d4a7de6dfb5c6480ba61931d))
- **ledger:** adiciona a conta de destino para compra de ativo em títulos e séries ([c9224f0](https://github.com/usepresencia/api-kontal/commit/c9224f0ace1cc5f4a4c52f4bad494900fe646da5))
- **ledger:** adiciona a reabertura de período e recusa excluir baixa de período fechado ([06618aa](https://github.com/usepresencia/api-kontal/commit/06618aac96cfccd50cf698d379a1228aedf87358))
- **ledger:** adiciona a trava de período e os tipos de lançamento de apuração ([eb8d829](https://github.com/usepresencia/api-kontal/commit/eb8d829bab8fab18f288f84216dfa959abb8ca3a))
- **ledger:** adiciona casos de uso de baixa com encargos, estorno e leitura ([c5b8ed9](https://github.com/usepresencia/api-kontal/commit/c5b8ed9109b0f354a4b7c3f9dce9c2ca950f5e7c))
- **ledger:** adiciona casos de uso de preset ([f1290c8](https://github.com/usepresencia/api-kontal/commit/f1290c81ed43006e762988fca156306780ea93a7))
- **ledger:** adiciona casos de uso de série parcelada e recorrente ([66befce](https://github.com/usepresencia/api-kontal/commit/66befce8a17cccef4b319de8183e145900a81e4b))
- **ledger:** adiciona casos de uso de título e baixa por perda ([7d66338](https://github.com/usepresencia/api-kontal/commit/7d6633874e0c1e74de50c0bae4a80c111d1c8270))
- **ledger:** adiciona filtros de pagamento e tipo do título em GET /entries ([eaf97f9](https://github.com/usepresencia/api-kontal/commit/eaf97f94f6e78c31429c4e1d6f61173863e50bbf))
- **ledger:** adiciona o fechamento de período com apuração do exercício e a consulta ([bcacb7b](https://github.com/usepresencia/api-kontal/commit/bcacb7bde1191afadf88f182dd6c36f0f375c74e))
- **ledger:** adiciona o lançamento manual balanceado e o seu estorno ([d7ee675](https://github.com/usepresencia/api-kontal/commit/d7ee675e0f32401156953a6ea6301290dcf7082b))
- **ledger:** adiciona o título de implantação com saldo em aberto e data mínima das baixas ([095d126](https://github.com/usepresencia/api-kontal/commit/095d12655984d187d5d5eac312bae80a05308c78))
- **ledger:** adiciona rotas de preset e primitivas de valor e data ([503cb10](https://github.com/usepresencia/api-kontal/commit/503cb108a9c7c071aeeaaa383f06b6e42acbf544))
- **ledger:** adiciona rotas de título, baixa e série ([59669ce](https://github.com/usepresencia/api-kontal/commit/59669ce032b1de65d82079c16f084eacbee34930))
- **logging:** adiciona correlationId, serializador seguro e ErrorLogWriter ([7d2a616](https://github.com/usepresencia/api-kontal/commit/7d2a6164e0e62f5a45fc9a0a410e9c54730697bc))
- **media:** adiciona assinatura de upload e validação de URL do logo (Cloudinary) ([08ed617](https://github.com/usepresencia/api-kontal/commit/08ed617ce85fa8bec48d203afa78b520198d0163))
- **parties:** adiciona a entidade de contraparte ([faffc93](https://github.com/usepresencia/api-kontal/commit/faffc93844f3ed9c814c89856fd57b5c78d99a99))
- **parties:** adiciona o documento, o tipo e os erros da contraparte ([4dfb6dc](https://github.com/usepresencia/api-kontal/commit/4dfb6dccc4d50b7fb7ce66e88b41e7a54ef808db))
- **parties:** expõe os endpoints de contraparte e o papel de plataforma em /auth/me ([81dc4ca](https://github.com/usepresencia/api-kontal/commit/81dc4ca86f4127ed638aefda38531757fd408aa0))
- **parties:** persiste a contraparte e exige o vínculo nos títulos ([7baa0d9](https://github.com/usepresencia/api-kontal/commit/7baa0d9c99409dbf33e23080869f440e17187d21))
- **persistence:** adiciona a unidade de trabalho do razão e a escrita de lançamentos ([0ec8038](https://github.com/usepresencia/api-kontal/commit/0ec8038be72dc0d899b0d55f399c22da7bf9a7fb))
- **persistence:** adiciona contas do plano e agregações do razão para relatórios ([e5f1f16](https://github.com/usepresencia/api-kontal/commit/e5f1f16eb9af9deedb887908f6a82debd914db93))
- **persistence:** adiciona repositório Prisma de empresas ([764c5ce](https://github.com/usepresencia/api-kontal/commit/764c5cea946f24c3052c88e9d25cd403a24aad40))
- **persistence:** adiciona repositório Prisma de presets e consulta de contas ([adb6ef9](https://github.com/usepresencia/api-kontal/commit/adb6ef983a03c623b8d2d9ba5821910a6fc8da3c))
- **persistence:** adiciona repositórios Prisma de planos e contas ([8b3b84e](https://github.com/usepresencia/api-kontal/commit/8b3b84e536cbabf3b85d2d79229db0a3b5c15510))
- **persistence:** adiciona repositórios Prisma e PersistenceModule ([85217c0](https://github.com/usepresencia/api-kontal/commit/85217c0e64a6b1a69ac4f833b2a4726b2f9fa1a3))
- **persistence:** adiciona repositórios transacionais e de leitura de títulos e baixas ([1f72b2b](https://github.com/usepresencia/api-kontal/commit/1f72b2b491a91ba92c0cc0e5156c7a2c8922f28c))
- **persistence:** adiciona repositórios transacional e de leitura de séries ([96989a0](https://github.com/usepresencia/api-kontal/commit/96989a0595a581f8f380ac6695bae78f2cea6642))
- **presentation:** adiciona filtro global de exceções, CodedHttpException e ZodValidationPipe ([69bc818](https://github.com/usepresencia/api-kontal/commit/69bc81812ca11caeb3718ce29756184a82f4ac99))
- **presentation:** adiciona PlatformAdminGuard e primitivas de paginação ([fac9ee2](https://github.com/usepresencia/api-kontal/commit/fac9ee228c1bc71476ca97959d8ba5174fc783d6))
- **reports:** adiciona o cálculo e as agregações do fluxo de caixa ([045a9a1](https://github.com/usepresencia/api-kontal/commit/045a9a1e692cc9bf5d6e1c943babb15051f4f559))
- **reports:** adiciona o caso de uso e a rota do balancete ([8f99541](https://github.com/usepresencia/api-kontal/commit/8f99541b312a2ab1cc40e960a422f31fb235a8bd))
- **reports:** adiciona o caso de uso e a rota do balanço patrimonial ([5ee9f27](https://github.com/usepresencia/api-kontal/commit/5ee9f27db330f2508919902fe88399969a4de96e))
- **reports:** adiciona o caso de uso e a rota do DRE ([0f0c59d](https://github.com/usepresencia/api-kontal/commit/0f0c59d2ec9f9102acef191c7c8360cb60ba9cad))
- **reports:** adiciona o caso de uso e a rota do DRE gerencial ([919a1c3](https://github.com/usepresencia/api-kontal/commit/919a1c393d1c7fd5afc1c4c58ad6cb55480b254b))
- **reports:** adiciona o caso de uso e a rota do fluxo de caixa ([e85f10a](https://github.com/usepresencia/api-kontal/commit/e85f10ad512b881f114951679c4bb045bb38fc58))
- **reports:** adiciona o livro diário paginado por dia ([19ffb75](https://github.com/usepresencia/api-kontal/commit/19ffb75c05512a19617d78ac8feefc0790eb9d3e))
- **reports:** adiciona o razão da conta por lançamento e por dia ([4a17bcc](https://github.com/usepresencia/api-kontal/commit/4a17bcce68e8b57128fb689ca502ee360bc34e9b))
- **reports:** exclui os lançamentos de apuração do DRE e do DRE gerencial ([fb2e11d](https://github.com/usepresencia/api-kontal/commit/fb2e11d23e52fb2b62ccc4c450be45ab4cffd96b))

### Bug Fixes

- **billing:** serializa criar e mover conta e grava o mover de forma atômica ([5399703](https://github.com/usepresencia/api-kontal/commit/5399703367a9112d3d6ded3f71f2328ed191c816))
- **parties:** trata a corrida de documento, valida a série ao estender e protege a mudança de tipo ([9fa40f6](https://github.com/usepresencia/api-kontal/commit/9fa40f6e5c3d4dafa34ac2ce0f3e850acab4325f))
- renomeia commitlint.config para .cjs (pacote ESM) ([525cd45](https://github.com/usepresencia/api-kontal/commit/525cd45ec6ed24d3fde41dde7b9e8399224a21d7))
- sincroniza package-lock com o npm 10 do CI ([c4a68cf](https://github.com/usepresencia/api-kontal/commit/c4a68cf7218eea53d7f5e7bf36b52dd8d31572df))

### 0.0.2 (2026-09-26)

### Bug Fixes

- regenera package-lock.json (estava fora de sincronia) ([5329897](https://github.com/usepresencia/api-kontal/commit/5329897b485c0b522f4235bffb4561c5aa4a2b0d))
