# Estudo Aprofundado de Boas Práticas e Condutas Screeps — Base da Ação Evolutiva (v1)

**Data:** 18/12/2026 · **Fase:** F2.1 · **Propósito:** estabelecer um ponto de partida técnico sólido e comprovado de condutas operacionais do grupo Screeps para que nossa IA evolutiva (`B0` → `B1` → `L1` → `EVOLUTIONARY`) aprenda a otimizar sobre fundamentos reais, em vez de desperdiçar gerações redescobrindo sobrevivência básica.

---

## 1. Física e constantes fundamentais do Screeps
Conhecer a matemática exata do ambiente evita heurísticas arbitrárias e define os limites físicos das nossas políticas:

### 1.1 Partes de corpo e custos
| Parte | Custo | Efeito principal | Fadiga gerada |
|---|---:|---|---|
| `WORK` | 100 | Coleta `2` energia/tick, constrói `5`/tick, repara `100` hits/tick (custa 1 energia), faz upgrade `1`/tick | +2 (plain) / +1 (road) / +10 (swamp) |
| `CARRY` | 50 | Armazena até `50` unidades; **não gera fadiga quando vazio** | Só quando carregado |
| `MOVE` | 50 | Reduz `2` de fadiga/tick | 0 |
| `TOUGH` | 10 | +100 HP (absorção de dano) | Sim |
| `ATTACK` | 80 | 30 dano corpo-a-corpo | Sim |
| `RANGED_ATTACK` | 150 | 10 dano à distância (1–3 tiles) | Sim |
| `HEAL` | 250 | Cura 12 HP (adjacente) / 4 HP (distância) | Sim |

- **Vida útil:** `1.500 ticks` por creep (exceto com `CLAIM`, que dura `600 ticks`).
- **Tempo de spawn:** `3 ticks` por parte de corpo (um creep de 6 partes leva 18 ticks para nascer).
- **Regeneração passiva do Spawn:** abaixo de 300 de energia na sala, o Spawn regenera `1 energia/tick` automaticamente — mecanismo vital para recuperação de colapso.

### 1.2 Economia das Energy Sources e RCL (1 a 4 — foco inicial)
- Em salas controladas (*owned*), cada `Source` possui **3.000 de energia** e regenera completamente a cada **300 ticks** → taxa sustentável de **10 energia/tick por Source**.
- Como cada `WORK` extrai `2 energia/tick`, exatamente **5 partes `WORK`** esgotam uma source em sincronia perfeita com a regeneração (`5 × 2 = 10/tick`). Em uma sala com 2 sources, o teto teórico de produção local é **20 energia/tick** (ou **2.000 energia / 100 ticks**).
- **Capacidade energética por RCL:**
  - **RCL 1:** 1 Spawn = **300** energia máx. (0 extensions).
  - **RCL 2:** +5 extensions (50 cada) = **550** energia máx. (desbloqueia Containers e Ramparts).
  - **RCL 3:** +10 extensions = **800** energia máx. (desbloqueia **Tower** — defesa e reparo automatizados).
  - **RCL 4:** +20 extensions = **1.300** energia máx. (desbloqueia **Storage** — pulmão de 1.000.000 de energia).

---

## 2. Arquitetura de condutas da colônia (do bootstrap à especialização)

A regra de ouro da engenharia de colônias no Screeps é **desacoplar Produção, Logística e Consumo** assim que a energia disponível permitir.

### 2.1 Estágio Inicial — RCL 1 (300 energia): *Workers Generalistas*
Enquanto não há containers nem extensions:
- **Papéis:** `harvester` (abastece Spawn/Extensions), `upgrader` (evolui Controller) e `builder` (constrói Extensions/Containers/Roads quando houver `ConstructionSite`).
- **Corpo padrão RCL 1 (200 a 300 energia):**
  - Emergência / Bootstrap: `[WORK, CARRY, MOVE]` = **200 energia** (nunca falha se o Spawn tiver ≥ 200).
  - RCL 1 nominal: `[WORK, WORK, CARRY, MOVE]` = **300 energia** ou `[WORK, CARRY, CARRY, MOVE, MOVE]` = **300 energia** (o segundo se move melhor em terreno `plain` sem estradas; escolha excelente para ser testada/evoluída pela IA conforme distância da Source!).

### 2.2 Estágio Estruturado — RCL 2+ (≥ 550 energia): *Static Mining + Hauling*
Creeps que andam de um lado para o outro carregando partes `WORK` desperdiçam ticks de mineração. O padrão de alto desempenho separa os papéis:
1. **Static Miner (Harvester estacionário):**
   - Posiciona-se sobre o **Container** adjacente à Source (ou drop-mining inicial) e chama `.harvest()` todo tick sem se mover.
   - Corpo alvo RCL 2 (550 energia): `[WORK, WORK, WORK, WORK, WORK, MOVE]` = **550 energia** (extrai os 10/tick completos!) ou `[WORK, WORK, WORK, WORK, CARRY, MOVE]` = **500** quando precisa reparar o próprio container.
   - **Pre-spawning:** iniciar o spawn do substituto quando `ticksToLive` do miner atual for menor que `(tempo_de_spawn + distância_até_source)` evita buracos na produção.
