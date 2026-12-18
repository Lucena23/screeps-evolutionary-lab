# SCREEPS WORLD — Fase 01: Fundamentação científica e tecnológica

**Versão:** 0.1.0 · **Data:** 18/12/2026 · **Estado:** pesquisa documental concluída nesta iteração; viabilidade experimental pendente.  
**Natureza:** relatório de investigação e recomendações provisórias, não arquitetura final aprovada.

## 1. Propósito e questão de pesquisa

Construir uma inteligência própria em TypeScript que mantenha uma colônia de Screeps autônoma, observe suas condições, selecione ações, registre consequências, aprenda com experiências e ajuste estratégias sem depender de um LLM. A aplicação externa funciona como laboratório, observatório e eventual fonte de propostas de otimização. O desenvolvedor controla evolução arquitetural, custos e releases.

Questão: sob orçamento realista de CPU e memória, políticas adaptativas superam uma política fixa em cenários representativos, sem reduzir a sobrevivência da colônia ou depender de conectividade externa?

Distinguir: automação (regras programadas), autonomia (decidir sem supervisão constante), adaptação (alterar política frente à experiência), generalização (transferência para cenários não vistos), geração (compor planos ou hipóteses), metacognição funcional (monitorar o próprio desempenho e incerteza). Nenhuma dessas propriedades demonstra experiência subjetiva ou consciência. A pesquisa de Butlin et al. (2023) propõe indicadores relacionados a teorias científicas, não um teste definitivo de consciência [S10].

## 2. Método e limites da pesquisa

Revisão documental direcionada, não revisão sistemática: trabalhos fundadores, estudos de metodologia experimental, experiência profissional publicada em jogos e documentação oficial/precedentes de Screeps. Critérios: pertinência ao problema, custo computacional, persistência, explicabilidade, condições de aplicação, capacidade de teste e independência de provedores. Foram consultadas páginas, resumos e trechos de originais; não se afirma leitura integral de todos os artigos. Nenhuma medição no jogo ou instalação no PC do usuário foi realizada nesta fase. As recomendações são hipóteses de engenharia, não resultados experimentais. Fontes ao final.

## 3. Fundamentos e seleção

| Técnica / fonte | Aplicação proposta | Benefício | Restrição / decisão |
|---|---|---|---|
| Agentes inteligentes e arquitetura multiagente [S1] | Economia, população, construção, defesa e planejamento como responsabilidades lógicas coordenadas | Modularidade, autonomia, cooperação | Decisões concorrentes disputam recursos; começar com coordenador central, não um agente pesado por creep |
| BDI [S2] | Crenças (observações), desejos (objetivos), intenções (compromissos) | Explicabilidade e continuidade de objetivos | Aplicar conceitos pragmaticamente, sem motor lógico formal no MVP |
| Arquiteturas cognitivas [S3] | Memória de trabalho, declarativa e procedural; percepção, execução e aprendizado | Separar competências | Inspirar-se no Common Model, não implementar ACT-R/Soar completos |
| Utility AI [S4] | Seleção de ação por critérios normalizados | Baixo custo, auditável | Pesos iniciais heurísticos; não confundir pontuação com aprendizado |
| Case-Based Reasoning [S5] | Recuperar situações semelhantes, reutilizar, revisar e reter | Memória de experiências interpretável | Semelhança não comprova causalidade; limitar volume, indexar, validar contexto |
| Bandit / contextual bandit [S6][S7] | Escolher entre poucas estratégias permitidas em um contexto | Aprendizado incremental econômico | Recompensa atrasada, ambiente não estacionário; sem garantia de ótimo em Screeps. Separar contextos e considerar decaimento |
| Aprendizado por reforço / Q-learning [S8][S9] | Decisões sequenciais dependentes de estado e consequências futuras | Otimização a longo prazo | Estados enormes e parcialmente observáveis; Q-learning tabular somente após protótipo pequeno; teoremas de convergência têm hipóteses que não estão garantidas no MMO |
| GOAP [S11] | Compor ações com pré-condições e efeitos para objetivos | Planos gerados sem enumerar todos os caminhos | Busca limitada por horizonte/tempo; não rodar a cada tick; posterior |
| Agentes generativos [S12] | Memória/reflexão/planejamento assistidos por DeepSeek | Propostas e análises semânticas | O artigo investiga plausibilidade de comportamento, não consciência nem superioridade em Screeps; LLM opcional, não autoridade |
| Evolução genética e redes neurais | Buscar parâmetros ou políticas em laboratório com simulação | Espaço de busca maior | Adiar por custo, amostras e explicabilidade; não requisito do MVP |
| Meta-aprendizado | Escolher ou ajustar mecanismos de adaptação | Potencial evolução de segunda ordem | Pesquisa futura após estabelecer baseline e evidência de aprendizado |

