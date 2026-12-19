# SCREEPS WORLD — Laboratório de Inteligência Artificial Adaptativa e Evolutiva

> **Laboratório prático de engenharia de sistemas autônomos** em TypeScript, utilizando *Screeps: World* como ambiente persistente de escassez real (CPU, energia, memória e risco contínuo) para validar arquitetura cognitiva, aprendizado por consequência atrasada, observabilidade e evolução controlada de políticas.

Este repositório nasce como **fundação experimental e campo de provas** para iniciativas mais amplas em **Inteligência Artificial Adaptativa e Evolutiva** da **Aksurim Software** — combinando núcleo decisório próprio (independente de LLM), persistência relacional auditável e análise consultiva assistida fora do loop crítico.

---

## Arquitetura do Sistema

O projeto separa rigorosamente o **runtime autônomo do jogo** (que opera 24/7 mesmo offline) do **aplicativo local de observabilidade, persistência e evolução**:

```mermaid
flowchart LR
  subgraph Game["Runtime Screeps (24/7 Autônomo · TS -> JS)"]
    P["Percepção & Contexto"] --> C["Motor Cognitivo B1 + L1\n(Utility AI + Aprendizado Q)"]
    C --> E["Execução & Sobrevivência\n(Planner · Static Mining · Defesa)"]
    E --> RM["RawMemory Segments\n(Snapshot + Buffer de Eventos)"]
  end

  subgraph Local["Centro de Comando Local (Standalone · Node + TS)"]
    AD["Adaptadores Read-Only\n(Private DB / MMO HTTP)"] --> ING["Ingestão Transacional\n(Dedupe + Lacunas)"]
    ING --> PR["Prisma ORM 7"]
    PR --> DB[("PostgreSQL 18\n(Docker)")]
    DB --> UI["Centro de Comando Web\n(127.0.0.1:4310)"]
    DB --> AI["Consultor DeepSeek Interno\n(Knowledge + JSON Schema)"]
  end

  RM --> AD
```

---

## Principais Capacidades Implementadas

### 1. Núcleo Autônomo e Cognitivo no Jogo (`src/`)
- **Motor `B1` (Utility AI) + `L1` (Aprendizado Incremental Contextual):**
  - Classifica o contexto da sala em tempo real (`RCL2_HIGH_ENERGY`, `RCL2_STABLE`, `RCL2_LOW_ENERGY`, `RCL2_BUILDING`, `EMERGENCY`).
  - Pontua ações estratégicas combinando utilidade imediata + valor aprendido `Q(contexto, ação)` com exploração controlada (sempre suspensa em emergência).
  - Avalia **recompensa atrasada em janelas de 100 ticks** (progresso real do Controller, saúde energética e ausência de colapso) e atualiza a memória da colônia **100% offline, sem depender de LLM**.
- **Infraestrutura e Logística Evolutiva (`RCL 1 → RCL 4`):**
  - Auto-Planner leve (padrão *Scheduler* a cada 50 ticks) criando **Extensions em padrão xadrez**, **Containers adjacentes às Sources**, **1ª Tower defensiva (RCL 3)** e **Storage (RCL 4)**.
  - Transição automática para **Static Miners (até 5 `WORK`) + Haulers** com *pre-spawning* (`ticksToLive < 50`) assim que os Containers e a capacidade energética estiverem disponíveis.
- **Sobrevivência e Defesa Ativa:**
  - Recuperação automática de colapso (*Emergency Bootstrap Creep* de 200 energia), proteção contra *Controller Downgrade* e proteção de `CPU bucket`.
  - Priorização inteligente de alvos hostis (`HEAL > ATTACK`), coordenação de Towers, spawn prioritário de `defender` (com **reciclagem automática `spawn.recycleCreep`** após 150 ticks de paz para devolver energia à economia) e ativação automática de **Safe Mode** sob ameaça direta ao Spawn.
  - **Canal de Promoção + Auto-Rollback:** lê overrides aprovados em `RawMemory.segments[2]`, emite ACK `POLICY_PROMOTED` e reverte automaticamente (`POLICY_ROLLED_BACK`) se ocorrerem emergências recorrentes.

### 2. Backend, Banco Relacional e Centro de Comando (`apps/lab-server/`)
- **Persistência em PostgreSQL 18 (Docker) + Prisma 7 (`@prisma/adapter-pg`):**
  - Schema normalizado com **10 entidades:** `Colony`, `SyncSession`, `ColonySnapshot` (incluindo `infrastructure`), `TelemetryEvent`, `PolicyVersion` (com genealogia `parentId`), `Decision`, `Experience`, `StrategyEstimate`, `AiAnalysis` e `PolicyProposal`.
  - Ingestão transacional 100% idempotente, detecção de lacunas offline e serviço de retenção de telemetria bruta que preserva integralmente o conhecimento aprendido.
- **Adaptadores de Origem Desacoplados (Somente Leitura):**
  - `PrivateDbJsonAdapter` para o servidor privado local Steam.
  - `ScreepsHttpAdapter` para leitura oficial via `GET /api/user/memory-segment` no Screeps World MMO (`X-Token` restrito, tratamento de rate limit `429`, zero chamadas `POST`).
