# Plano de Conexões — Integrações do Sistema

Este documento descreve exclusivamente as conexões técnicas **do próprio sistema**.

---

## 1. Banco de Dados Local (PostgreSQL + Prisma 7)
- **Onde roda:** contêiner Docker `screeps-world-postgres-1` (`postgres:18.7-trixie`), definido em `infra/compose.yaml`.
- **Endpoint local:** `127.0.0.1:15432` (apenas loopback; porta interna `5432`).
- **Banco de desenvolvimento:** `screeps_world_dev`, usuário `screeps_admin`, senha em `.local-data/postgres_password` (montada read-only no Docker e fora do Git).
- **Cliente:** `apps/lab-server` via **Prisma 7** (`@prisma/adapter-pg` + `pg`), configurado em `apps/lab-server/prisma.config.ts`.
- **Regras:** somente o backend acessa o banco; nunca o código do jogo nem o frontend.

---

## 2. Screeps — Laboratório Privado (Ativo)
- **Onde roda:** servidor privado oficial Steam (`40.8.1`), configurado em loopback `127.0.0.1:21025`.
- **Adaptador implementado:** `PrivateDbJsonAdapter` (`apps/lab-server/src/telemetry/private-db-adapter.ts`), leitura estritamente read-only de `RawMemory.segments[0..1]` no `db.json` local (funciona inclusive com o servidor parado).
- **Seleção:** `SCREEPS_SOURCE_MODE="private"` em `apps/lab-server/.env`.

---

## 3. Screeps World — Conta Real / MMO (Pronto para ativação read-only)
- **Adaptador implementado:** `ScreepsHttpAdapter` (`apps/lab-server/src/telemetry/screeps-http-adapter.ts`), estritamente **somente leitura (`GET`)** via `https://screeps.com/api/user/memory-segment`, autenticado com `X-Token` restrito no `.env`, timeout de 15s e tratamento explícito de `429` (rate limit) e `401`.
- **Seleção:** `SCREEPS_SOURCE_MODE="mmo"` + `SCREEPS_MMO_TOKEN` + `SCREEPS_MMO_USERNAME` + `SCREEPS_MMO_SHARD` em `apps/lab-server/.env`.
- **Separação garantida:** o banco separa registros por `Colony.environment` (`PRIVATE` vs `MMO`).
- **Canal de comandos/políticas (fase futura `F4.3`):** permanece bloqueado até autorização explícita.

---

## 4. DeepSeek API — Módulo Analítico Interno (Ativo sob demanda)
- **Onde roda:** exclusivamente dentro do `apps/lab-server` (`src/ai/deepseek-advisor.ts` + `src/ai/knowledge.ts`), nunca no runtime do jogo nem no frontend.
- **Endpoint oficial:** `https://api.deepseek.com/chat/completions` (OpenAI-compatible, `response_format: json_object`).
- **Credencial:** `DEEPSEEK_API_KEY` e opt-in `DEEPSEEK_ENABLED="true"` apenas em `apps/lab-server/.env` (fora do Git).
- **Segurança e custo:** acionamento exclusivamente manual via `POST /api/ai/analyze`, modo `MOCK` gratuito disponível a qualquer momento, limite de `900` tokens de saída, validação estrita de schema JSON e registro de tokens/custo em `AiAnalysis`.