**Escolha inicial:** regras de sobrevivência + Utility AI + aprendizado incremental contextual de políticas limitadas + memória de experiências. BDI e modelo cognitivo norteiam a organização. GOAP, Q-learning, otimização genética e redes neurais são alternativas a investigar em ordem de necessidade, não dependências obrigatórias.

## 4. Modelo de cognição funcional

Ciclo: observar -> atualizar crenças -> definir objetivo -> gerar alternativas permitidas -> filtrar restrições -> selecionar -> executar -> observar resultado -> atualizar conhecimento.

- Percepção: snapshot reduzido de economia, população, riscos e CPU; distingue dado observado de estimativa, marca tick e validade.
- Memória de trabalho: contexto transitório, dados reconstruíveis; cache nunca é a fonte de verdade.
- Memória episódica: experiência identificada (contexto, ação, motivo, política, objetivo, resultado, horizonte, eventos concorrentes).
- Memória semântica: agregados, relações e conhecimento aprendido por contexto, com contagem de amostras e idade.
- Memória procedural: catálogo versionado de políticas e ações permitidas.
- Metacognição funcional: monitor de falhas, consumo, qualidade do conhecimento, incerteza e mudança de contexto; pede reavaliação ou retorno a política segura.
- Ações: primitivas validadas contra estado atual e orçamento de recursos; o coordenador resolve conflitos e evita dois módulos comprometerem o mesmo recurso.
- Resultados: código de retorno OK não prova que o efeito ocorreu; reconciliar observação posterior [T5].

Agentes são módulos de software especializados. Creeps são executores de ações; podem ter estado próprio, mas o aprendizado inicial ocorre no nível da colônia, não em doze redes independentes.

## 5. Primeiro mecanismo de aprendizado proposto

### 5.1 Baseline, utilidade e política adaptativa

Baseline B0: regras fixas e recuperação de emergência. B1: mesma base, mais escolha por utilidade com pesos determinados antes do teste. L1: B1 mais ajuste incremental baseado em feedback.

Exemplo de utilidade (pesos ilustrativos e não aprovados): U(a|s) = 0,5 × benefício econômico + 0,3 × urgência + 0,2 × benefício futuro, subtraindo penalidades normalizadas por CPU e custo. Antes de calcular, rejeitar ações inviáveis ou perigosas. Resultado é uma preferência, não probabilidade de sucesso.

O primeiro aprendizado poderá estimar recompensa média para cada estratégia/contexto. Exemplo de atualização:

    Q_novo = Q_anterior + alfa × (recompensa - Q_anterior)

Com alfa constante (ex.: 0,2 apenas ilustrativo), experiências recentes ganham peso. Isso é uma estimativa incremental de valor, não Q-learning completo. Quando a recompensa é tardia, registrar a experiência como pendente e avaliar ao fim de um horizonte pré-definido. Se o contexto mudou substancialmente ou outra política interferiu, marcar resultado como inconclusivo ou aplicar regra de atribuição previamente definida. Não recompensar duas vezes o mesmo evento. Exploração limitada a opções seguras; começar com escolha aleatória semeada em laboratório e avaliar mecanismos UCB/contextuais depois [S6–S9].

### 5.2 Exemplo

Em fase econômica estável e sob déficit, candidatos podem ser: aumentar em uma unidade o alvo de harvesters (se houver espaço/capacidade), melhorar composição de corpo com energia suficiente, ou reduzir temporariamente tarefas não essenciais. Emergência não é experimento: recuperar capacidade mínima de coleta primeiro.

Supondo valor anterior 0,40, recompensa observada 0,80 e alfa 0,20, valor novo = 0,48. Se a experiência seguinte produzir 0,10, o valor passa a 0,404. Esse exemplo exibe mudança do conhecimento sem alterar o código-fonte. Não indica desempenho real.

### 5.3 Geração e limites

