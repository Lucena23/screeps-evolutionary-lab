# CHANGELOG
Registro aditivo; não alterar entradas antigas. Correções e novas decisões entram em novas entradas.

## 0.1.0 — 18/12/2026 — documentação inicial
- Pesquisa documental e protocolo científico anteriores incorporados como referência histórica.
- Adotada diretriz do usuário de Docker para banco e Prisma para aprendizado de ORM; PostgreSQL selecionado como banco relacional inicial (ADR-001, validação prática pendente).
- Criados Blueprint inicial, regras, checklist, backlog, contexto de agentes, modelo conceitual de dados, plano de conexões e templates de evidências.
- Definidos checkpoints curtos com confirmação explícita e separação entre IA da IDE, runtime do jogo e integração DeepSeek opcional.

## 18/12/2026 — Fundações locais (C01–C08)
- C01–C02: Projeto validado no ambiente Windows 10 Pro, Node.js v22.19.0, npm 10.9.3, Git 2.56.0, Docker Desktop 4.92.0 / Compose v5.5.1 e Screeps: World via Steam.
- C05: Repositório Git local e `.gitignore` validados (25 caminhos de teste aprovados).
- C06: Servidor privado Screeps (`40.8.1`, protocolo `14`) configurado em loopback `127.0.0.1:21025` e validado com cliente local.
- C07: TypeScript `6.0.3` e `@types/screeps@3.4.0` validados; `src/main.ts` compilado para `dist/main.js` e executado na colônia `AksurimLab` (`W5N8`, ticks 2250–2255).
- C08: PostgreSQL `18.7-trixie` em Docker (`screeps-world-postgres-1`) validado em `127.0.0.1:15432` com volume nomeado `screeps-world_postgres_data`, healthcheck `healthy` e conexão verificada.

