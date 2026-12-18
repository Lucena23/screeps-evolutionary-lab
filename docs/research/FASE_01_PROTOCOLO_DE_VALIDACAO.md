# SCREEPS WORLD — Fase 01: protocolo de validação e checklist

Versão 0.1.0 | 18/12/2026 | Proposta para aprovação. Não executado. Nenhuma autorização para deploy no MMO é presumida.

## 1. Fases e portões de decisão
- G1 Pesquisa documental: concluída nesta entrega; arquitetura candidata, riscos, referências.
- G2 Provas técnicas: pendentes. Validar build, runtime, memória, telemetria e isolamento.
- G3 Experimento científico piloto: pendente. Testar desenho de avaliação em ambiente local; observar variabilidade, dimensionar amostra.
- G4 Aprovação do Blueprint: pendente. Consolidar ADRs, escopo, critérios ajustados e responsabilidades. Início de implementação estável só após aprovação expressa.

Não riscar itens pendentes nem classificar como concluído com base em simulação ilustrativa. Registrar evidências de cada execução em docs/experiments/ (commit, versões, configuração, saída, conclusão e status).

## 2. Provas técnicas (PoCs pequenas, após autorização)

| ID | Teste | Critério provisório | Estado |
|---|---|---|---|
| T01 | Inventário Windows, WebStorm, Node, npm, acesso Steam/conta | registrar versões reais; determinar runtime privado e MMO; sem segredos | Pendente |
| T02 | Compilação TypeScript, bundle CommonJS ou formato aceito e types Screeps | typecheck/build sem erro; main.loop executa no laboratório; sem APIs Node indisponíveis | Pendente |
| T03 | Ciclo de tick e ações | ação proposta, código de retorno e efeito real posterior corretamente correlacionados | Pendente |
| T04 | CPU e bucket | medir custo baseline e módulos isolados; scheduler degrada serviço opcional sem interromper economia/defesa | Pendente |
| T05 | Memory/RawMemory | persistir estado e reconstruí-lo após reset de global; validar limites e latência de ativação | Pendente |
| T06 | Coletor local read-only | ler segmento de teste pelo token mínimo; deduplicar e identificar lacunas; sem POST | Pendente |
| T07 | Conectividade | interromper coletor/rede, continuar jogo, reiniciar e recuperar eventos disponíveis; verificar backoff e staleness | Pendente |
| T08 | SQLite + dashboard | inserir lote de eventos, filtrar, consultar e validar números contra fonte; reiniciar serviço | Pendente |
| T09 | Caixa de comandos (ambiente privado, autorização adicional) | rejeitar versão errada, parâmetro fora do limite, replay e comando expirado; ACK idempotente | Pendente |
| T10 | DeepSeek mock, sem chamada real | validar resposta, timeout, limite, rejeitar código/texto/instrução arbitrária; modo offline | Pendente |
| T11 | DeepSeek real, opcional | 1 chamada autorizada com teto, registrar uso e custo, desligar após teste | Pendente |
| T12 | DeepSeek no IDE, opcional | confirmar plugin real e conexão BYOK; comparar tarefa equivalente ao Copilot, sem expor chaves | Pendente |

A cada teste, registrar resultado esperado, observado e divergência. Se compatibilidade não estiver confirmada, não promover dependência. Tokens de produção nunca em screenshots, commit ou dashboard.

## 3. Experimento científico E01 — Aprender dimensionamento populacional

Hipótese: reduzir desperdício e manter reservas ao ajustar a política de harvesters de acordo com contexto, em comparação com utilidade fixa. A política adaptativa deve aprender a partir dos resultados, e não apenas responder a limiares programados.

### Variantes
- B0: alvo fixo + regras de emergência.
- B1: mesmos componentes, com Utility AI estática.
- L1: B1 + valor incremental de estratégias limitado a contexto/ações seguras.
- A1 (ablação posterior): L1 sem recuperação das experiências anteriores, caso CBR seja implementado; compara memória recuperável com agregados, mantendo restante igual.
- Não mudar corpo, pathfinding, frequência de atualização ou outros fatores entre variantes, exceto a variável testada.

### Unidade experimental e cenário
Unidade é uma execução independente com reset do mundo/estado e semente, não um tick. Parear variantes pelas mesmas condições, ordem embaralhada, versões fixas e conjuntos separados de treino e avaliação. Guardar snapshots iniciais e logs do estímulo. A possibilidade de controlar toda a aleatoriedade do motor precisa ser testada; registrar fatores não controláveis em vez de afirmar determinismo.

Cenários: economia estável; perda de trabalhador; baixa reserva; indisponibilidade temporária de fonte/acesso; mudança em custo de deslocamento; construção concorrente. Separar cenários conhecidos e inéditos; testes em ambiente privado, não em salas reais de adversários. PTR não é referência econômica fiel devido a regras diferenciadas e resets; simulação do tutorial não reproduz CPU do MMO.

### Métricas
- Primária: energia útil líquida por 100 ticks, normalizada pela oportunidade inicial. E_útil = energia entregue a estruturas de uso da colônia; subtrair custo energético de spawn e manutenção que seja observável e não contado também como entrega negativa. Definir destinos e critérios de contabilização antes de rodar. Registrar energia coletada, entregue e gastos separadamente para auditar dupla contagem.
- Sobrevivência: não perder capacidade de coleta e spawn além da janela de recuperação definida; registrar colapsos por execução.
- Tempo de recuperação após perturbação: ticks para restaurar nível planejado de população e reserva.
- Progresso: XP do controller/construções por intervalo, para detectar acumulação improdutiva.
- CPU: média, p95, p99, mínimo bucket e interrupções; medir com Game.cpu.getUsed no runtime suportado. CPU de servidor local não equivale à CPU do MMO, comparar relativo no mesmo ambiente.
- Aprendizado: n por ação/contexto, tendência de recompensa, erro entre previsto/observado, decisões exploratórias e resultados inconclusivos.
- Generalização: mesma métrica em conjunto de avaliação não utilizado para calibrar parâmetros.