Um catálogo de ações e regras de composição poderá gerar planos inéditos dentro do espaço permitido. DeepSeek pode sugerir hipóteses; o sistema valida sintaxe, domínio, limites e resultados em teste. Não executar código arbitrário, comandos de console, instruções de texto ou deploy automático gerados por terceiros. A autonomia modifica parâmetros e políticas autorizadas. Mudanças estruturais exigem revisão, versionamento, testes e aprovação.

## 6. Restrições e viabilidade técnica de Screeps

| Evidência documental | Implicação |
|---|---|
| Jogo online executa loop continuamente; simulação ocorre localmente [T1–T2] | núcleo autônomo roda no jogo; desligar PC não interrompe MMO |
| Ações são intenções processadas após execução dos scripts [T1,T5] | feedback verificado em ticks posteriores |
| CPU disponível variável, bucket até 10.000, tickLimit até 500 conforme condições [T2] | scheduler monitora consumo real e reserva para funções essenciais; bucket não é orçamento sustentável |
| Memory até 2 MB [T3] | persistência operacional compacta |
| RawMemory: 100 segmentos de 100 KB, até 10 ativos; disponíveis no tick seguinte [T4] | buffer rotativo, IDs exclusivos de escritura, serialização limitada |
| HTTP externo é permitido com token de escopo, mas endpoints não constituem Web API pública documentada/estável [T6] | adaptador isolado, teste de contrato, degradação graciosa |
| GET memory-segment 360/h; POST 60/h; global 120/min [T6] | polling econômico, limites compartilhados, deduplicação e backoff |
| Código TypeScript compilado por bundler é prática existente [T7] | validar versão real do runtime, pacote de tipos e bundler; não copiar configurações antigas |
| Servidor privado oficial open source [T8]; PTR separado, reset periódico e custos de construção/upgrade diferentes [T9] | testes locais controlados; PTR para compatibilidade, não benchmark econômico fiel |
| Ferramentas externas de estatísticas existentes [T10] | demonstra precedente de telemetria, não aprendizado automático comprovado |

O runtime do jogo não é o processo Node.js local. Não presumir que APIs de rede, SQLite, fs ou módulos Node funcionem no código do jogo. O núcleo compartilhado deve ser TypeScript puro, com portas e adaptadores e compilação independente. Cache global pode desaparecer em reset; reconstruir a partir de estado persistido. Fixar runtime alvo só após verificação prática; versões atuais do MMO e do servidor privado podem diferir. O starter comunitário documenta versões antigas de Node, portanto não deve ditar a versão moderna do projeto.

## 7. Arquitetura candidata

```mermaid
flowchart TD
  W[Ambiente Screeps] --> P[Percepção]
  P --> M[Memória operacional]
  M --> C[Coordenador cognitivo]
  C --> G[Restrições e utilidade]
  G --> E[Executor de ações]
  E --> W
  W --> F[Avaliador de resultados]
  F --> L[Aprendizado incremental]
  L --> M
  F --> T[Telemetria em segmentos]
  T --> A[Adaptador HTTP local]
  A --> DB[(SQLite)]
  DB --> D[Dashboard]
  DB --> X[Laboratório e replay]
  X -. opcional .-> DS[DeepSeek]
  X --> V[Validação de propostas]
  V -. aprovação e caixa de comandos .-> C
```

Quatro limites: runtime do jogo, aplicação local, painel web e integração generativa opcional. Inicialmente um monorepo TypeScript com apps/game, apps/lab-server, apps/dashboard e packages/cognitive-core, contracts, adapters (nomenclatura provisória). Implementação modular, mas evitar microserviços prematuros. Stack candidata Node.js, npm workspaces, bundler compatível, React/Vite, Fastify, SQLite e Vitest; a escolha de dependências/versões será um ADR posterior. O servidor local pode ser monólito modular.

### 7.1 Protocolo de telemetria

Um segmento de snapshot mais segmentos rotativos de eventos quando necessário. Envelope versionado: schemaVersion, shard, room, streamEpoch, seq, tick, policyVersion, events. Chave de deduplicação (shard, streamEpoch, seq). Cada evento possui decisionId, contexto, ação proposta/aplicada, resultado observado, origem e timestamps de coleta. O coletor mantém cursor persistido; detecta lacunas, não inventa dados e informa idade do snapshot. Segmentar telemetria e caixa de comandos, cada um com escritor único. Não gravar credenciais em Memory.