## 0.2.0 — 18/12/2026 — Nova governança, limpeza de escopo e foco em produto real
- **Nova administração:** projeto reorganizado sob condução direta entre Joannderson Lucena e o agente de engenharia, reduzindo burocracia excessiva e priorizando entregas verticais funcionais.
- **Limpeza de ferramentas externas de IDE:** removidos `.github/copilot-instructions.md`, `.aiassistant/rules/screeps-world.md`, `docs/handoff/RELATORIO_DE_SESSAO.md` e o artefato residual `dist/index.js`. Retiradas todas as referências operacionais a agentes externos de IDE.
- **Reposicionamento de produto (`BLUEPRINT.md` v0.2.0):** explicitado o objetivo de aplicativo local executável fora da IDE capaz de conectar à conta Screeps, ler o histórico offline, compreender eventos/padrões e evoluir estratégias, com **DeepSeek** integrado exclusivamente como módulo analítico/consultivo interno no backend (`apps/lab-server`).
- **Diretriz estratégica registrada:** incluída a etapa obrigatória de estudo aprofundado de boas práticas e condutas de ação do grupo Screeps como ponto de partida da ação evolutiva antes da implementação de `B0`/`B1`.
- **Modelo de dados (`docs/architecture/MODELO_DE_DADOS.md`):** revisado e alinhado ao schema executável Prisma 7 em `apps/lab-server`.
- **PostgreSQL + Prisma 7 (`apps/lab-server`):** criados `prisma.config.ts`, `prisma/schema.prisma` (9 entidades: `Colony`, `SyncSession`, `ColonySnapshot`, `TelemetryEvent`, `PolicyVersion`, `Decision`, `Experience`, `StrategyEstimate`, `AiAnalysis`), `.env.example`, `src/db/database-url.ts`, `src/db/prisma.ts` e healthcheck real em `src/index.ts`. Aplicada migration `20261218211555_init_screeps_world_v1` em `screeps_world_dev`, validados `prisma validate`, `prisma generate`, `prisma migrate status`, `typecheck`, `build` (backend e jogo) e conexão real via `node dist/index.js`.
- **Git (`F1.3`):** criado commit inicial limpo `f1c27b3` na branch isolada `feature/fundacao-prisma-v1` após auditoria de segredos.
- **Estudo de condutas Screeps (`F2.1`):** consolidado `docs/research/ESTUDO_CONDUTAS_SCREEPS_V1.md` com constantes do jogo, arquitetura de papéis (bootstrap RCL 1 → static mining/hauling RCL 2+), consenso do meta atual da comunidade (2024–2026), restrições duras de sobrevivência, telemetria em `RawMemory` e tabela de parâmetros evoluíveis (`PolicyVersion`).
- **Colônia viva `B0` (`F2.2` — validada no laboratório privado):** implementada estrutura modular em `src/` (`policy/`, `colony/`, `roles/` e `main.ts`) com política parametrizável, corpo dinâmico, recuperação de emergência, proteção contra downgrade, defesa básica de Tower e telemetria compacta em `RawMemory.segments[0..1]`. Adicionado `esbuild` como devDependency para gerar bundle único CommonJS `dist/main.js` (`16.5 KB`), validado com `npm run typecheck`, `npm run build` e execução real na sala `W5N8` (`H:4 U:1`, `~1.3–1.88 CPU` nos ticks 2525–2650).
- **Coletor offline e ingestão PostgreSQL (`F2.3`):** implementados `apps/lab-server/src/telemetry/contracts.ts`, `private-db-adapter.ts` (leitura read-only de `RawMemory.segments[0..1]` no `db.json` local), `ingest-service.ts` (transação Prisma, upsert de `Colony`/`PolicyVersion`/`ColonySnapshot`, deduplicação idempotente de `TelemetryEvent` e detecção de lacunas em `SyncSession`), `retention-service.ts` (política de retenção de telemetria bruta preservando conhecimento aprendido) e CLI `npm run sync`. Validado em 2 execuções consecutivas sobre `W5N8` (`Tick=2807`, `EventosNovos=6`, `DuplicadosIgnorados=6` na 2ª execução; banco com `colonies=1`, `snapshots=1`, `events=6`, `policies=1`).
- **API local + Centro de Comando visual (`F2.4`):** implementados servidor HTTP loopback `127.0.0.1:4310` (`apps/lab-server/src/api/server.ts`, rotas `GET /api/health`, `GET /api/overview`, `POST /api/sync` e arquivos estáticos protegidos) e interface web standalone em `apps/lab-server/public/` (`index.html`, `styles.css`, `app.js`) com 4 abas (Cockpit, Histórico Offline, Cérebro Evolutivo e Consultor DeepSeek), gráficos SVG de Energia/CPU e auto-sync opcional. Validado com `typecheck`, `build` e teste ao vivo (`HTML 200`, `POST /api/sync` até o tick `8007`, 24 eventos no PostgreSQL, 0 lacunas). Commit `e5958a6`.
- **Motor Cognitivo `B1` + `L1` (`F3.1` + `F3.2` — validado ao vivo em `W5N8`):** criados `src/cognitive/context.ts`, `utility-b1.ts` e `learner-l1.ts` (política `l1-contextual-adaptive v0.2.0` ligada a `b0-survival-baseline v0.1.0`, Utility AI, exploração controlada 1/5 fora de emergência, recompensa atrasada em 100 ticks e atualização incremental de `Q(contexto, ação)`). Ingestão Prisma atualizada em `apps/lab-server/src/telemetry/ingest-service.ts` para popular `Decision`, `Experience` e `StrategyEstimate`. Validado ao vivo na sala `W5N8` com múltiplas decisões e evolução real de `Q` persistida no PostgreSQL.
- **Layout Console Fixo + Consultor DeepSeek Interno (`F3.3`):** profissionalizado o Centro de Comando (`100vh` com sidebar/topbar fixas, caixas `.console-scroll` com rolagem interna estilizada, cabeçalhos de tabela sticky e formatação legível de `context`/`alternatives` sem `[object Object]`). Criados `apps/lab-server/src/ai/env-loader.ts`, `src/ai/deepseek-advisor.ts` e rota `POST /api/ai/analyze` com modo `MOCK` determinístico e modo `LIVE` (DeepSeek API com validação de schema e contabilização de tokens/custo). Validado com `typecheck`, `build` e chamada real `POST /api/ai/analyze` (`mode: "mock"`) sobre os dados de `W5N8` gravando registro na tabela `AiAnalysis`. Commit `3e5b0fc`.
- **Knowledge Base do Consultor DeepSeek:** criado `apps/lab-server/src/ai/knowledge.ts` (constantes físicas do Screeps, restrições duras, faixas seguras e formato JSON estrito) e adicionada memória das últimas 3 análises (`previousAnalyses`) em `deepseek-advisor.ts` para evitar recomendações repetidas. Validado com `typecheck`, `build` e 1ª consulta real `deepseek-chat` (`COMPLETED`, `$0.001058`, 3 propostas estruturadas).
- **Auto-Planner RCL 2/3 (`src/colony/room-planner.ts`):** implementada criação automática de *Construction Sites* (a cada 50 ticks, fora de emergência) para Extensions em padrão xadrez ao redor do Spawn (5 no RCL 2, 10 no RCL 3), Containers adjacentes às Sources e 1ª Tower defensiva no RCL 3, emitindo `CONSTRUCTION_PLANNED` em `RawMemory`. Validado ao vivo na sala `W5N8` (`builder_12301` nascendo 1 tick após o planejamento). Commit `405cb87`.
- **Defesa Ativa + Static Mining/Hauling:** implementados `src/colony/defense-manager.ts` (priorização `HEAL > ATTACK`, Towers e `Safe Mode` automático sob ameaça ao Spawn emitindo `SAFE_MODE_ACTIVATED`), `src/roles/defender.ts`, `src/roles/miner.ts` (Static Miner até 5 `WORK`) e `src/roles/hauler.ts` (logística pura com fila de prioridade), com transição automática em `spawn-manager.ts` quando houver Containers e `energyCapacity >= 500`. Validado com `npm run typecheck` e `npm run build` (`dist/main.js`).
- **Launcher Standalone fora da IDE (`F4.1`):** criado `SCREEPS_WORLD_CommandCenter.bat` na raiz do projeto (formato `CRLF` ASCII) para verificar/subir o PostgreSQL Docker, iniciar o servidor local e abrir o Centro de Comando automaticamente no navegador com duplo clique. Commit `d39b253`.
- **Preparação MMO Read-Only (`F4.2` — pronta para ativação) + RCL 4:** criados `apps/lab-server/src/telemetry/screeps-http-adapter.ts` (somente `GET` com `X-Token`, timeout 15s e tratamento de `429`/`401`) e `adapter-factory.ts` (`SCREEPS_SOURCE_MODE="private"|"mmo"`), atualizados `server.ts`, `sync.ts` e `.env.example`. No jogo, adicionados planejamento automático de `Storage` (RCL 4) + até 20 Extensions em `room-planner.ts` e pre-spawning de Static Miners (`ticksToLive < 50`) em `spawn-manager.ts`. Validado com `npm run build` (`dist/main.js` 39.6 KB), `typecheck`/`build` do backend e `npm run sync` (`Tick=13667`, `0` lacunas).

## 0.3.0 — 18/12/2026 — Preparação documental para GitHub público
- `README.md` reestruturado em padrão de portfólio público com diagrama da arquitetura, capacidades reais, instruções de execução standalone e posicionamento como laboratório preparatório de Inteligência Artificial Adaptativa e Evolutiva.
- `docs/integrations/PLANO_DE_CONEXOES.md` sincronizado com os adaptadores reais implementados (`PrivateDbJsonAdapter`, `ScreepsHttpAdapter` e módulo DeepSeek interno com `Knowledge Base`).
- Auditoria de segurança confirmou ausência de credenciais, `.env` ou `.local-data/` no índice Git. Publicação inicial concluída em `origin/main` (`screeps-evolutionary-lab`).

