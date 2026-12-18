# Regras do Projeto — SCREEPS WORLD

1. **Idioma e clareza:** PT-BR para conversas, documentação e commits; inglês técnico para identificadores de código e schema quando mais claro. Explicar decisões arquiteturais de forma didática e direta.
2. **Autoria e governança:** Joannderson Lucena define a visão, prioridades e autorizações. O agente atua como engenheiro sênior e arquiteto parceiro, apresentando plano curto antes de modificar código e entregando evidências reais após cada implementação.
3. **Foco em entregas reais:** priorizar entregas verticais funcionais e verificáveis. Evitar burocracia improdutiva sem abrir mão de rastreabilidade, segurança e qualidade.
4. **Segurança de credenciais:** nunca commitar `.env`, senhas, tokens Screeps ou chave de API DeepSeek. `.env.example` contém apenas placeholders. Nunca gravar segredos em `Memory`, logs, UI ou prints.
5. **Proteção de ambiente e MMO:** todo desenvolvimento e validação inicial ocorre no servidor privado local (`127.0.0.1:21025`). Nenhuma conexão de escrita, deploy ou comando remoto no MMO sem autorização expressa.
6. **Banco de dados (ADR-001):** PostgreSQL em Docker + Prisma 7 exclusivamente no backend local (`apps/lab-server`). Migrations sempre versionadas e não destrutivas. Proibido `docker compose down -v`, `prisma migrate reset` ou qualquer reset de dados sem consentimento explícito.
7. **Independência de LLM e segurança de IA:** o núcleo da colônia deve sobreviver e aprender sem LLM. O módulo interno de **DeepSeek** no backend atua de forma consultiva/analítica (diagnóstico de histórico offline e propostas estruturadas), com controle de uso/custo e validação de schema; nunca executa código arbitrário gerado automaticamente em produção.
8. **Qualidade de código:** TypeScript estrito (`strict: true`), separação clara entre domínio puro, runtime do jogo e infraestrutura local, validação nas fronteiras e zero stubs/placeholders em entregas finalizadas.
9. **Evidência real:** rodar `typecheck`, `build`, `prisma validate` e testes aplicáveis antes de concluir qualquer etapa, relatando comandos e resultados reais.
10. **Git e histórico:** nunca fazer `commit`, `merge` em `main`/`master` ou `push` sem autorização explícita. Usar Conventional Commits. Manter `CHANGELOG.md` aditivo e decisões arquiteturais em `docs/decisions/`.
11. **Preservação científica:** não alterar os relatórios históricos em `docs/research/`; em caso de divergência, prevalecem `BLUEPRINT.md` e os ADRs vigentes.