- **Interface Mission Control (`127.0.0.1:4310`):**
  - 4 painéis dedicados (**Cockpit da Colônia**, **Histórico Offline**, **Cérebro Evolutivo** e **Consultor DeepSeek**) com layout fixo estilo console, gráficos SVG reais de Energia/CPU e sincronização manual ou automática.
- **Consultor DeepSeek Interno + Governança *Human-in-the-Loop*:**
  - Acionado apenas manualmente pelo usuário; combina **Knowledge Base técnico do projeto** + memória das análises/decisões anteriores + infraestrutura e métricas reais do PostgreSQL.
  - Fila interativa de governança (**Aceitar e Aplicar** · **Standby → Ativar/Excluir** · **Negar**) que valida faixas seguras, cria nova `PolicyVersion` automaticamente e separa sugestões de código em **Backlog de Engenharia**.

---

## Stack Técnica
- **Linguagem:** TypeScript (`strict: true`)
- **Runtime do Jogo:** CommonJS (`ES2016`), `@types/screeps`, bundle único via `esbuild` (`dist/main.js`)
- **Backend Local:** Node.js 22+ (`ESM / NodeNext`), servidor HTTP nativo em loopback (`127.0.0.1`)
- **Banco de Dados & ORM:** Docker + PostgreSQL `18.7` + Prisma `7.10.1` (`@prisma/adapter-pg` + `pg`)
- **IA Consultiva (opcional):** DeepSeek API (OpenAI-compatible) com modo `MOCK` gratuito integrado

---

## Estrutura do Repositório
```text
├── src/                        # Núcleo autônomo do jogo (TS -> bundle único dist/main.js)
│   ├── cognitive/              # Contexto, Utility AI (B1) e Aprendizado Incremental (L1)
│   ├── colony/                 # Spawn Manager, Body Builder, Room Planner, Defesa, Telemetria
│   ├── policy/                 # Contratos tipados e políticas base (B0 / L1)
│   └── roles/                  # Harvester, Miner, Hauler, Upgrader, Builder, Defender
├── apps/lab-server/            # Backend local, Prisma 7, Adaptadores, Consultor IA e UI
│   ├── prisma/                 # schema.prisma e migrations versionadas
│   ├── public/                 # Interface web Centro de Comando (Mission Control)
│   └── src/                    # API local, ingestão, retenção e módulo DeepSeek interno
├── infra/                      # Docker Compose do PostgreSQL (loopback + volume persistente)
├── docs/                       # Arquitetura, ADRs, conexões e fundamentação científica
└── SCREEPS_WORLD_CommandCenter.bat  # Launcher standalone Windows (fora da IDE)
```

---

## Como Executar Localmente

### Pré-requisitos
- Node.js 22+, Docker Desktop e Screeps: World (servidor privado local ou conta MMO).

### 1. Subir o PostgreSQL local
Crie sua senha local em `.local-data/postgres_password` (arquivo ignorado pelo Git) e inicie o contêiner:
```powershell
docker compose -f infra/compose.yaml up -d
```

### 2. Compilar o núcleo do jogo
```powershell
npm ci
npm run build
```
O bundle único será gerado em `dist/main.js` — pronto para transferir à branch `default` do seu servidor privado ou conta Screeps.

### 3. Preparar o backend e aplicar migrations
```powershell
cd apps/lab-server
npm ci
copy .env.example .env
npm run prisma:generate
npm run prisma:migrate:deploy
npm run build
```

### 4. Abrir fora da IDE (Modo Standalone)
Dê um **duplo clique** em `SCREEPS_WORLD_CommandCenter.bat` na raiz do projeto. Ele valida o PostgreSQL Docker, inicia o servidor local em `127.0.0.1:4310` e abre automaticamente o **Centro de Comando** no navegador.

---

## Segurança e Governança
- **Zero segredos versionados:** `.env`, `.local-data/`, senhas, tokens Screeps e chaves de API são estritamente bloqueados pelo `.gitignore`.
- **Separação de ambientes:** dados de laboratório privado (`PRIVATE`) e mundo online (`MMO`) nunca se misturam no banco de dados.
- **Autonomia segura:** o sistema opera integralmente sem LLM; qualquer proposta do módulo DeepSeek é estruturada, validada por schema e nunca injeta código executável diretamente no jogo.

---

## Documentação Complementar
- [BLUEPRINT.md](BLUEPRINT.md) — visão arquitetural e evolução cognitiva
- [CHECKLIST.md](CHECKLIST.md) — estado atual e marcos executados
- [CHANGELOG.md](CHANGELOG.md) — histórico cronológico de entregas
- [docs/decisions/ADR-001-PERSISTENCIA.md](docs/decisions/ADR-001-PERSISTENCIA.md) — decisão PostgreSQL + Prisma 7
- [docs/architecture/MODELO_DE_DADOS.md](docs/architecture/MODELO_DE_DADOS.md) — modelagem relacional
- [docs/research/ESTUDO_CONDUTAS_SCREEPS_V1.md](docs/research/ESTUDO_CONDUTAS_SCREEPS_V1.md) — base estratégica de condutas Screeps