## 0.3.1 — 19/12/2026 — Reciclagem de Defender + Infraestrutura no DeepSeek (Etapa 2)
- **Reciclagem inteligente (`src/roles/defender.ts`):** quando a sala permanece sem hostis por 150 ticks, o `defender` ocioso retorna ao `Spawn1` e executa `spawn.recycleCreep(creep)` devolvendo sua energia à economia e emitindo `CREEP_RECYCLED`.
- **Telemetria de infraestrutura (`ColonySnapshot.infrastructure`):** adicionada contagem real de `extensions`, `containers`, `towers`, `hasStorage` e `staticMiningActive` no snapshot do jogo, persistida via migration não destrutiva `add_snapshot_infrastructure` no PostgreSQL e enviada no `digest` do Consultor DeepSeek.
- **Governança de Propostas + Promoção Automática (`F3.4` / `F4.3`):** criada tabela `PolicyProposal` (migration `20261219141947_add_policy_proposals`), serviço `proposal-service.ts` com validação de faixas seguras, rota `POST /api/proposals/decide` (`approve`/`reject`/`standby`/`discard`), fila interativa na aba **Consultor DeepSeek** e `src/colony/policy-loader.ts` no jogo lendo `RawMemory.segments[2]` com ACK `POLICY_PROMOTED` e Auto-Rollback `POLICY_ROLLED_BACK`. Validado de ponta a ponta (`PENDING → STANDBY → APPLIED`, promovendo `l1-contextual-adaptive v0.2.1`, `dist/main.js` 44.7 KB). Commit `be168dd`.
- **Operação MMO (`F4.2`) + Isolamento por Ambiente + Auto-sync 60s:** estreia validada no Screeps World MMO (`shard3`, `W3S57`, `Lucena`). Isoladas todas as consultas do painel (`server.ts`) e do Consultor DeepSeek (`deepseek-advisor.ts`) por ambiente/colônia (`PRIVATE` vs `MMO`) e contextos reais observados; ajustado `Auto-sync` para `60s` automático no MMO (`120 GET/h`, abaixo do limite `360/h`); adicionado badge visual **`MMO (COMANDO ATIVO)`** quando `SCREEPS_MMO_WRITE_ENABLED="true"`. Commit `857c0b6`.
- **Proteção contra truncamento JSON no DeepSeek + Visão Projeto 2.0:** aumentado `max_tokens` para `1600` com detecção explícita de `finish_reason="length"` em `deepseek-advisor.ts`, reforçada postura crítica e concisão em `knowledge.ts`, e criado `docs/architecture/VISAO_IA_LOCAL_EVOLUTIVA.md` documentando o roadmap da IA Local 2.0 em projeto separado.
- **Hotfix validação `ok === 1` no `POST /api/user/memory-segment` (`proposal-service.ts`):** impede falso positivo caso a API do Screeps MMO retorne HTTP 200 com `{ error }` ao gravar no `segment 2`.

## 0.4.0 — 20/12/2026 — Operação MMO RCL 4, Console Colorido, Blindagem Pós-Safe Mode e Comparador Científico A/B
- **Console colorido no runtime Screeps + Catálogo Visual (`src/colony/console-logger.ts`):** implementada identidade visual HTML via `console.logUnsafe` com sanitização estrita (`escapeHtml`) por origem de evento (`[COMANDO · CENTRAL/DEEPSEEK]` verde, `[IA · DECISÃO B1/L1]` ciano, `[IA · EXPLORAÇÃO B1/L1]` amarelo, `[IA · APRENDIZADO L1]` roxo, `[INFRA · PLANNER / RECICLAGEM]` laranja, `[ALERTA · DEFESA / ROLLBACK]` vermelho e `[STATUS]` cinza discreto a cada 25 ticks), acompanhada do guia visual em `docs/assets/catalogo_cores_console_screeps.jpg`.
- **Blindagem pós-Safe Mode + Alinhamento B1/Economia (Frente A + B):**
  - `src/colony/room-planner.ts`: planejamento automático de `Ramparts` sobre estruturas críticas (`Spawn`, `Tower`, `Storage`) a partir do RCL 3.
  - `src/roles/builder.ts`: proteção imediata de Ramparts recém-construídas (`< 10k` hits) e fortificação com teto seguro por RCL (`100k` RCL 3, `250k` RCL 4, `500k` RCL 5+).
  - `src/colony/defense-manager.ts`: `tower.heal()` para curar creeps aliados feridos (prioridade `Atacar Hostil > Curar Aliado > Reparar Estruturas/Ramparts` mantendo 50% de reserva de energia na Tower).
  - `src/cognitive/utility-b1.ts`: `applyStrategicAction` convertido para ajustes relativos (`+1`/`-1`) preservando integralmente a `PolicyVersion` aprovada na Central de Comando.
  - `src/colony/spawn-manager.ts`: teto de no máximo `1` builder quando não há obras ativas (apenas manutenção/reparo), eliminando desperdício de energia.
- **Comparador Científico A/B + Preparação RCL 4 + Deploy MMO (Pacote 1–2–3):**
  - `apps/lab-server/src/analytics/policy-comparator.ts` + `server.ts` + `public/`: Placar Científico A/B na aba **Cérebro Evolutivo** comparando `PolicyVersion` promovidas (`n`, recompensa média `Q` com desvio padrão, progresso/tick, CPU média, energia média e emergências) com veredito objetivo (`MELHOROU` / `PIOROU` / `EMPATE TÉCNICO` / `DADOS INSUFICIENTES`).
  - `src/roles/hauler.ts`: `Storage` convertido em pulmão bidirecional (saca do `Storage` quando `Spawn`, `Extensions` ou `Tower` precisam de recarga rápida).
  - `src/colony/room-planner.ts`: planejamento gradual de estradas logísticas (`Spawn → Sources` e `Spawn → Controller`, 1 tile por ciclo de 50 ticks a partir do RCL 3, após Ramparts críticas).
  - `scripts/deploy-mmo.mjs` + `package.json` + `SCREEPS_WORLD_DeployMMO.bat` + `POST /api/deploy/mmo` (botão **Enviar Código MMO** no Centro de Comando): deploy local em 1 clique para a pasta do cliente Screeps MMO sem depender da IDE.
- **Planejador de terreno com distância real por caminho (`src/colony/room-planner.ts`):** `findCheckerboardSpot` agora valida distância real de caminhada via `PathFinder.search` (`<= radius + 2`) e prioriza áreas abertas (menos paredes adjacentes), impedindo que Extensions, Storage ou Towers sejam plantados atrás de rochas naturais.