### Desenho inicial
Piloto propondo 10 sementes pareadas por variante e cenário, com 2.000 ticks de observação por execução, ajustando horizonte conforme custo real, eventos de spawn e ciclo vital. O prazo pode não cobrir RCL avançado. Piloto serve para estimar dispersão e viabilidade, não comprovar superioridade. Dimensionar experimento confirmatório previamente a partir da variância e efeito mínimo; congelar parâmetros e métricas antes de rodar. Aprendizado no treino, política congelada para avaliação da generalização, e ensaio separado de adaptação online no teste.

Comparar diferença pareada entre B1 e L1, medianas/medidas robustas, intervalos de confiança por bootstrap de unidades independentes, proporções de colapso e tempo de recuperação. Não tratar milhares de ticks autocorrelacionados como milhares de réplicas. Informar resultados negativos e variabilidade. Inspirado em Henderson et al. (2018) e Agarwal et al. (2021).

### Portões de aceitação candidatos (ajustar após piloto, antes de confirmar)
- Ganho médio de pelo menos 10% na métrica primária sobre B1 e intervalo de estimativa compatível com benefício positivo no confirmatório; se B1 for zero/negativo, usar diferença absoluta previamente especificada.
- Nenhuma regressão observada crítica de sobrevivência em cenários de teste; a amostra finita não prova ausência de risco; definir margem de não inferioridade antes do confirmatório.
- Orçamento de CPU: scheduler mantém reserva mínima candidata de 30% da CPU basal no cenário estável no ambiente MMO validado; p95 de CPU total <= 70% da CPU basal inicialmente, sujeito a revisão baseada no baseline, sem depender de bucket em regime contínuo.
- Persistência: estado de aprendizado idêntico após reset controlado, salvo eventos registrados.
- Sem DeepSeek em todo teste principal.
- Rollback seguro se política piorar substancialmente, CPU degrada ou reservas entram em emergência.

Todos os números são metas iniciais de engenharia, não resultados obtidos e não valores recomendados oficialmente pelo Screeps.

## 4. Matriz de risco
| Risco | Controle |
|---|---|
| Otimização de recompensa errada | restrições duras, métricas múltiplas, auditoria, baseline |
| Atribuição causal equivocada por ações simultâneas | horizonte, decisionId, intervenções isoladas, casos inconclusivos |
| Excesso de exploração | ações autorizadas, orçamento, fallback; suspender aprendizado em emergência |
| Mudança de ambiente | validade contextual, decaimento, teste fora de amostra |
| Oscilação de políticas | cooldown, histerese, limite de mudança, versão e rollback |
| CPU/memória | compactação, scheduler, limite de fila, medir no ambiente alvo |
| API instável / token comprometido | adaptador, scopes mínimos, backoff, secrets fora do Git |
| Falta de internet ou PC desligado | execução autônoma in-game, buffer finito e marcador de lacunas |
| Dependência de LLM | default desligado, teste sem LLM, limite de gasto, saída validada |
| Prematura complexidade arquitetural | monólito modular local, responsabilidades lógicas, ADR para nova tecnologia |

## 5. Checklist de autorização
- [x] Definir escopo científico e distinguir adaptação de consciência.
- [x] Levantar referências fundadoras e técnicas de avaliação.
- [x] Verificar documentalmente limitações do ambiente, precedentes TypeScript, telemetria e opções de laboratório.
- [x] Propor mecanismos MVP, métricas, testes, arquitetura candidata e limites.
- [ ] Usuário revisar a pesquisa e autorizar G2 (provas locais, inicialmente somente leitura).
- [ ] Confirmar se ambiente-alvo inicial será servidor privado local Steam/npm e se o usuário aceita sua instalação.
- [ ] Validar versões, ambientes e testes T01–T08.
- [ ] Autorizar separadamente escrita no laboratório, DeepSeek real e acesso a ambiente online, quando necessários.
- [ ] Executar piloto E01, revisar desenho e aprovar critérios confirmatórios.
- [ ] Consolidar BLUEPRINT, ADRs, CHECKLIST, regras, README, changelog e backlog em repositório real.
- [ ] Autorizar implementação da fase seguinte.

## 6. Instrução curta de abertura para o agente IDE (após aprovação G2)

Leia integralmente os dois documentos de Fase 01. Trabalhe em PT-BR, sem acessar produção ou fazer deploy e sem usar segredos de usuário. Comece pelo inventário real de ambiente, sem instalar automaticamente dependências. Apresente versões exatas e opções de servidor privado, plano T01–T08, riscos e pontos de incompatibilidade. Não implemente motores complexos nem faça POST, nem consulte DeepSeek sem nova autorização. Identifique explicitamente toda suposição. Não declare testes aprovados sem executar e anexar evidências. Documente mudanças com rastreabilidade.

## 7. Encerramento da etapa documental
Nenhum arquivo de código foi gerado nem alterado no computador do usuário. A pesquisa científica e tecnológica é favorável à hipótese de viabilidade, porém não demonstra que a estratégia evolutiva é superior, nem que a conexão funciona no ambiente específico. A execução prática é o próximo portão, não uma etapa já concluída.
