# CHECKLIST — Plano de Execução e Estado Real

**Data:** 24/12/2026 · **Versão:** 1.6.0

## Fase 0 — Fundação de Ambiente (Concluída)
- [x] **F0.1** Pesquisa científica inicial e definição de persistência (`ADR-001`: PostgreSQL + Docker + Prisma 7).
- [x] **F0.2** Inventário de ambiente validado (Windows 10 Pro, Node v22.19.0, npm 10.9.3, Git 2.56, Docker 29.8 / Compose v5.5.1, Screeps Steam).
- [x] **F0.3** Repositório Git local configurado com `.gitignore` validado para proteção de segredos e artefatos.
- [x] **F0.4** Laboratório privado Screeps validado em `127.0.0.1:21025` (colônia `AksurimLab` em `W5N8`, isolado do MMO).
- [x] **F0.5** Compilação TypeScript do jogo validada (`src/main.ts` -> `dist/main.js`, loop observado nos ticks 2250–2255).
- [x] **F0.6** PostgreSQL `18.7-trixie` em Docker validado em `127.0.0.1:15432`, volume persistente e healthcheck `healthy`.

## Fase 1 — Governança Enxuta e Banco de Dados Real (Concluída)
- [x] **F1.1** Nova governança alinhada (remoção de arquivos de agentes anteriores de IDE, reposicionamento do DeepSeek para uso interno do sistema e visão de app executável).
- [x] **F1.2** Configurar Prisma 7 em `apps/lab-server` (`prisma.config.ts`, `prisma/schema.prisma`, `.env.example`), aplicar primeira migration real (`20261218211555_init_screeps_world_v1`) no PostgreSQL e validar conexão real (`node dist/index.js`) + `typecheck` e `build`.
- [x] **F1.3** Primeiro commit limpo no Git na branch `feature/fundacao-prisma-v1` (após auditoria de segredos e autorização explícita).

## Fase 2 — Estudo de Condutas e Vertical Slice (Ponta a Ponta)
- [x] **F2.1** **Estudo aprofundado de boas práticas e condutas Screeps** consolidado em `docs/research/ESTUDO_CONDUTAS_SCREEPS_V1.md` (constantes físicas, papéis RCL 1–4, restrições duras de sobrevivência, CPU/memória e tabela de parâmetros evoluíveis `PolicyVersion`).
- [x] **F2.2** Implementar colônia viva `B0` (baseline de sobrevivência + condutas iniciais) rodando no servidor privado (`W5N8`, `H:4 U:1`, `~1.3–1.88 CPU` observados nos ticks 2525–2650) e gravando telemetria compacta em `RawMemory.segments[0..1]`.
- [x] **F2.3** Implementar coletor read-only em `apps/lab-server` (`PrivateDbJsonAdapter`, `ingest-service.ts`, `retention-service.ts` e CLI `npm run sync`), validado com ingestão real da colônia `W5N8` (tick `2807`, 6 eventos ingeridos, 0 lacunas, deduplicação idempotente confirmada na 2ª execução).
- [x] **F2.4** API local (`apps/lab-server/src/api/server.ts`) + Centro de Comando visual (`apps/lab-server/public/`) em `http://127.0.0.1:4310` com 4 abas (Cockpit, Histórico Offline, Cérebro Evolutivo, Consultor DeepSeek), gráficos SVG reais de Energia/CPU e botão funcional `Sincronizar Agora` (`POST /api/sync` validado até o tick `8007`, 24 eventos persistidos, 0 lacunas).

## Fase 3 — Inteligência Adaptativa, Evolutiva e Módulo DeepSeek Interno
- [x] **F3.1** Motor `B1` (Utility AI coordenada em `src/cognitive/context.ts` e `utility-b1.ts` com registro explicável de decisões e alternativas em `Decision`, validado ao vivo na sala `W5N8`).
- [x] **F3.2** Motor `L1` (aprendizado incremental contextual em `src/cognitive/learner-l1.ts` com avaliação de recompensa atrasada em 100 ticks e atualização de `StrategyEstimate`, validado ao vivo com evolução real de `Q` no PostgreSQL).
- [x] **F3.3** Módulo analítico **DeepSeek interno** no `apps/lab-server` (`src/ai/env-loader.ts`, `deepseek-advisor.ts`, `POST /api/ai/analyze` e aba Consultor DeepSeek com modo `MOCK` validado sobre dados reais de `W5N8` + suporte pronto para API real via `.env` local com validação de schema e controle de custo).
- [x] **F3.4** Ciclo evolutivo de políticas implementado (`PolicyProposal`, `proposal-service.ts`, `policy-loader.ts` com `RawMemory.segments[2]`, ACK `POLICY_PROMOTED` e Auto-Rollback `POLICY_ROLLED_BACK`).