## 0.5.0 — 21/12/2026 — DeepSeek Knowledge v2, Reserva Automática de W4S57 e Fortaleza Fase 6
- **Knowledge Base v2 do Consultor DeepSeek (`apps/lab-server/src/ai/knowledge.ts`):** adicionadas regras explícitas impedindo propor `targetHarvestersPerSource` quando `staticMiningActive === true`, esclarecendo que `workerBodyProfile` não afeta `hauler`/`miner`, e bloqueando propostas redundantes ou de Storage já em obra.
- **Reserver inteligente para `W4S57` (`src/roles/reserver.ts`, `body-builder.ts`, `spawn-manager.ts`, `main.ts`, `console-logger.ts`):** creep `[CLAIM, CLAIM, MOVE, MOVE]` (`1.300` energia) que reserva automaticamente `W4S57` (e qualquer sala marcada com Flag `RESERVE_<SALA>`), acumulando até `5.000` ticks e só nascendo novamente quando a reserva estimada cair abaixo de `2.500` ticks, com log colorido `[INFRA · RESERVA]`.
- **Fase 6 — Fortaleza Inteligente (`F6.1`, `F6.2`, preparo RCL 5):**
  - `src/colony/room-planner.ts`: suporte a Ramparts de gargalo guiadas por Flags (`RAMPART*`, removendo a flag ao plantar), além de 2ª Tower e até 30 Extensions automáticas no RCL 5.
  - `src/roles/defender.ts`: combate tático posicionado sobre Ramparts próprias adjacentes ao invasor e recuo automático para Rampart quando `< 50%` HP para receber cura da Tower.

## 0.6.0 — 21/12/2026 — Remote Mining em W4S57 e Links Automáticos RCL 5
- **Remote Mining em `W4S57` (`src/roles/remote-miner.ts`, `remote-hauler.ts`, `remote-defender.ts`, `reserver.ts`, `spawn-manager.ts`, `body-builder.ts`, `main.ts`):** coleta automatizada das 2 fontes da sala vizinha reservada (até `2 remoteMiner` + `2 remoteHauler` trazendo energia direto para o `Storage` de `W3S57`), proteção contra ping-pong de borda, bloqueio do `reserver` sob ameaça remota e **`remoteDefender`** automático (`2 TOUGH + 4 ATTACK + 7 MOVE + 1 HEAL`) para abater NPC Invaders / Invader Cores e liberar a retomada automática da sala remota.
- **Links Automáticos RCL 5 (`src/colony/link-manager.ts`, `room-planner.ts`, `hauler.ts`, `shared.ts`):** auto-planner planta automaticamente `Storage Link` + `Controller Link` ao atingir RCL 5; `runRoomLinks` teletransporta energia (`>= 400`) direto para o Controller; `hauler` abastece o `Storage Link` quando `Storage >= 5000`; `upgraders` sacam diretamente do `Controller Link`.
- **Logística dedicada de `remoteHauler` + UI/UX de RCL com `%` e ETA (`spawn-manager.ts`, `remote-hauler.ts`, `server.ts`, `public/`):** cada `remoteHauler` agora recebe `sourceId` dedicado (eliminando disputa entre 2 haulers pela mesma Source em `W4S57`); card **Tick / RCL** no Cockpit agora exibe barra de progresso, porcentagem exata, ritmo médio (`+/tick`) e tempo real estimado (ETA) para atingir o próximo RCL.

## 0.7.0 — 22/12/2026 — Mission Control Multi-Sala, Telemetria de Storage/Links/Remotas e Filtros de Auditoria
- **Telemetria expandida (`src/policy/types.ts`, `src/main.ts`, `apps/lab-server/src/telemetry/contracts.ts`):** snapshots agora incluem `storageEnergy` (saldo real no Storage), `links` (contagem de Links) e `remoteRooms` (reserva estimada e status de segurança de cada sala remota, ex.: `W4S57`).
- **Centro de Comando Multi-Sala + UI/UX Mission Control (`apps/lab-server/src/api/server.ts`, `public/index.html`, `public/app.js`, `public/styles.css`):**
  - Seletor multi-sala na topbar (`GET /api/overview?colonyId=...`) pronto para alternar entre `W3S57`, `W4S57` e futuras colônias GCL 2+.
  - Faixa de **Infraestrutura & Salas Remotas** no Cockpit (`Extensions`, `Towers`, `Containers`, `Links`, `Storage` em energia real e status de `W4S57`).
  - **Pill de Alerta pulsante** no topo quando houver hostil local/remoto ou `Safe Mode` ativo.
  - **Filtros rápidos por categoria** no Feed Completo de Telemetria (`Todos`, `Decisões`, `Aprendizado`, `Comandos`, `Infra`, `Alertas`).

## 0.8.0 — 22/12/2026 — Nascimento do AKSURIM ORION (Fase 1: Auditoria Cognitiva, IMC, FinOps e Calibração L1)
- **Calibração da régua `L1` para RCL 4–8 (`src/cognitive/learner-l1.ts`):** meta de progresso em 100 ticks agora escala dinamicamente por RCL (`200` → `450` → `900` → `1400` → `1800`) e pondera contextos `_BUILDING`, eliminando a saturação de recompensa no RCL 4+.
- **Motor de Auditoria Cognitiva, IMC e FinOps (`apps/lab-server/src/analytics/ai-audit.ts`, `server.ts`):** calcula Índice de Maturidade Cognitiva (`IMC 0–1000` em 4 eixos reais), evolução por quartis (`Q1..Q4`), contagem de vezes em que `L1` superou `B1`, maiores erros/acertos e controle financeiro FinOps real do DeepSeek (`US$`, `R$`, tokens e saldo do orçamento mensal).
- **Aba `ORION · Auditoria & FinOps` + Identidade AKSURIM ORION (`apps/lab-server/public/`):** nova tela dedicada no Centro de Comando exibindo IMC, FinOps, evolução trimestral e auditoria de erros/acertos.

## 0.9.0 — 22/12/2026 — AKSURIM ORION Fase 2: Motor de Surpresa Epistêmica, Grafo de Conhecimento e Bot Telegram
- **Schema Prisma + Migration não destrutiva (`20261223003027_add_orion_curiosity_knowledge_journal`):** criadas tabelas `OrionQuestion`, `OrionKnowledgeNode` e `OrionJournalEntry`.
- **Motor de Surpresa Epistêmica (`apps/lab-server/src/orion/curiosity-engine.ts`):** detecta automaticamente ativos ociosos ("peso morto" via `linkEnergyTotal`), quedas estatísticas, marcos inéditos de RCL e eventos PvP; consulta o Grafo de Conhecimento interno a custo `$0` antes de propor qualquer gasto; ao aprovar, grava nó estruturado e atualiza o FinOps.
- **Bot Telegram Bidirecional (`apps/lab-server/src/orion/telegram-bot.ts`):** envia dúvidas com previsão de custo (`US$` e `R$`), saldo investido e botões inline (`Aprovar / Depois / Negar`) validados estritamente pelo `TELEGRAM_CHAT_ID`.
- **Ativação imediata do Storage Link + Inventário de Links (`src/roles/hauler.ts`, `src/main.ts`):** reduzido threshold do `Storage Link` de `5.000` para `1.000` energia e adicionado `linkEnergyTotal` no snapshot para auditoria automática de utilização.
- **Hotfix porta local Windows/Hyper-V (`apps/lab-server/src/index.ts`, `server.ts`, `SCREEPS_WORLD_CommandCenter.bat`):** porta padrão migrada para `4810` (fora do range reservado `4280–4379` do WinNAT/Docker) com fallback automático (`4810 → 4820 → 8787`) em caso de `EACCES`/`EADDRINUSE`.

