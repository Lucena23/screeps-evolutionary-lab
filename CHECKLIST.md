# CHECKLIST — Plano de Execução e Estado Real

**Data:** 18/12/2026 · **Versão:** 0.2.0

## Fase 0 — Fundação de Ambiente (Concluída)
- [x] **F0.1** Pesquisa científica inicial e definição de persistência (`ADR-001`: PostgreSQL + Docker + Prisma 7).
- [x] **F0.2** Inventário de ambiente validado (Windows 10 Pro, Node v22.19.0, npm 10.9.3, Git 2.56, Docker 29.8 / Compose v5.5.1, Screeps Steam).
- [x] **F0.3** Repositório Git local configurado com `.gitignore` validado para proteção de segredos e artefatos.
- [x] **F0.4** Laboratório privado Screeps validado em `127.0.0.1:21025` (colônia `AksurimLab` em `W5N8`, isolado do MMO).
- [x] **F0.5** Compilação TypeScript do jogo validada (`src/main.ts` -> `dist/main.js`, loop observado nos ticks 2250–2255).
- [x] **F0.6** PostgreSQL `18.7-trixie` em Docker validado em `127.0.0.1:15432`, volume persistente e healthcheck `healthy`.

## Fase 1 — Governança Enxuta e Banco de Dados Real (Em andamento)
- [x] **F1.1** Nova governança alinhada (remoção de arquivos de agentes anteriores de IDE, reposicionamento do DeepSeek para uso interno do sistema e visão de app executável).
- [x] **F1.2** Configurar Prisma 7 em `apps/lab-server` (`prisma.config.ts`, `prisma/schema.prisma`, `.env.example`), aplicar primeira migration real (`20261218211555_init_screeps_world_v1`) no PostgreSQL e validar conexão real (`node dist/index.js`) + `typecheck` e `build`.
- [x] **F1.3** Primeiro commit limpo no Git na branch `feature/fundacao-prisma-v1` (após auditoria de segredos e autorização explícita).

## Fase 2 — Estudo de Condutas e Vertical Slice (Ponta a Ponta)
- [x] **F2.1** **Estudo aprofundado de boas práticas e condutas Screeps** consolidado em `docs/research/ESTUDO_CONDUTAS_SCREEPS_V1.md` (constantes físicas, papéis RCL 1–4, restrições duras de sobrevivência, CPU/memória e tabela de parâmetros evoluíveis `PolicyVersion`).
- [x] **F2.2** Implementar colônia viva `B0` (baseline de sobrevivência + condutas iniciais) rodando no servidor privado (`W5N8`, `H:4 U:1`, `~1.3–1.88 CPU` observados nos ticks 2525–2650) e gravando telemetria compacta em `RawMemory.segments[0..1]`.
- [x] **F2.3** Implementar coletor read-only em `apps/lab-server` (`PrivateDbJsonAdapter`, `ingest-service.ts`, `retention-service.ts` e CLI `npm run sync`), validado com ingestão real da colônia `W5N8` (tick `2807`, 6 eventos ingeridos, 0 lacunas, deduplicação idempotente confirmada na 2ª execução).
- [x] **F2.4** API local (`apps/lab-server/src/api/server.ts`) + Centro de Comando visual (`apps/lab-server/public/`) em `http://127.0.0.1:4310` com 4 abas (Cockpit, Histórico Offline, Cérebro Evolutivo, Consultor DeepSeek), gráficos SVG reais de Energia/CPU e botão funcional `Sincronizar Agora` (`POST /api/sync` validado até o tick `8007`, 24 eventos persistidos, 0 lacunas).

## Fase 3 — Inteligência Adaptativa, Evolutiva e Módulo DeepSeek Interno
- [ ] **F3.1** Motor `B1` (Utility AI coordenada com árbitro de recursos e registro de decisões/alternativas).
- [ ] **F3.2** Motor `L1` (aprendizado incremental contextual com avaliação de recompensa atrasada e atualização de `StrategyEstimate`).
- [ ] **F3.3** Módulo analítico **DeepSeek interno** no `apps/lab-server` (mock primeiro, depois integração real com chave em `.env`, schema validado e controle de custo) para diagnosticar histórico offline e sugerir evoluções de `PolicyVersion`.
- [ ] **F3.4** Ciclo evolutivo de políticas no servidor privado (comparação de versões, rollback automático e evidência de melhoria).

## Fase 4 — Aplicativo Standalone e Operação Real
- [ ] **F4.1** Empacotar o aplicativo local para execução direta fora da IDE (executável/serviço standalone).
- [ ] **F4.2** Conectar em modo **somente leitura** na conta real Screeps World (apenas com autorização explícita) para ler histórico offline e gerar diagnósticos.
- [ ] **F4.3** Canal de promoção de políticas/parâmetros autorizados (versionado, idempotente, com rollback) — somente após validação completa no laboratório privado.
