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