## 0.10.0 — 23/12/2026 — AKSURIM ORION Fase 3: Pulmão Autônomo 24/7, Login Seguro, Cérebro Neural SVG e Defesa Anti-Zero
- **Defesa Anti-Zeragem de Torres + Paladinos Ranged (`src/roles/hauler.ts`, `harvester.ts`, `upgrader.ts`, `builder.ts`, `defense-manager.ts`, `body-builder.ts`, `defender.ts`, `remote-defender.ts`):**
  - Sob ataque, Haulers sacam direto do `Storage` e colocam Torres (`< 90%`) em Prioridade #0; em paz, Torres `< 400 E` furam a fila e reparos pacíficos só consomem energia acima de `700 E`.
  - Modo "Bombeiro" em `harvester`, `upgrader` e `builder` sob ataque com Torre `< 200 E`, e trava de Auto-Safe Mode quando todas as Torres ficam sem energia sem Defender ativo.
  - `defender` e `remoteDefender` evoluídos para **Paladino Ranged + Heal** (`4× RANGED_ATTACK + 6× MOVE + 2× HEAL` = 1.400 E), disparando e se curando no mesmo tick e fazendo kiting contra inimigos melee.
- **Pulmão Autônomo 24/7 (`apps/lab-server/src/orion/daemon.ts`):** sincronização automática no backend a cada 60s (`ORION_AUTO_SYNC_SECONDS`) sem depender de navegador aberto, com alertas críticos imediatos no Telegram (`HOSTILE_DETECTED`, `EMERGENCY_RECOVERY`, `SAFE_MODE_ACTIVATED`, `POLICY_ROLLED_BACK`) e varredura contínua do Motor de Curiosidade.
- **Autenticação Segura + Webhook Telegram (`apps/lab-server/src/api/auth.ts`, `server.ts`, `telegram-bot.ts`):** login protegido com `scrypt` + `timingSafeEqual` + cookie `HttpOnly` assinado via HMAC-SHA256 (`GET /api/auth/me`, `POST /api/auth/login`, `POST /api/auth/logout`) e rota `POST /api/telegram/webhook` pronta para Cloudflare Workers.
- **Redesign ORION Mission Control + Cérebro Neural SVG (`apps/lab-server/public/`):** tela de Login integrada, indicador ao vivo do Daemon 24/7 na sidebar, Cérebro Neural SVG interativo reagindo em tempo real ao `IMC (0–1000)`, nós de conhecimento, dúvidas abertas e alertas hostis, e layout responsivo para celular.

## 1.0.0 — 23/12/2026 — AKSURIM ORION 24/7 na Nuvem (`orion.joannderson.com.br`), IMC v2 Científico e Prova de ROI Cognitivo
- **Hospedagem 100% Gratuita 24/7 (`apps/orion-cloud/` + Neon PostgreSQL AWS São Paulo):**
  - Migração integral (`pg_dump` → Neon) preservando 100% das 13 tabelas e todo o histórico de snapshots, eventos, decisões, experiências, análises e perguntas.
  - Deploy em **Cloudflare Workers + Static Assets + Cron Trigger (`*/1 * * * *`)** no subdomínio próprio com HTTPS **`https://orion.joannderson.com.br`** e Webhook do Telegram ativo.
- **IMC v2 Científico (Zero Inflação — 5 Eixos de 200 pts):** reformulado o Índice de Maturidade Cognitiva para pontuar apenas experiência real, superação comprovada `L1 > B1`, **conhecimento validado em prática (`STORED = 0 pts`)**, autocorreção real após erros e transferência multi-ambiente (travado em `40/200` com 1 laboratório).
- **Motor de Prova de ROI Cognitivo (`STORED → APPLIED → VALIDATED`):** rotas `/api/orion/questions/mark-applied` e `/api/orion/roi/evaluate` + auditoria automática no Cron 60s comparando energia média antes/depois para validar ganho real e registrar no Diário de Consciência.
- **Kill Switch (`VÍNCULO SCREEPS: ATIVO / PAUSADO`):** persistido em `"OrionSetting"` no Neon, acionável no topo da Central ou via comandos `/pausar`, `/retomar` e `/status` no Telegram.
- **Identidade Visual Aksurim Software + 4 Abas Limpas:** logo vetorial + `favicon.svg` exclusivos, aba principal `ORION · Consciência`, remoção da checkbox `Auto-sync` e unificação da antiga aba DeepSeek em `Evolução & Governança`, alerta hostil corrigido pelo tick real do jogo e `creepCount` real sincronizado.
- **Documentação v1.0:** `README.md` e `CHECKLIST.md` atualizados para o padrão de produto AKSURIM ORION.

## 1.1.0 — 24/12/2026 — Autonomia Tipo A (Auto-Aplicação Segura) + Sonhos de Engenharia Tipo B (Propostas TypeScript)
- **Tipo A — Execução Autônoma Segura (`apps/orion-cloud/src/orion-brain.ts`):** quando o ORION aprova uma dúvida cujo resultado é um ajuste seguro de parâmetro (`targetUpgraders`, `spawnEnergyReserveRatio`, `repairThresholdRatio`, `workerBodyProfile`, etc.), o próprio ORION envia automaticamente o comando ao Screeps (`RawMemory.segments[2]`, protegido por Auto-Rollback), marca `roiStatus = APPLIED`, registra `AUTO_APPLIED_TYPE_A` no Diário e notifica no Telegram.
- **Tipo B — Sonhos de Engenharia TypeScript (`orion-brain.ts`, `public/app.js`, `styles.css`):** quando a solução exige evolução de código, o ORION gera e persiste uma proposta completa em TypeScript (`targetFile`, `rationale`, `typescriptCode`) no Grafo de Conhecimento, notifica no Telegram e exibe o bloco de código com botão **Copiar TypeScript (1 clique)** para revisão conjunta humana + engenheiro antes de aplicar.