Começar com uma leitura a cada 60 s = 60/h; duas leituras periódicas = 120/h, respeitando 360/h e outras utilizações do token. Backoff após 429, timeout e falha de rede; leitura adicional apenas com orçamento. Buffer de 80 KB e registros médios hipotéticos de 250 bytes armazena aproximadamente 320 eventos antes de sobrescrita, sem desconsiderar overhead (medir bytes reais). Se PC estiver offline e capacidade esgotar, perderemos parte do histórico; aprendizado essencial permanece no jogo.

### 7.2 Canal de comandos, posterior à leitura

Fase inicial estritamente read-only. Posteriormente: envelope commandId, schemaVersion, targetShard/room, expectedPolicyVersion, parameters, expiresAtTick. Tipos permitidos: ajuste de parâmetro limitado, alteração de modo de observação e promoção de política validada. Validar no jogo e registrar ACK aplicado/rejeitado/expirado. Processamento idempotente; sem sobrescrever segmento de telemetria; sem console arbitrário; manter rollback. Segurança com tokens distintos, mínimos privilégios, armazenamento de segredos local fora do Git, logs redigidos, limites por endpoint. Se o PC cair, política segura segue funcionando. Servidor local ligado apenas em loopback inicialmente.

### 7.3 Dashboard e explicabilidade

Visão geral: energia, população por função, RCL, CPU e bucket, saúde e idade dos dados. Decisões: contexto, alternativas, pontuações, ação, resultado observado, versão de política, motivo da rejeição. Aprendizado: amostras, média, variabilidade e contexto dos valores; jamais traduzir valores automaticamente em percentuais de inteligência. Experimentos: IDs, sementes, métricas, baseline, intervalos, artefatos. Memória: expiração e lacunas. Integrações: estado, orçamento, requisições e custo. Separar histórico e situação atual. React/Vite no navegador, Node/Fastify em localhost, SQLite para persistência; SSE candidato inicial por fluxo unidirecional simples.

### 7.4 DeepSeek e WebStorm

A JetBrains documenta configuração de provedores compatíveis com OpenAI no AI Assistant [T11]; a DeepSeek oferece endpoint compatível e saída JSON [T12]. Isso demonstra viabilidade documental, não compatibilidade testada do plugin específico. Copilot e DeepSeek têm papéis diferentes: manter Copilot para desenvolvimento e avaliar BYOK no IDE separadamente; consultar DeepSeek no laboratório via Node em casos relevantes. Começar com integração desligada, mock de respostas, orçamento zero até autorização. Depois: input resumido, limite de tokens, teto de gastos, contabilização de tentativas/saídas de raciocínio, cooldown, cache e validação por schema. Quota real do provedor também deve ser configurada quando disponível; custo teórico não é garantia. Chave nunca no frontend ou jogo.

## 8. Evidência, riscos e critérios

Hipóteses: H1 núcleo sobrevive desconectado; H2 L1 melhora métrica primária ante B1 sem regressão operacional; H3 políticas continuam úteis em cenário não utilizado no aprendizado; H4 telemetria retransmitida sem duplicar efeitos; H5 não há necessidade de LLM para os critérios do MVP.

A função de recompensa deve equilibrar recursos obtidos, progresso, custo e saúde da colônia sem premiar acúmulo de energia improdutivo. Restrições duras precedem qualquer recompensa. Exploração perigosa e objetivos mal definidos são riscos discutidos por Amodei et al. [S13]. O benefício precisa ser medido contra baseline e descrever incerteza, não apenas melhor execução [S14,S15].

O protocolo complementar detalha testes, critérios provisórios, ablação, ambientes e autorização. Não há resultados empíricos ainda.

## 9. Referências verificáveis