## Fase 4 — Aplicativo Standalone e Operação Real
- [x] **F4.1** Launcher standalone fora da IDE criado (`SCREEPS_WORLD_CommandCenter.bat`) para subir PostgreSQL Docker (se parado), iniciar o servidor local e abrir automaticamente o Centro de Comando em `http://127.0.0.1:4310` com duplo clique.
- [x] **F4.2** Conectar em modo **somente leitura** na conta real Screeps World (`shard3`, colônia `Lucena` / sala `W3S57` sincronizada via `ScreepsHttpAdapter` com `X-Token` restrito, 0 lacunas, isolamento por ambiente `PRIVATE` vs `MMO` e `Auto-sync 60s` seguro contra `429`).
- [x] **F4.3** Canal de promoção de políticas/parâmetros sob governança humana (`Aceitar / Negar / Standby → Ativar ou Excluir` no Centro de Comando, validação de faixas seguras, criação automática de `PolicyVersion` e despacho via `.local-data/policy-command.json` ou `segment 2` no MMO quando autorizado).

## Fase 5 — Consolidação MMO RCL 4 & Ciência Evolutiva (Concluída — v0.4.0)
- [x] **F5.1** Console colorido nativo (`console.logUnsafe` + sanitização HTML em `src/colony/console-logger.ts`) diferenciando ordens da Central/DeepSeek, decisões/aprendizado `B1/L1`, infraestrutura e alertas, acompanhado de catálogo visual (`docs/assets/catalogo_cores_console_screeps.jpg`).
- [x] **F5.2** Blindagem pós-Safe Mode: Ramparts automáticas em `Spawn`/`Tower`/`Storage`, fortificação escalonada por RCL em `src/roles/builder.ts` e cura de aliados (`tower.heal`) em `src/colony/defense-manager.ts`.
- [x] **F5.3** Alinhamento cognitivo e economia: ajustes relativos em `src/cognitive/utility-b1.ts` preservando a `PolicyVersion` aprovada + teto de `1` builder sem obras ativas em `src/colony/spawn-manager.ts`.
- [x] **F5.4** Comparador Científico A/B (`apps/lab-server/src/analytics/policy-comparator.ts`) + **Placar Científico de Versões** na aba *Cérebro Evolutivo* validado ao vivo (`v0.2.12` vs `v0.2.11` vs `v0.2.0`).
- [x] **F5.5** Preparação RCL 4 + Deploy em 1 clique: `Storage` bidirecional (`hauler.ts`), estradas logísticas graduais e `PathFinder` anti-rocha (`room-planner.ts`), script `npm run deploy:mmo`, `SCREEPS_WORLD_DeployMMO.bat` e botão **`Enviar Código MMO`** (`POST /api/deploy/mmo`).

## Fase 6 — Fortaleza Inteligente & Expansão RCL 5+ (Em andamento — v0.7.0)
- [x] **F6.1** **Muralha de gargalos com Ramparts guiada por Flags (`RAMPART*`):** `room-planner.ts` lê flags `RAMPART*`, planta Ramparts automaticamente nos corredores marcados entre rochas e remove a flag ao iniciar a obra.
- [x] **F6.2** **Defesa tática em Ramparts:** `defender.ts` posiciona-se sobre a Rampart adjacente ao invasor para atacar protegido e recua para Rampart quando `< 50%` HP para cura da Tower.
- [x] **F6.3 (RCL 5)** **Infraestrutura RCL 5 (`2ª Tower`, `30 Extensions` e par de `Links` Storage → Controller):** planejador, `link-manager.ts`, `hauler.ts` e `shared.ts` prontos para ativar automaticamente ao bater RCL 5 *(pendente apenas `Terminal`/Extrator de `Utrium` para o RCL 6)*.
- [x] **F6.4 (Fase 1)** **Reserva + Remote Mining dedicado + Remote Defender em `W4S57`:** `reserver.ts`, `remote-miner.ts`, `remote-hauler.ts` (com `sourceId` dedicado) e `remote-defender.ts` com auto-cura *(pendente `claim`/bootstrap da 2ª colônia ao bater GCL 2)*.
- [x] **F6.5 (UI/UX)** **Mission Control Multi-Sala (`v0.7.0`):** seletor multi-sala na topbar (`?colonyId=`), card RCL com `%`/barra/ETA real, faixa de infraestrutura (`Storage`, `Links`, `Remota W4S57`), alerta pulsante de hostis e filtros rápidos no Histórico Offline.