## 1.2.0 — 24/12/2026 — Expansão GCL 2 (`W4S57`), Turbo Pioneer até RCL 3 e Telemetria Multi-Sala
- **Conquista automática guiada por Flag (`src/roles/claimer.ts`, `pioneer.ts`, `spawn-manager.ts`, `body-builder.ts`):** ao detectar `CLAIM_<ROOM>`, a sala-mãe gera `claimer` (`700 E`), reivindica o Controller (`ROOM_CLAIMED`), planta automaticamente o `Spawn2` na Flag e envia 2 `pioneers` pesados (`1.200 E`) em modo **Turbo até RCL 3** (até erguer Spawn2, 1ª Torre e Portões Ramparts).
- **Estradas anti-portão (`src/colony/room-planner.ts`):** `planCoreRoads` evita traçar estradas sobre Flags `RAMPART*` (`cost = 255`), mantendo a logística interna longe dos portões defensivos.
- **Telemetria Multi-Sala round-robin (`src/main.ts`):** alternância automática de snapshots entre todas as salas próprias (`W3S57`, `W4S57`, ...) em `RawMemory.segments[0]` para monitoramento simultâneo no seletor multi-sala do ORION em `https://orion.joannderson.com.br`.
- **Ciclo cognitivo `L1` isolado por sala (`src/cognitive/learner-l1.ts`, `memory-cleaner.ts`, `types.ts`):** `pendingDecisionsByRoom` e `activeActionByRoom` permitem que `W3S57` (RCL 5) e `W4S57` (RCL 1+) aprendam em paralelo sem disputa de slot de avaliação.

## 1.3.0 — 24/12/2026 — Curiosidade Autêntica (Auto-Reflexão Livre) + Teto FinOps Diário ($0.01/dia)
- **Motor de Auto-Reflexão Livre (`apps/orion-cloud/src/orion-brain.ts`):** o ORION analisa o Raio-X completo de todas as salas, eventos e Grafo de Conhecimento existente para formular perguntas originais e inéditas dele (defesa, Ramparts, logística multi-sala, combate, arquitetura), sem depender de `if`s pré-programados.
- **Teto FinOps Diário rígido (`ORION_DAILY_BUDGET_USD = 0.01`):** bloqueia automaticamente novas reflexões se o gasto real nas últimas 24h atingir `$0.01` (máx. ~$0.30/mês) e consulta primeiro a memória interna (similaridade léxica contra `OrionKnowledgeNode`, incrementando `timesReferenced` a custo `$0` quando já sabe a resposta).
- **Controles na UI (`public/index.html`, `app.js`, `index.ts`):** interruptor `● CURIOSIDADE AUTÊNTICA: ATIVA / PAUSADA` (`POST /api/orion/curiosity/toggle`), botão `Refletir Agora` (`POST /api/orion/curiosity/reflect`) e saldo diário em tempo real no card FinOps.
- **Card "Atenção do Operador" multi-sala + Despoluição visual (`orion-brain.ts`, `public/`):** alerta no topo exibindo dúvidas `PENDING`, Sonhos de Código TypeScript novos (com botão `✓ Marcar visto`) e propostas pendentes identificando a sala (`[W3S57]`, `[W4S57]`, ...), badge numérico na sidebar e auditoria estatística recolhida em sanfona.
- **Hotfix telemetria multi-sala (`src/main.ts`):** limpeza automática de `roomReservations`/`remoteRooms` quando uma sala vira colônia própria (`controller.my === true`).

## 1.3.1 — 24/12/2026 — Fase 8.1: IMC v3 Global, Validador Estatístico de ROI e Defesa Fraterna
- **IMC v3 Global (`apps/orion-cloud/src/orion-brain.ts`):** consciência única do ORION agregando experiências avaliadas de todas as salas/ambientes MMO (não zera ao alternar entre `W3S57` e `W4S57`); Eixo 3 recalibrado sem inflação (`STORED=0`, `APPLIED=+3`, `VALIDATED=+12`, `ROI_FAILED=-5`).
- **Validador Estatístico de ROI endurecido (`evaluateKnowledgeRoiCloud`):** janela mínima elevada para `90 min` e `>= 25` snapshots pós-aplicação vs `>= 10` anteriores, exigindo ganho real em energia (`>= +4%`) ou recompensa `L1` (`>= +0.05`) e registrando `ROI_FAILED` no Diário quando degradar.
- **Defesa Fraterna + 1º Sonho Tipo B do ORION (`src/colony/spawn-manager.ts`, `src/main.ts`, `src/roles/pioneer.ts`):** `W3S57` envia Paladino `1.400 E` para socorrer salas irmãs sem Torre, suprimindo defenders locais suicidas e ativando modo evasivo para creeps civis.
- **Roadmap Fases 8–10:** gravado no `CHECKLIST.md` com metas científicas de curto, médio e longo prazo até o Mundo #2 (Paper-Trading).

## 1.4.0 — 24/12/2026 — Fase 8 Completa: Experimentos A/B Tipo A, Memória Vetorial `pgvector`, World Model Causal e Suíte `Vitest`
- **F8.2 — Experimentos A/B com Auto-Reversão (`OrionExperiment` em `orion-brain.ts`):** todo ajuste Tipo A gera experimento monitorado; após 30+ min e ≥ 15 snapshots, se a energia degradar ≥ 6%, o ORION reverte automaticamente para o valor anterior no Screeps, registra `AUTO_REVERT_TYPE_A` no Diário e notifica no Telegram.
- **F8.3 — Memória Vetorial Real (`pgvector` no Neon):** habilitada extensão `vector`, adicionada coluna `embedding vector(64)` em `OrionKnowledgeNode` (com backfill dos nós existentes) e busca semântica nativa por distância de cosseno (`<=>`) antes de qualquer consulta paga.
- **F8.4 — World Model Causal + Sensores Ricos (`cognitive-math.ts`, `src/main.ts`):** snapshot agora inclui `constructionSites` e `creepCounts` por papel; `analyzeCausalSignals` cruza combate, população, obras e energia simultaneamente.
- **F8.5 — Núcleo Matemático Puro + Suíte `Vitest` (`apps/orion-cloud/src/cognitive-math.ts`, `tests/cognitive-math.test.ts`):** provas automatizadas para IMC v3, Validador de ROI, Vetorização Semântica 64d e World Model Causal, além de rota silenciosa `/api/orion/questions/purge-pending`.

