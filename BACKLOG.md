# BACKLOG — Trilhas de Evolução

| ID | Prioridade | Escopo | Critério de aceite |
|---|---|---|---|
| BL-01 | P0 | Prisma 7 + Schema v1 + Migration real em `apps/lab-server` | `prisma validate`, migration aplicada e teste de leitura/escrita no PostgreSQL |
| BL-02 | P0 | Estudo aprofundado de boas práticas e condutas Screeps | Documento técnico base de economia, papéis, corpo, defesa e CPU para iniciar a evolução |
| BL-03 | P0 | Colônia viva `B0` + telemetria compacta em `RawMemory` | Colônia sustentável no servidor privado emitindo snapshots e eventos |
| BL-04 | P0 | Coletor de histórico offline (read-only) | Ingestão idempotente, detecção de lacunas e `SyncSession` persistida |
| BL-05 | P1 | API Fastify + Dashboard local | Visualização clara do período offline, métricas, eventos e saúde do sistema |
| BL-06 | P1 | `B1` Utility AI coordenada | Decisões rastreáveis com alternativas pontuadas e gravadas no banco |
| BL-07 | P1 | `L1` Aprendizado incremental contextual | Atualização de `StrategyEstimate` com feedback atrasado sem depender de LLM |
| BL-08 | P1 | Módulo DeepSeek interno (backend) | Diagnóstico do histórico offline e propostas JSON validadas com controle de custo |
| BL-09 | P2 | Motor evolutivo de políticas (`PolicyVersion`) | Comparação controlada entre políticas no laboratório privado com rollback seguro |
| BL-10 | P2 | Empacotamento standalone (executável fora da IDE) | Usuário abre o app diretamente no Windows sem precisar da IDE |
| BL-11 | P2 | Conexão read-only na conta Screeps World real | Leitura segura de histórico offline com token de escopo mínimo |
| BL-12 | P3 | Canal de comandos/parâmetros autorizados | Envelope versionado, idempotente, expirável e com ACK validado no jogo |
| BL-13 | P3 | Técnicas avançadas (GOAP, RL, evolução genética, multi-room) | Adoção guiada por evidência após consolidação do MVP |