### Ciência e técnicas
- [S1] Wooldridge, M.; Jennings, N. R. (1995). Intelligent Agents: Theory and Practice. Knowledge Engineering Review, 10(2), 115–152. https://www.cs.ox.ac.uk/people/michael.wooldridge/pubs/ker95/ker95-html.html
- [S2] Rao, A. S.; Georgeff, M. P. (1995). BDI Agents: From Theory to Practice. ICMAS. https://cdn.aaai.org/ICMAS/1995/ICMAS95-042.pdf
- [S3] Laird, J. E.; Lebiere, C.; Rosenbloom, P. S. (2017). A Standard Model of the Mind. AI Magazine, 38(4). https://doi.org/10.1609/aimag.v38i4.2744
- [S4] Dill, K.; Mark, D. (2010). Improving AI Decision Modeling Through Utility Theory. GDC (referência profissional de jogos, não artigo revisado por pares). https://gdcvault.com/play/1012410/Improving-AI-Decision-Modeling-Through
- [S5] Aamodt, A.; Plaza, E. (1994). Case-Based Reasoning: Foundational Issues, Methodological Variations, and System Approaches. AI Communications, 7(1). https://doi.org/10.3233/AIC-1994-7104
- [S6] Auer, P.; Cesa-Bianchi, N.; Fischer, P. (2002). Finite-time Analysis of the Multiarmed Bandit Problem. Machine Learning, 47, 235–256. https://orbit.dtu.dk/en/publications/finite-time-analysis-of-the-multiarmed-bandit-problem/
- [S7] Li, L.; Chu, W.; Langford, J.; Schapire, R. E. (2010). A Contextual-Bandit Approach to Personalized News Article Recommendation. WWW. https://arxiv.org/abs/1003.0146
- [S8] Sutton, R. S.; Barto, A. G. (2018). Reinforcement Learning: An Introduction, 2nd ed. MIT Press. https://mitpress.ublish.com/book/reinforcement-learning-an-introduction-2
- [S9] Watkins, C. J. C. H.; Dayan, P. (1992). Q-learning. Machine Learning, 8, 279–292. https://www.gatsby.ucl.ac.uk/~dayan/papers/wd92.html
- [S10] Butlin, P. et al. (2023). Consciousness in Artificial Intelligence: Insights from the Science of Consciousness (relatório/preprint). https://arxiv.org/abs/2308.08708
- [S11] Orkin, J. (2006). Three States and a Plan: The AI of F.E.A.R. GDC (referência profissional). https://gdcvault.com/play/1013459/Three-States-and-a-Plan
- [S12] Park, J. S. et al. (2023). Generative Agents: Interactive Simulacra of Human Behavior. https://arxiv.org/abs/2304.03442
- [S13] Amodei, D. et al. (2016). Concrete Problems in AI Safety (preprint de pesquisa). https://arxiv.org/abs/1606.06565
- [S14] Henderson, P. et al. (2018). Deep Reinforcement Learning that Matters. https://arxiv.org/abs/1709.06560
- [S15] Agarwal, R. et al. (2021). Deep Reinforcement Learning at the Edge of the Statistical Precipice. NeurIPS. https://proceedings.neurips.cc/paper/2021/hash/f514cec81cb148559cf475e7426eed5e-Abstract.html

### Documentação e precedentes (consultados em 18/12/2026)
- [T1] Screeps Scripting Basics e Game Loop: https://docs.screeps.com/scripting-basics.html ; https://docs.screeps.com/game-loop.html
- [T2] CPU limit: https://docs.screeps.com/cpu-limit.html
- [T3] Global Objects: https://docs.screeps.com/global-objects.html
- [T4] RawMemory: https://docs.screeps.com/api/#RawMemory
- [T5] Debugging: https://docs.screeps.com/debugging.html
- [T6] Authentication Tokens + rate limits: https://docs.screeps.com/auth-tokens.html
- [T7] Starter comunitário TypeScript (referência de viabilidade, não adoção integral): https://github.com/screepers/screeps-typescript-starter
- [T8] Servidor standalone: https://github.com/screeps/screeps
- [T9] Public Test Realm: https://docs.screeps.com/ptr.html
- [T10] Ferramentas de terceiros: https://docs.screeps.com/third-party.html ; https://screepspl.us/services/grafana/
- [T11] JetBrains AI Assistant, provedores próprios: https://www.jetbrains.com/help/ai-assistant/use-custom-models.html
- [T12] DeepSeek API, modelos e preços: https://api-docs.deepseek.com/quick_start/pricing/

## 10. Conclusão e status

Exequibilidade documental: favorável para núcleo inteligente em TypeScript, aprendizado incremental e telemetria local. Exequibilidade prática: não verificada. Não atribuir garantia de consciência, inteligência geral, economia de CPU ou ganho; cada capacidade será testada. Próxima etapa: aprovar o protocolo de validação e executar provas de conceito em ambiente isolado antes do Blueprint definitivo e de qualquer deploy no MMO.