## 1.5.0 — 24/12/2026 — Fase 9 Completa: Núcleo Cognitivo Agnóstico (`packages/orion-core`), Evolução A/B sem LLM e Destilação `$0`
- **F9.1 (`packages/orion-core/src/contracts.ts`):** contratos 100% puros e agnósticos de domínio (`DomainObservation`, `PolicyParameterSpec`, `DomainReadAdapter`, `DomainWriteAdapter`) — zero acoplamento ao Screeps, prontos para qualquer ambiente (Paper-Trading, Cloud Ops, etc.).
- **F9.2 (`src/welford.ts`, `src/policy-evolver.ts`):** estatística incremental de Welford (`mean`, `variance`, `stdDev`, `UCB1`), mutação controlada de parâmetros em faixas seguras e Comparador A/B Científico Estratificado (`INSUFFICIENT_DATA | PROMOTE | HOLD | ROLLBACK`) operando a custo `$0`.
- **F9.3 (`src/knowledge-distiller.ts`):** motor de destilação de conhecimento que executa regras condicionais multi-domínio localmente a custo `$0` com reforço adaptativo de confiança.
- **Evidência automatizada (`tests/orion-core.test.ts`):** suíte Vitest cobrindo Welford/UCB1, mutação segura, A/B estratificado e execução multi-domínio (`paper-trading`).


## 1.6.0 — 24/12/2026 — Fase 10 (Mundo #2 Paper-Trading + Rede Neural Própria MLP)
- **F10.2 — Rede Neural Própria Leve (`packages/orion-core/src/neural-policy.ts`):** implementada `OrionNeuralPolicy` (MLP em TypeScript puro, zero dependência de LLM/Python, normalização online Welford, treinamento REINFORCE com baseline móvel, gradient clipping, weight decay L2 e serialização JSON para persistência contínua no Neon).
- **F10.1 — Adaptador do Mundo #2 (`adapters/paper-trading`):** criado pacote `@aksurim/orion-paper-trading` acoplando o mesmo `@aksurim/orion-core` (zero código Screeps) a um ambiente completo de Paper-Trading (`market-engine.ts` com EMA/RSI/volatilidade/regimes e leitura pública Binance, `portfolio.ts` com taxas 0.1%, slippage 0.05%, stop-loss, take-profit e circuit-breaker de drawdown, `paper-trading-adapter.ts` implementando `DomainReadAdapter` + `DomainWriteAdapter` e `orion-trader-runner.ts`).
- **Cloud Multi-Mundo + Eixo 5 Real (`apps/orion-cloud`):** adicionadas rotas `GET /api/worlds/status` e `POST /api/worlds/paper-trading/run` com persistência em `OrionWorldRun` (incluindo pesos neurais) e contagem real de mundos validados no **Eixo 5 (Transferência Multi-Ambiente)** do IMC v3.


## 1.6.1 — 25/12/2026 — Deduplicação Vetorial Unificada + Reciclagem Pós-Combate
- **Deduplicação Vetorial Unificada (`apps/orion-cloud/src/orion-brain.ts`):** `scanCuriosityCloud` agora consulta o `pgvector` antes de criar novas dúvidas (via `findSimilarKnowledgeNodeCloud` com corte calibrado `0.62` para mesma categoria e `0.72` entre categorias), incrementando `timesReferenced` ($0) quando já existe conhecimento consolidado. Removido o sufixo rotativo de ticks em `combat_defense_no_tower_rcl*`.
- **Reciclagem Pós-Combate (`src/roles/remote-defender.ts`):** após 60 ticks sem hostis na sala alvo, o Paladino `remoteDefender` se recicla automaticamente no Spawn mais próximo (priorizando o Spawn da sala irmã se for controlada por nós, ou retornando ao Spawn da sala natal) para recuperar energia.


## 1.7.0 — 25/12/2026 — Console de Mentoria em PT-BR (Web + Telegram `/mentor`)
- **Motor de Mentoria (`apps/orion-cloud/src/orion-brain.ts` + `index.ts`):** criada função `mentorOrionCloud` e rota `POST /api/orion/mentor` permitindo orientar o ORION em linguagem natural (PT-BR). O ORION detecta automaticamente a sala mencionada (ex.: `W4S57`/`W3S57`), cruza a dica do mentor com o Raio-X real e o Grafo (`pgvector`), grava sua autocrítica em `OrionJournalEntry` (`MENTOR_INSIGHT`) e, se detectar lacuna inédita, formula uma pergunta refinada (`MENTOR_GUIDED`) para aprovação.
- **Telegram (`/mentor <texto>`):** integrado ao webhook de produção para mentoria direta pelo celular.
- **Painel Web (`apps/lab-server/public/`):** adicionado card **"Mentoria / Orientar ORION (PT-BR)"** no topo da aba *Consciência* com suporte a `Ctrl+Enter` e exibição imediata da autocrítica e resposta.


## 1.7.1 — 25/12/2026 — Hotfix HTTP 503 (SQL Pushdown no `/api/overview`)
- **Otimização de CPU na Edge (`apps/orion-cloud/src/orion-brain.ts`):** movidas as agregações globais de IMC v3 (totais, `positiveCount`, médias, overrides `L1 > B1`, autocorreção `LAG() OVER` e placar A/B `GROUP BY`/`STDDEV_POP`) para o PostgreSQL/Neon; removida a coluna `embedding` (`pgvector`) do `SELECT` do painel e limitada a janela de quartis/auditoria a `240` projeções numéricas enxutas, eliminando o `HTTP 503` por limite de 10 ms de CPU da Cloudflare Workers Free.


## 1.7.2 — 25/12/2026 — Hotfix FinOps Neon (Cron 15m para Scale-to-Zero)
- **Economia de Compute Neon (`apps/orion-cloud/wrangler.toml`):** alterado Cron Trigger de `*/1 * * * *` (1 min, que mantinha o Neon acordado 24/7 em ~180 CU-hrs/mês) para `*/15 * * * *` (15 min), permitindo *scale-to-zero* automático após 5 min e reduzindo o consumo para `~60 CU-hrs/mês` (dentro da cota gratuita de `100 CU-hrs/mês`).
- **Ingestão por lote (`apps/orion-cloud/src/screeps-sync.ts`):** ajustado batch por ciclo de `6` para `12` eventos novos para drenar confortavelmente cada janela de 15 min sem exceder o limite de subrequests da Cloudflare Free.