2. **Hauler (Logística pura):**
   - **Zero `WORK`**, apenas `CARRY` + `MOVE` (proporção `1:1` sem estradas; `2:1` quando houver estradas pavimentadas).
   - Coleta energia caída no chão (`RESOURCE_ENERGY`, prioridade antes que decaia) e dos containers das sources.
   - **Fila de prioridade de entrega:**
     1. `Spawn` e `Extensions` (mantém a colônia capaz de produzir creeps);
     2. `Tower` (se existir e energia < limiar de defesa, ex.: 70%);
     3. `Container do Controller` / `Upgraders`;
     4. `Storage` (RCL 4+).
3. **Upgrader:**
   - Consome energia do container próximo ao Controller (ou busca quando não há container), focado em maximizar `WORK` para subir RCL rapidamente sem estrangular o Spawn.
4. **Builder / Repairer:**
   - Constrói `Extensions`, `Containers`, `Tower` e `Roads` prioritárias.
   - Repara estruturas críticas (`Container` decai 5.000 hits a cada 100 ticks; estradas decaem com uso) evitando desperdício de energia em muralhas no início do jogo.
   - Quando não há obras nem reparos urgentes, atua temporariamente como `upgrader` auxiliar (zero ociosidade).

---

## 3. Restrições duras de sobrevivência (nunca violáveis pela IA)
Qualquer experimento evolutivo ou ajuste de política (`B1`/`L1`/DeepSeek) opera **abaixo** destas travas de segurança:

1. **Recuperação de Colapso (Deadlock Recovery):**
   - Se `harvesters + miners === 0` (ou `haulers === 0` em modo estático com containers) **e** `energyAvailable < custoDoCorpoIdeal`:
   - A fila de spawn entra em **modo emergência** e cria imediatamente um creep mínimo `[WORK, CARRY, MOVE]` (`200` energia) assim que o Spawn atingir 200. Toda exploração de aprendizado é suspensa até a população mínima estabilizar.
2. **Proteção do Controller:**
   - Se `controller.ticksToDowngrade < 3000`, um creep disponível é forçado a fazer upgrade imediatamente.
3. **Prevenção de desperdício de energia no chão:**
   - Energia dropada decai a cada tick (`ceil(amount / 1000)`). Haulers/workers dão prioridade a recursos caídos próximos antes de colher novamente.
4. **Defesa básica e registro de ameaça:**
   - Detectar hostis (`FIND_HOSTILE_CREEPS`) a cada tick; registrar evento de telemetria imediato; acionar Tower (RCL 3+) priorizando hostis com `HEAL`/`ATTACK`; acionar `Safe Mode` somente sob ameaça real ao Spawn/estruturas críticas.
5. **Orçamento de CPU e Bucket:**
   - Se `Game.cpu.bucket < 2000`, suspender tarefas não essenciais (recalculo de planos, telemetria detalhada extra) mantendo apenas coleta, entrega ao Spawn e defesa.

---

## 4. Boas práticas de CPU, Memória e Telemetria Offline
1. **Limpeza de memória morta:** apagar `Memory.creeps[name]` de creeps inexistentes em `Game.creeps` todo tick (ou a cada N ticks) para evitar crescimento infinito e custo de `JSON.parse`/`JSON.stringify`.
2. **Redução de `room.find()` e Pathfinding:**
   - `moveTo` com `reusePath: 5..10` (ou cache de caminho) reduz drasticamente o gasto de CPU.
   - IDs de objetos estáticos (`sources`, `spawn`, `controller`) ficam em cache global/memória e são resolvidos com `Game.getObjectById`.
   - Evitar alocação pesada dentro de loops por creep.
3. **Telemetria compacta para leitura offline (`RawMemory`):**
   - `RawMemory.segments[0]`: **Snapshot atual** da sala (tick, RCL, energia disponível/capacidade, contagem por papel, CPU usada, bucket, modo da política ativa, `policyVersion`).
   - `RawMemory.segments[1]`: **Buffer rotativo de eventos** (`streamEpoch`, `seq` monotônico, `tick`, `kind`, `payload` compacto) — registra spawns, mortes/colapsos, decisões relevantes (`Decision`), avaliações de resultado (`Experience`) e alertas de hostis.
   - Quando o aplicativo local conectar após um período offline, ele lê esses segmentos, deduplica por `(colonyId, streamEpoch, seq)`, grava no PostgreSQL e aponta eventuais lacunas se o buffer tiver dado a volta.

---

## 5. Consenso do Meta Atual da Comunidade (2024–2026)
Levantamento de práticas consolidadas em `r/screeps`, wiki comunitária (`screepspl.us`) e bots open-source de referência (*Overmind*, *The-International / Commune*):

