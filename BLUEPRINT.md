# BLUEPRINT — Arquitetura e Visão de Produto

**Versão:** 0.2.0 · **Data:** 18/12/2026

## 1. Visão e propósito
Construir um ecossistema de **Inteligência Artificial Adaptativa e Evolutiva** em TypeScript utilizando **Screeps: World** como laboratório real e contínuo.

O sistema atende a dois objetivos simultâneos:
1. **Produto real executável:** um aplicativo local (capaz de rodar fora da IDE, como executável/serviço standalone) que conecta à conta Screeps, lê o histórico acumulado durante o período offline, compreende o que aconteceu (gargalos, mortes, eficiência energética, CPU), registra tudo em PostgreSQL e propõe/evolui padrões, métricas e ações.
2. **Formação prática em engenharia e IA:** consolidar arquitetura limpa, modelagem relacional com PostgreSQL + Prisma, observabilidade, algoritmos de decisão/aprendizado e integração controlada de IA generativa dentro do backend.

> **Princípio científico:** autonomia, adaptação e evolução funcional são mensuráveis em métricas reais da colônia; não alegamos consciência subjetiva.

---

## 2. Arquitetura do sistema (dois mundos desacoplados)

```mermaid
flowchart LR
  subgraph Screeps["Runtime Screeps (24/7 autônomo)"]
    G["Núcleo TS -> JS\n(Condutas + Utility + L1)"] --> M["Memory / RawMemory\n(Estado + Telemetria compacta)"]
  end

  subgraph LocalApp["Aplicativo Local (Executável / Backend Node)"]
    C["Coletor de Histórico Offline\n(Read-only inicial)"] --> P["Prisma ORM 7"]
    P --> DB[("PostgreSQL Docker")]
    DB --> EV["Motor de Análise e Evolução\n(Padrões, Métricas, Políticas)"]
    DB --> API["API Local (Fastify)"]
    API --> UI["Dashboard / App Desktop"]
    EV -. "análise opcional\n(JSON validado)" .-> DS["DeepSeek API\n(Interno ao sistema)"]
    EV -. "promoção autorizada\n(futuro)" .-> G
  end

  M --> C
```

### Separação de responsabilidades
- **Runtime do jogo (`src/` -> futuro `apps/game`):** TypeScript puro compilado para JS. Sem Node `fs`, rede, Prisma, Docker ou LLM. Roda sozinho mesmo com o PC desligado e mantém a colônia viva + buffer compacto de eventos.
- **Backend local (`apps/lab-server`):** coleta o histórico offline do Screeps, deduplica eventos, persiste via **Prisma 7 + PostgreSQL**, calcula métricas, executa o motor de evolução de políticas e expõe API local.
- **Módulo DeepSeek interno (opcional, no `apps/lab-server`):** recebe resumos estruturados do histórico offline no banco, gera diagnósticos explicáveis e propostas de ajuste de parâmetros/condutas (validadas por schema e registradas com custo/tokens). Nunca roda no jogo nem aplica código arbitrário.
- **Interface / Executável standalone (`apps/dashboard` + empacotamento futuro):** permite abrir o sistema fora da IDE (executável local), acompanhar o que aconteceu offline, auditar decisões da IA e aprovar evoluções de política.

---

## 3. Stack técnica definida
- **Linguagem:** TypeScript (`strict: true`).
- **Runtime do jogo:** TS compilado para CommonJS (`ES2016`), `@types/screeps`.
- **Backend local:** Node.js 22+, ESM (`NodeNext`), Fastify (para API local).
- **Persistência (ADR-001):** PostgreSQL 18 em Docker (`127.0.0.1:15432`, volume persistente) + **Prisma 7** (`@prisma/adapter-pg` + `pg`).
- **Interface e empacotamento (fases seguintes):** React + Vite (dashboard local) com empacotamento posterior como aplicativo standalone/executável (ex.: binário local com launcher ou Tauri/Electron) para operar sem IDE.
- **IA consultiva interna:** DeepSeek API (OpenAI-compatible) acionada apenas pelo backend, com chave em `.env` local.

---

## 4. Evolução cognitiva da colônia (do estudo à autonomia evolutiva)

### Etapa obrigatória de fundação estratégica
Antes de codificar as estratégias de conduta do grupo Screeps, realizaremos um **estudo aprofundado de boas práticas e condutas operacionais do Screeps** (economia de energia, papéis de creeps, sizing de corpo, recuperação de colapso, gerenciamento de CPU/bucket, construção, defesa e limites de `Memory`/`RawMemory`). Esse estudo será o **ponto de partida técnico** da nossa ação evolutiva, garantindo que a IA não tente "redescobrir o básico" às cegas.

### Camadas de inteligência
1. **B0 — Baseline de Sobrevivência e Condutas Fundamentais:** regras sólidas de economia, spawn, upgrade, manutenção e recuperação de emergência, gravando telemetria estruturada.
2. **B1 — Utility AI Coordenada:** agentes lógicos (economia, população, construção, defesa) pontuando ações admissíveis sob um árbitro central que resolve conflitos de energia/CPU.
3. **L1 — Aprendizado Incremental Contextual:** atualização de valor estimado por contexto/ação com base em resultados reais observados ticks depois (recompensa atrasada), com limites de segurança e fallback automático.
4. **Evolução de Políticas & Análise Offline:** comparação de versões de política (`PolicyVersion`), identificação de gargalos no histórico offline, ajuste evolutivo de parâmetros e geração de hipóteses assistida pelo módulo DeepSeek interno.
5. **Expansão futura:** GOAP, aprendizado por reforço tabular/contextual avançado, algoritmos evolutivos e multi-room/MMO mediante validação prévia em laboratório privado.

---

## 5. Segurança, operação offline e limites
- **Offline-first no jogo:** se o PC desligar, a colônia continua autônoma com sua política ativa e grava eventos em buffer rotativo (`RawMemory`). Ao reconectar, o app local sincroniza os eventos disponíveis, detecta lacunas e resume o período offline.
- **Read-only primeiro:** a integração com o Screeps (privado e, futuramente, MMO) começa estritamente em modo leitura. Qualquer canal de envio de parâmetros/políticas ao jogo será versionado, idempotente, limitado por faixas seguras e autorizado separadamente.
- **Segredos isolados:** senhas, tokens Screeps e chave DeepSeek ficam exclusivamente em `.local-data/` e `.env` (ignorados pelo Git).