## 1.8.0 — 26/12/2026 — Protocolo RCL 6 + Despertar de Marcos `RCL_MILESTONE` no ORION
- **Despertar para novos RCLs (`apps/orion-cloud/src/orion-brain.ts`):** corrigido falso positivo do `pgvector` em `scanCuriosityCloud` que bloqueava perguntas de `RCL 4`/`RCL 5`/`RCL 6` por alta similaridade lexical com o nó `rcl_milestone_2_capabilities` (`137x`). Marcos `RCL_MILESTONE` agora são deduplicados exclusivamente por `topicKey` exato (`rcl_milestone_${rcl}_capabilities`).
- **Protocolo RCL 6 (`src/colony/room-planner.ts`):** desbloqueado o teto de `40` Extensions (`2.300` energia), planejamento automático de `Terminal` (protegido por Rampart em `planCriticalRamparts`) e `Extractor` sobre o depósito mineral da sala (`U`/`H`/`K`).


## 1.8.1 — 28/12/2026 — Hotfix Prioridade de Construção (`builder.ts`) + Subrequests `/api/sync`
- **Desbloqueio de obras RCL 5/6 (`src/roles/builder.ts`):** separada a fortificação de Ramparts (`findRampartFortifyTarget`, até `250K`/`500K` HP) dos reparos urgentes (`< 10K` HP / containers / estradas), garantindo que `FIND_CONSTRUCTION_SITES` (Torre, Link, Extension, Storage, Terminal) sempre execute antes da fortificação pesada de Ramparts.
- **Hotfix Subrequests (`apps/orion-cloud/src/index.ts`, `screeps-sync.ts`, `apps/lab-server/public/app.js`):** `POST /api/sync` separado do `GET /api/overview` e lote ajustado para `8` eventos/ciclo, eliminando `Too many subrequests` no plano gratuito da Cloudflare Workers.


## 1.9.0 — 28/12/2026 — Extração de Minerais (`mineralMiner`) + Venda de Excedente (`market-manager.ts`)
- **Mineração de Minerais (`src/roles/mineral-miner.ts` + `spawn-manager.ts` + `body-builder.ts`):** criado papel `mineralMiner` que extrai automaticamente o mineral nativo da sala (ex.: Utrium `U` em `W3S57`) quando o Extractor está pronto e deposita no `Terminal` (ou `Storage`), parando automaticamente quando o depósito entra em regeneração ou o estoque atinge `25.000`.
- **Negociação de Excedente (`src/colony/market-manager.ts` + `hauler.ts`):** hauler mantém `5.000` de energia de frete no `Terminal`; `runMarketManager` preserva **reserva estratégica de `5.000`** unidades (para os futuros Labs em `W4S57`) e vende apenas o excedente no `Game.market` pela melhor ordem `ORDER_BUY` líquida, acumulando Créditos sem gastar com `H`.


## 2.0.0 — 30/12/2026 — HUD Sci-Fi Mission Control + Medidor Global GCL ETA + Mercado Adaptativo Welford
- **Mercado Adaptativo (`src/colony/market-manager.ts` + `types.ts`):** o ORION agora aprende dinamicamente a média e volatilidade (Welford) dos preços de mercado em `shard3` e calcula um piso adaptativo (`Math.max(12.0, mean - 0.5*stdDev)`), evitando vendas em fundos de preço.
- **Telemetria Global GCL (`src/main.ts` + `apps/orion-cloud/src/orion-brain.ts`):** snapshot passa a enviar `Game.gcl` (`level`, `progress`, `progressTotal`) e o backend calcula a taxa combinada e o ETA exato para o próximo GCL (`gclProgress`).
- **Redesign HUD Sci-Fi & Limpeza de UI (`apps/lab-server/public/`):**
  - Eliminada duplicação no título de `W4S57`, duplicação de IMC/Investido no Hero do Cérebro (substituídos por `Reaproveitado ($0)` e `Autocorreção`), tabela redundante `PolicyVersion`, colunas vazias do Placar A/B e botões legados Mock/Manual.
  - Adicionado **Card Nível Global (GCL)** com barra holográfica e ETA real na aba *Laboratório · Screeps*, grid KPI responsivo anti-corte e camada visual HUD Sci-Fi Aksurim Software.


## 2.1.0 — 30/12/2026 — Império Químico (Labs W4S57), Balanceamento Terminal, Scout Autônomo & Rede Neural vs L1
- **Item 3 — Labs na Fortaleza `W4S57` (`src/colony/room-planner.ts` + `lab-manager.ts`):** planejamento automático de 3 Laboratórios em cluster compacto no RCL 6+ em `W4S57`, decisão contextual de reações (combate `UH`/`LO`/`KO`/`GO` vs economia `G`/`GH`/`UH`/`UO`) e boost tático sob demanda.
- **Item 2 — Balanceamento Multi-Sala (`src/colony/terminal-manager.ts`):** transferência automática de `U` de `W3S57` para os Labs de `W4S57` e balanceamento de energia entre salas irmãs (`Storage > 50k` → `< 15k`), pronto para 3+ salas no GCL 3.
- **Item 4 — Scout & Escolha Autônoma de Salas (`src/roles/scout.ts` + `spawn-manager.ts`):** creep `scout` (`[MOVE]`, 50 E) mapeia salas adjacentes, pontua fontes/mineral inédito/saídas/ocupação e expõe `scoutTopCandidate` no painel.
- **Item 5 — Treino Real `OrionNeuralPolicy` vs `L1` (`apps/orion-cloud` + UI):** rota `POST /api/orion/neural/train` treina o MLP próprio de `@aksurim/orion-core` sobre as experiências reais do Neon (75% treino / 25% validação out-of-sample), persiste pesos em `OrionWorldRun` (`screeps-neural`, sem inflar Eixo 5) e exibe o placar na aba *Evolução & Governança*.


## 2.1.1 — 30/12/2026 — Assinatura Automática Discreta (`upgrader.ts` + `scout.ts`)
- **Identidade discreta no MMO (`src/roles/upgrader.ts`):** `upgrader` assina automaticamente o `RoomController` de salas nossas com `"Lucena · Peaceful colony"`, sem custo de energia.
- **Marcação de futura expansão (`src/roles/scout.ts`):** `scout` assina `W5S57` (enquanto neutra) com `"Planned expansion — Lucena"`.