1. **Progressão gradual (sem over-engineering no dia 1):** iniciar com papéis claros via máquina de estados (FSM) no RCL 1, separar **Static Miner + Hauler** no RCL 2–4, introduzir **Links** no RCL 5+ e convergir para **1 Upgrader de 15 `WORK`** no RCL 8.
2. **Corpo dinâmico baseado em capacidade real:** calcular o corpo dinamicamente conforme `room.energyCapacityAvailable` (com fallback imediato para `room.energyAvailable` em modo emergência), evitando corpos fixos que subaproveitam extensions ou travam o spawn.
3. **Evolução para *Task System / Job Board*:** nos bots modernos, em vez de prender creeps rigidamente a um único papel, a sala publica uma fila priorizada de tarefas (*abastecer extension*, *reparar container*, *construir*, *fazer upgrade*) e os creeps puxam a tarefa de maior prioridade compatível com seu corpo — encaixe perfeito para a nossa camada `B1`/`L1` evoluir pesos de prioridade.
4. **Layout de base (*Stamps* vs. *Bunker*):** bases modernas usam módulos pré-desenhados (*stamps*, ex.: blocos 3×3/5×5 de extensions com estradas) ou *bunkers* compactos posicionados por algoritmos de terreno (*Distance Transform* + *Floodfill*). No MVP (RCL 1–3), priorizamos economia/logística antes de automatizar o *room planner*.
5. **Padrão *Virtual OS / Scheduler* e cache por tick (DOD):** separar tarefas críticas (todo tick) de rotinas periódicas (`Game.time % N === 0`) e cachear lookups da sala por tick para controlar CPU.

---

## 6. Ponte para a Ação Evolutiva: Parâmetros Evoluíveis (`PolicyVersion`)

Este é o elo direto entre as boas práticas do Screeps e o nosso motor de IA evolutiva. Em vez de a IA "chutar código aleatório", cada `PolicyVersion` controla um conjunto **explícito, tipado e limitado** de parâmetros de conduta:

| Parâmetro (Gene da Política) | Valor Inicial (`B0`) | Faixa Segura | O que a IA aprende / observa |
|---|---:|---|---|
| `targetHarvestersPerSource` | `2` (RCL 1) / `1` (static) | `1` a `3` | Saturação de tiles da source vs. energia ociosa |
| `targetUpgraders` | `2` | `1` a `5` | Velocidade de progresso de RCL vs. esvaziamento do Spawn |
| `targetBuilders` | `1` | `0` a `3` | Velocidade de obra vs. impacto na reserva de energia |
| `workerBodyProfile` | `BALANCED` | `WORK_HEAVY` / `BALANCED` / `CARRY_HEAVY` | Eficiência líquida conforme distância da Source ao Spawn |
| `spawnEnergyReserveRatio` | `0.0` (em emergência) / `0.5` | `0.2` a `0.8` | Evitar spawnar creeps pequenos demais vs. esperar demais |
| `repairThresholdRatio` | `0.75` | `0.40` a `0.90` | Custo de manutenção de containers/estradas vs. risco de quebra |
| `upgradeReserveThreshold` | `0.50` | `0.20` a `0.85` | Priorizar energia para Spawn/Extensions vs. acelerar Controller |
| `reusePathTicks` | `5` | `3` a `15` | Economia de CPU vs. travamento por colisão de creeps |
| `snapshotIntervalTicks` | `20` | `10` a `100` | Granularidade histórica offline vs. custo de serialização |

### Como o ciclo evolutivo fecha na prática
1. **No jogo (`B0` → `B1` → `L1`):** a colônia executa a política ativa, respeita as restrições duras da Seção 3 e grava `ColonySnapshot`, `TelemetryEvent`, `Decision` e `Experience`.
2. **No aplicativo local (`apps/lab-server`):** ao conectar após período offline, calcula métricas reais (energia útil líquida/100 ticks, taxa de colapso, tempo de recuperação, progresso de RCL, média/p95 de CPU).
3. **Na evolução (`StrategyEstimate` + DeepSeek interno):**
   - O estimador `L1` atualiza o valor esperado de cada conduta por contexto (ex.: `RCL1_LOW_ENERGY`, `RCL2_BUILDING`, `RCL2_STABLE`).
   - O módulo **DeepSeek interno** (opcional) lê o resumo estruturado do período offline e sugere mutações justificadas nos parâmetros da tabela acima, criando uma nova `PolicyVersion` (`DRAFT`) para validação no laboratório privado antes de qualquer promoção.

---

## 6. Próxima entrega prática derivada deste estudo (`F2.2`)
Implementar a colônia **`B0` modular** em TypeScript (`src/`), já preparada para receber os parâmetros de `PolicyVersion` acima:
- `src/policy/types.ts` e `src/policy/b0-default.ts` (parâmetros tipados e limites seguros);
- `src/roles/` (`harvester.ts`, `upgrader.ts`, `builder.ts`) com máquina de estados simples (`harvesting` / `delivering`);
- `src/colony/` (`spawn-manager.ts` com recuperação de colapso, `memory-cleaner.ts`, `telemetry-writer.ts` gravando `RawMemory`);
- `src/main.ts` orquestrando o ciclo com medição real de CPU (`Game.cpu.getUsed()`).
