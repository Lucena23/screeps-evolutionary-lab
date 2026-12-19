# Modelo de Dados — PostgreSQL + Prisma 7 (`apps/lab-server`)

**Versão:** 0.2.0 · **Alinhado ao schema executável:** `apps/lab-server/prisma/schema.prisma`

Este modelo suporta o ciclo completo do aplicativo local: sincronização de histórico offline, telemetria idempotente, snapshots periódicos, evolução versionada de políticas, decisões/experiências de aprendizado e análises do módulo DeepSeek interno.

| Entidade | Responsabilidade | Chaves / Índices / Cuidados |
|---|---|---|
| `Colony` | Identifica cada colônia monitorada sem misturar laboratório e MMO. | `UNIQUE(environment, shard, room)` (`environment`: `PRIVATE`, `PTR`, `MMO`). |
| `SyncSession` | Registra cada sincronização do app local (período offline coberto, último `seq`/tick, lacunas detectadas). | Índice `(colonyId, startedAt)`; status `RUNNING`, `COMPLETED`, `FAILED`. |
| `ColonySnapshot` | Fotografia periódica da sala (tick, RCL, energia, creeps, CPU, bucket, memória e `infrastructure` JSONB). | `UNIQUE(colonyId, tick)` para evitar duplicidade de snapshot no mesmo tick. |
| `TelemetryEvent` | Eventos granulares emitidos pelo jogo em `RawMemory`. | `UNIQUE(colonyId, streamEpoch, seq)` garante ingestão 100% idempotente; `payload` em `JSONB`. |
| `PolicyVersion` | Versões imutáveis de estratégia/parâmetros da IA com genealogia (`parentId`). | `UNIQUE(name, version)`; tipos `B0_BASELINE`, `B1_UTILITY`, `L1_ADAPTIVE`, `EVOLUTIONARY`. |
| `Decision` | Registro explicável de cada decisão relevante (contexto, ação escolhida, alternativas, score, motivo). | Índices por `(colonyId, tick)` e `(policyVersionId, contextKey, actionKey)`. |
| `Experience` | Resultado observado ticks depois de uma `Decision` (recompensa atrasada e status). | Relação 1:1 com `Decision` (`decisionId` único); status `PENDING`, `EVALUATED`, `INCONCLUSIVE`. |
| `StrategyEstimate` | Memória de aprendizado consolidada por política, contexto e ação (amostras, média, variância). | `UNIQUE(policyVersionId, contextKey, actionKey)`. |
| `AiAnalysis` | Diagnósticos do período offline, propostas estruturadas e controle de tokens/custo do DeepSeek interno. | Índice `(colonyId, createdAt)`; nunca armazena credenciais ou chaves de API. |
| `PolicyProposal` | Fila de governança *Human-in-the-Loop* (`PENDING`, `STANDBY`, `APPLIED`, `REJECTED`, `DISCARDED`) vinculada a `AiAnalysis` e `PolicyVersion`. | Índice `(colonyId, status, createdAt)`; separa itens auto-aplicáveis de backlog de engenharia. |

## Regras de integridade e operação
- Ingestão de lotes de `TelemetryEvent` e atualização de `SyncSession` devem ocorrer em transação Prisma.
- `tick` do jogo (`Int`) e horários locais (`DateTime`) são sempre armazenados em campos distintos.
- Dados de `PRIVATE` nunca se misturam com `MMO` graças à chave composta em `Colony`.
- Migrations sempre versionadas em `apps/lab-server/prisma/migrations/`.
