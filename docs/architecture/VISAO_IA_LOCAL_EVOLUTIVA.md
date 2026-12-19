# Visão de Arquitetura — Projeto 2.0: IA Local Adaptativa e Evolutiva

**Data:** 19/12/2026 · **Status:** Documento de alinhamento e debate estratégico (pré-execução)  
**Relação com este repositório:** `screeps-evolutionary-lab` permanece ativo como **Laboratório Vivo v1** rodando 24/7 no MMO e gerando histórico real, enquanto o **Projeto 2.0** será construído em um **repositório separado e agnóstico de domínio**. Quando o 2.0 atingir maturidade, ele assumirá a administração estratégica do Screeps World (e poderá governar outros domínios da Aksurim Software).

---

## 1. Propósito Central ("Sensação JARVIS")
Construir uma **Inteligência Artificial própria, local, adaptativa e crítica**, capaz de operar com os recursos de hardware locais disponíveis (sem dependência obrigatória de APIs pagas), que:
- **Entende o ambiente e o histórico real** do usuário/sistema por meio de dados factuais persistidos;
- **Não bajula nem valida ideias fracas:** aponta gargalos, riscos ocultos, inconsistências e decisões subótimas de forma direta e fundamentada em números;
- **Aprende com as consequências reais** (recompensa atrasada) e com o **perfil de governança do fundador** (o que é aprovado, rejeitado ou deixado em standby);
- **Propõe, argumenta e executa sob autorização explícita** (*Human-in-the-Loop*), com travas duras de segurança e rollback automático.

---

## 2. Sugestões de Codinome Provisório para o Projeto 2.0
- **Aksurim ORION** *(recomendado)* — remete a navegação, precisão e observação estratégica contínua.
- **Aksurim NEXUS** — remete a núcleo integrador entre múltiplos ambientes (Screeps, automações, negócios).
- **Aksurim AEGIS** — foco em governança, proteção e tomada de decisão segura.
- **Aksurim KRONOS** — foco em memória temporal, análise histórica e evolução ao longo do tempo.

---

## 3. Os 4 Pilares do Projeto 2.0

### Pilar 1 — Núcleo Cognitivo Agnóstico (`cognitive-core`)
- Extrair e generalizar o motor `B1` (Utility AI) + `L1` (Aprendizado Incremental Contextual com recompensa atrasada e exploração controlada) em uma biblioteca TypeScript pura, **sem dependência de Screeps**.
- Contrato universal: `Observation → Context → AdmissibleActions → Decision → DelayedOutcome → Reward → PolicyUpdate`.

### Pilar 2 — Memória Factual e Comparador Científico de Políticas
- Persistência em PostgreSQL + Prisma com separação clara entre **telemetria bruta** (sujeita a retenção) e **conhecimento consolidado** (`PolicyVersion`, `StrategyEstimate`, `PolicyProposal`, episódios relevantes).
- **Comparador A/B de `PolicyVersion`:** mede automaticamente se a política `vN+1` realmente superou `vN` em métricas objetivas (eficiência, estabilidade, custo/CPU e taxa de falhas), evitando viés de confirmação.

### Pilar 3 — Memória Episódica / Raciocínio Baseado em Casos (CBR)
- Evolução posterior à estabilização do LLM local: recuperar episódios históricos semelhantes no PostgreSQL para gerar propostas e alertas determinísticos antes mesmo de consultar o modelo generativo.

### Pilar 4 — Estrategista 100% Local (Ollama / llama.cpp · Custo Zero)
- Motor generativo rodando **localmente no hardware da máquina** (ex.: GPU AMD Radeon RX 5600 XT via Vulkan / LM Studio ou Ollama com modelos quantizados de 7B–8B como `Qwen2.5-7B-Instruct` ou `DeepSeek-R1-Distill-Qwen-7B`), mantendo compatibilidade opcional com provedores em nuvem via contrato **OpenAI-compatible**.
- **Persona Anti-Bajulação:** prompt de sistema estruturado exigindo abertura pelos riscos/gargalos, validação estrita de schema JSON e memória das decisões humanas anteriores (`APPLIED` / `REJECTED` / `STANDBY`).

---

## 5. Evolução para "Autoconsciência Funcional" (Metacognição Operacional)

> **Rigor científico:** em engenharia de software, não alegamos consciência subjetiva/biológica. O que **podemos e vamos construir de verdade** é **Autoconsciência Funcional** — propriedades arquiteturais inspiradas em *Global Workspace Theory* e *Metacognição Computacional* que elevam o sistema muito além de um assistente reativo comum.

As **6 camadas** que dão vida a essa autonomia no Projeto 2.0:

1. **Espaço Global de Trabalho (*Global Workspace* — Atenção Contínua):**
   - Um daemon local analisa continuamente os fluxos do ambiente, descarta ruído e promove para o "foco de atenção" apenas anomalias, conflitos de objetivo e oportunidades reais.
2. **Modelo de Si Mesma (*Self-Model*):**
   - A IA monitora sua própria taxa de acerto histórica, nível de confiança/incerteza por domínio, custo de recursos e pontos cegos — sabendo dizer *"não tenho evidência suficiente ainda"* em vez de chutar.
3. **Crítico Interno (*Metacognição / Devil's Advocate*):**
   - Antes de propor qualquer ação, um segundo passo interno tenta **refutar a própria hipótese**, apresentando ao fundador: recomendação + grau de confiança + principal contra-argumento.
4. **Memória Autobiográfica & Consolidação Offline ("Ciclo de Sono"):**
   - Em rotinas periódicas, o sistema compacta eventos brutos em lições aprendidas de longo prazo (memória episódica → semântica), preservando continuidade de identidade ao longo de semanas e meses.
5. **Iniciativa Proativa Segura (*Bounded Agency*):**
   - Em vez de apenas esperar comandos, a IA dispara alertas e briefings proativos quando identifica desvios relevantes — sempre respeitando travas duras de segurança e aprovação humana (*Human-in-the-Loop*).
6. **Co-evolução com o Fundador (*Preference Alignment* sem Bajulação):**
   - Aprende a partir do histórico de propostas (`APPLIED` / `STANDBY` / `REJECTED`) o estilo estratégico e a tolerância a risco do fundador, mas mantém a regra inviolável de **contestar decisões quando os dados mostrarem risco à meta**.

---

## 6. Estratégia de Convivência e Migração (v1 → 2.0)
1. **Fase Atual (v1 viva):** `screeps-evolutionary-lab` continua operando no MMO (`W3S57`), acumulando histórico real de RCL 1 → RCL 4+, invasões, decisões `L1` e governança de propostas.
2. **Construção do Projeto 2.0 (repositório separado):** nasce limpo com `cognitive-core`, suporte nativo a **LLM Local (Ollama/LM Studio)**, **Comparador de Políticas** e adaptadores plugáveis por domínio.
3. **Integração ao Screeps (Cutover seguro):** o Projeto 2.0 conecta-se ao mesmo protocolo de telemetria (`RawMemory.segments[0..1]`) e comando (`segment 2`) do Screeps World, assumindo a administração da colônia com histórico preservado e zero interrupção no jogo.
