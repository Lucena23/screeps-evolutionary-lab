# AKSURIM ORION — Plataforma de Inteligência Evolutiva 24/7

> **Desenvolvido por Aksurim Software · Joannderson Lucena**  
> Inteligência adaptativa e auto-evolutiva com memória permanente, curiosidade epistêmica, auditoria científica de maturidade (IMC) e operação autônoma 24/7 na nuvem.

---

## Propósito Científico e Visão de Produto

O **AKSURIM ORION** nasce com o objetivo de construir uma **inteligência adaptativa e evolutiva própria** — capaz de observar ambientes reais, aprender por tentativa e recompensa atrasada, questionar o que ainda não entende, validar conhecimento na prática e transferir experiência para novos domínios no futuro.

Neste primeiro ciclo, o **Screeps: World (MMO `shard3`)** atua como **Laboratório Vivo #1**: um ambiente contínuo 24/7 com regras reais de economia, logística, energia, CPU, defesa contra invasores e expansão territorial onde cada decisão do ORION gera consequências mensuráveis.

---

## Arquitetura em Produção 24/7 (100% Nuvem Gratuita)

```
┌────────────────────────────────────────────────────────────────────────┐
│  LABORATÓRIO #1 — SCREEPS: WORLD MMO (src/ -> dist/main.js)            │
│  • Motor Cognitivo B1 + L1 (Utility AI + Aprendizado Incremental Q)    │
│  • Defesa Anti-Zero (Torres >= 700 E, Paladinos Ranged+Heal, SafeMode) │
│  • Telemetria compacta em RawMemory.segments[0..1] + Comandos [2]      │
└───────────────────────────────┬────────────────────────────────────────┘
                                │ HTTPS (Cron 60s · GET/POST)
┌───────────────────────────────▼────────────────────────────────────────┐
│  CLOUDFLARE WORKERS + STATIC ASSETS (apps/orion-cloud/)                │
│  • Domínio próprio com HTTPS: https://orion.joannderson.com.br         │
│  • Pulmão 24/7: Cron Trigger (*/1 * * * *) mesmo com PC desligado      │
│  • Kill Switch persistido: liga/desliga vínculo no painel ou Telegram  │
│  • Login seguro (HMAC-SHA256 + Cookie HttpOnly)                        │
│  • Motor de Curiosidade Epistêmica + Auditor de ROI Cognitivo          │
│  • Webhook Telegram (/pausar, /retomar, /status + botões inline)       │
└──────────────┬───────────────────────────────────────┬─────────────────┘
               │ @neondatabase/serverless              │ Sob demanda (aprovado)
┌──────────────▼──────────────────┐     ┌──────────────▼─────────────────┐
│  NEON POSTGRESQL (AWS São Paulo)│     │  ORÁCULO EXTERNO (DeepSeek)    │
│  • 13 tabelas Prisma + histórico│     │  • Só acionado com aprovação   │
│  • Snapshots, Decisões, L1, IMC │     │  • FinOps real em US$ e R$     │
│  • Grafo de Conhecimento & ROI  │     │  • Sistema opera 100% sem LLM  │
└─────────────────────────────────┘     └────────────────────────────────┘
```

---

## Rigor Científico — IMC v2 (Índice de Maturidade Cognitiva · 0–1000)

Para evitar números inflados ou métricas cosméticas, o **IMC v2** avalia o ORION em **5 eixos independentes (200 pontos cada)**, todos auditáveis diretamente no PostgreSQL:

| Eixo | Máx. | O que mede de verdade |
|---|---:|---|
| **1. Experiência & Estabilidade (`L1`)** | 200 | Volume estatístico real de decisões avaliadas (`100 ticks`) e taxa de recompensa positiva. |
| **2. Superação Real de Heurística** | 200 | Quantas vezes o aprendizado `L1` superou a regra fixa `B1` (`l1OverrodeB1Count`) e diversidade de contextos dominados. |
| **3. Conhecimento Validado na Prática** | 200 | **Regra de veracidade:** armazenar resposta (`STORED`) vale **0 pts**. Só pontua quando aplicado (`APPLIED`) e comprovado com ganho real (`VALIDATED`). |
| **4. Autocorreção após Erros** | 200 | Taxa real de recuperação de recompensa no mesmo contexto após decisões ruins ou emergências. |
| **5. Transferência Multi-Ambiente** | 200 | Travado em `40/200` enquanto opera em 1 laboratório; só evolui até `200` ao conquistar novos ambientes/mundos. |

---

## Estrutura do Repositório

- `src/` — Runtime TypeScript compilado via `esbuild` (`dist/main.js`) para o Laboratório #1 (Screeps: World):
  - `src/cognitive/` — Classificador de contexto, Utility AI (`B1`) e Aprendizado Incremental (`L1`) calibrado por RCL.
  - `src/colony/` — Spawn manager, auto-planner, defesa anti-zeragem de Torres, Links, policy loader com Auto-Rollback e console colorido.
  - `src/roles/` — `miner`, `hauler`, `harvester`, `upgrader`, `builder`, `defender`, `reserver`, `remote-miner`, `remote-hauler`, `remote-defender`.
- `apps/orion-cloud/` — Worker 24/7 da Cloudflare (API, Cron 60s, Auth, Kill Switch, Curiosidade, Prova de ROI, Webhook Telegram e Static Assets).
- `apps/lab-server/` — Servidor local Node.js + Prisma 7 + PostgreSQL Docker + Frontend **ORION Mission Control** (`public/`).
- `docs/` — Decisões arquiteturais (`ADR-001`), modelo de dados, plano de conexões e estudos de condutas.

---

## Comandos Principais

```powershell
# Compilar runtime do Laboratório Screeps (dist/main.js)
npm run build

# Validar e publicar ORION 24/7 na Cloudflare (orion.joannderson.com.br)
cd apps/orion-cloud
npm run typecheck
npx wrangler deploy

# Rodar servidor local (opcional / backup)
cd apps/lab-server
npm run typecheck
npm run build
```

---

## Segurança e Governança

- **Zero segredos no repositório:** `.env`, senhas, tokens Screeps/DeepSeek/Telegram ficam exclusivamente fora do Git e nos **Secrets criptografados da Cloudflare**.
- **Controle humano de custos (FinOps):** toda pergunta do Motor de Curiosidade exibe previsão em `US$` e `R$` e só consulta o Oráculo após aprovação explícita no painel ou no Telegram.
- **Kill Switch instantâneo:** o operador pode pausar ou retomar o vínculo 24/7 com 1 clique no painel ou enviando `/pausar` e `/retomar` no Telegram.
