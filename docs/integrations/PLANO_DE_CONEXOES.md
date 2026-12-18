# Plano de Conexões — Integrações do Sistema

Este documento descreve exclusivamente as conexões técnicas **do próprio sistema** (sem ferramentas de IDE).

---

## 1. Banco de Dados Local (PostgreSQL + Prisma 7)
- **Onde roda:** contêiner Docker `screeps-world-postgres-1` (`postgres:18.7-trixie`), definido em `infra/compose.yaml`.
- **Endpoint local:** `127.0.0.1:15432` (apenas loopback; porta interna `5432`).
- **Banco de desenvolvimento:** `screeps_world_dev`, usuário `screeps_admin`, senha em `.local-data/postgres_password` (montada read-only no Docker e fora do Git).
- **Cliente:** `apps/lab-server` via **Prisma 7** (`@prisma/adapter-pg` + `pg`), configurado em `apps/lab-server/prisma.config.ts`.
- **Regras:** somente o backend acessa o banco; nunca o código do jogo nem o frontend.

---

## 2. Screeps — Laboratório Privado (Atual)
- **Onde roda:** servidor privado oficial Steam (`40.8.1`), configurado em loopback `127.0.0.1:21025` (porta admin `::1:21026`).
- **Escopo atual:** compilação local (`dist/main.js`) transferida para a branch `default` do servidor privado, colônia `AksurimLab` (`W5N8`).
- **Próximo passo (Fase 2):** coletor HTTP/adaptador no `apps/lab-server` em modo **somente leitura** para puxar snapshots e segmentos de telemetria (`RawMemory`) e persistir no PostgreSQL.

---

## 3. Screeps World — Conta Real / MMO (Futuro, bloqueado até autorização)
- **Política:** zero acesso de escrita ou deploy automático.
- **Primeiro passo autorizado no futuro:** conexão **somente leitura** usando token de escopo mínimo armazenado no `.env` local (fora do Git), respeitando estritamente os rate limits (`GET memory-segment` com polling conservador, backoff em `429` e detecção de lacunas offline).
- **Canal de comandos/políticas (fase posterior):** somente com envelope versionado, idempotente, expirável, limites seguros de parâmetros e rollback automático no jogo.

---

## 4. DeepSeek API — Módulo Analítico Interno (Backend)
- **Onde roda:** exclusivamente dentro do `apps/lab-server` (nunca no runtime do jogo, nunca no frontend).
- **Endpoint oficial:** `https://api.deepseek.com` (OpenAI-compatible).
- **Credencial:** variável `DEEPSEEK_API_KEY` apenas em `.env` local (nunca no Git, logs ou chat).
- **Papel:** receber resumos agregados do histórico offline no PostgreSQL, gerar diagnósticos explicáveis e propor ajustes estruturados em JSON (validados por schema e gravados na tabela `AiAnalysis` com contagem de tokens e custo estimado).
- **Segurança:** o sistema opera 100% sem DeepSeek; respostas são propostas sujeitas a validação, nunca código executável injetado diretamente no jogo.