## Fase 7 — AKSURIM ORION (Nascimento da IA Curiosa e Evolutiva na Nuvem)
- [x] **F7.1 (Fase 1 — `v0.8.0`)** **Auditoria Cognitiva Real + Índice de Maturidade (`IMC 0–1000`) + FinOps DeepSeek + Calibração `L1` RCL 4–8:** entregues em `src/cognitive/learner-l1.ts`, `apps/lab-server/src/analytics/ai-audit.ts` e aba `ORION · Auditoria & FinOps`.
- [x] **F7.2 (Fase 2 — `v0.9.0`)** **Motor de Surpresa Epistêmica + Grafo de Conhecimento (`OrionQuestion`, `OrionKnowledgeNode`, `OrionJournalEntry`) + Bot Telegram:** auto-questionamento emergente por surpresa estatística e ativos ociosos (`linkEnergyTotal`), consulta prévia à memória interna (\$0), estimativa de custo e aprovação via botões inline no Telegram ou Painel Web.
- [x] **F7.3 (Fase 3 — `v0.10.0`)** **Pulmão Autônomo 24/7 + Redesign ORION Mission Control + Cérebro Neural SVG + Sistema de Login:** Daemon 60s independente de navegador com alertas críticos no Telegram, Cérebro SVG reagindo em tempo real ao IMC/conhecimento/combate, autenticação `scrypt` + HMAC cookie `HttpOnly` e Webhook Telegram pronto para Cloudflare.
- [x] **F7.4 (Fase 4 — `v1.0.0`)** **Deploy 100% Nuvem Gratuita (`Cloudflare Workers + Static Assets + Neon PostgreSQL`) + IMC v2 Científico + Prova de ROI Cognitivo + Kill Switch:** migração integral via `pg_dump` → Neon (AWS São Paulo), subdomínio próprio `https://orion.joannderson.com.br` com HTTPS, Cron Trigger 60s 24/7, Webhook Telegram (`/pausar`, `/retomar`, `/status`) e ciclo `STORED → APPLIED → VALIDATED`.

## Fase 8 — Curto Prazo: Rigor Científico, Memória Vetorial e Consciência Única
- [x] **F8.1 — IMC v3 Global e Validador Estatístico de ROI:** tornar o IMC único e global do ORION (agregando todas as salas/ambientes sem zerar ao alternar sala) e endurecer a prova de ROI (`>= 25` snapshots / `>= 90 min`, ganho real com penalidade de falha e pontuação gradual sem inflação).
- [x] **F8.2 — Experimentos A/B com Auto-Reversão no Tipo A:** todo ajuste autônomo Tipo A entra como experimento temporário auditado (`OrionExperiment`); se os KPIs piorarem após 30+ min, o ORION reverte automaticamente e registra autocrítica (`AUTO_REVERT_TYPE_A`).
- [x] **F8.3 — Memória Vetorial Real (`pgvector` no Neon):** extensão `vector` ativada no Neon (`embedding vector(64)` em `OrionKnowledgeNode`), vetorizador semântico 64d + busca nativa por distância de cosseno (`<=>`) antes de gastar com LLM.
- [x] **F8.4 — Sensores Causais Ricos + Correlação Multi-Variável ("World Model"):** `constructionSites` e `creepCounts` por papel no snapshot + `analyzeCausalSignals` cruzando energia, combate, população e obras simultaneamente.
- [x] **F8.5 — Fonte Única (`apps/orion-cloud`) + Suíte `Vitest`:** núcleo matemático extraído em `cognitive-math.ts` com suíte automatizada `Vitest` validando IMC v3, ROI, vetor semântico e World Model.

## Fase 9 — Médio Prazo: Núcleo Cognitivo Agnóstico e Evolução Própria (sem LLM)
- [x] **F9.1 — Extração do Núcleo Puro (`packages/orion-core`):** isolar 100% o cérebro do ORION (zero referência a Screeps/RCL/Creep) atrás de contratos `DomainReadAdapter` / `DomainWriteAdapter` e `PolicyParameterSpec`.
- [x] **F9.2 — Motor de Evolução Contínua de Políticas:** algoritmo de Welford (`welford.ts`) + `PolicyEvolver` (`policy-evolver.ts`) com mutação controlada em faixas seguras e comparação A/B científica estratificada (`INSUFFICIENT_DATA | PROMOTE | HOLD | ROLLBACK`) a custo `$0`.
- [x] **F9.3 — Destilação de Conhecimento (LLM → Regras/Pesos Próprios):** `KnowledgeDistiller` (`knowledge-distiller.ts`) executando regras destiladas multi-domínio localmente a custo `$0` com atualização adaptativa de confiança.

## Fase 10 — Longo Prazo: Multi-Mundo (Mundo #2: Paper-Trading) e "Neurônios" Próprios
- [x] **F10.1 — Adaptador do Mundo #2 (`adapters/paper-trading`):** conectar o mesmo `packages/orion-core` (com zero código de Screeps) a um ambiente frenético de **Paper-Trading** (dados reais de mercado, gestão de risco, drawdown e execução simulada), destravando de verdade o **Eixo 5 (Transferência Multi-Ambiente)** do IMC.
- [x] **F10.2 — Modelo Próprio Leve (Rede Neural / LoRA):** treinar um modelo próprio a partir do histórico auditado multi-ambiente (`Decision` + `Experience` + `Knowledge VALIDATED`), tornando o ORION independente de LLMs externas para decisões táticas e estratégicas.
