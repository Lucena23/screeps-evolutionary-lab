# SCREEPS WORLD

Projeto de engenharia e pesquisa em **Inteligência Artificial Adaptativa e Evolutiva** em TypeScript, usando **Screeps: World** como laboratório real e persistente.

O objetivo é construir um sistema completo e desacoplado:
1. **Núcleo autônomo no jogo (`src/`):** roda de forma independente no Screeps (mesmo com o PC desligado), executa condutas da colônia, registra decisões, resultados e telemetria compacta em `Memory`/`RawMemory`.
2. **Aplicativo local (`apps/lab-server` + futuro painel/executável standalone):** roda fora da IDE, conecta à conta Screeps (servidor privado inicialmente; MMO apenas mediante autorização), lê o histórico do período offline, persiste no **PostgreSQL** via **Prisma ORM**, analisa padrões/erros/acertos e evolui estratégias.
3. **Camada analítica/generativa interna (opcional):** integração controlada com **DeepSeek API** dentro do backend local para diagnosticar períodos offline e propor hipóteses de melhoria validadas antes de qualquer aplicação.

**Versão documental:** 0.2.0 · **Data:** 18/12/2026 · **Fase atual:** Fundação técnica (PostgreSQL + Prisma 7 e Vertical Slice).

---

## Estado real do ambiente
- **Runtime TypeScript (jogo):** compilação validada (`src/main.ts` -> `dist/main.js`, `typescript@6.0.3`, `@types/screeps@3.4.0`).
- **Laboratório privado Screeps:** configurado e isolado em `127.0.0.1:21025` (Steam Private Server `40.8.1`), colônia experimental `AksurimLab` (`W5N8`).
- **Banco de dados:** PostgreSQL `18.7-trixie` em Docker (`infra/compose.yaml`, loopback `127.0.0.1:15432`, volume persistente `screeps-world_postgres_data`).
- **Backend local:** `apps/lab-server` com Prisma `7.10.1` + `@prisma/adapter-pg` + `pg`.

---

## Como abrir fora da IDE (Standalone)
Dê um **duplo clique** em `SCREEPS_WORLD_CommandCenter.bat` na raiz do projeto (ou crie um atalho dele na sua Área de Trabalho). Ele verifica o PostgreSQL Docker, inicia o servidor local e abre automaticamente o Centro de Comando em `http://127.0.0.1:4310`.

---

## Documentos normativos
- `BLUEPRINT.md` — visão de produto, arquitetura, modelo cognitivo/evolutivo e empacotamento standalone.
- `REGRAS_DO_PROJETO.md` — regras de segurança, banco de dados, qualidade e governança.
- `AGENTS.md` — contrato operacional direto entre Joannderson Lucena e o agente de engenharia.
- `CHECKLIST.md` — entregas verticais e estado real do projeto.
- `BACKLOG.md` — trilhas de evolução e pesquisa futura.
- `CHANGELOG.md` — histórico cronológico aditivo.
- `docs/decisions/ADR-001-PERSISTENCIA.md` — decisão PostgreSQL + Docker + Prisma ORM.
- `docs/architecture/MODELO_DE_DADOS.md` — modelagem relacional sincronizada com `apps/lab-server/prisma/schema.prisma`.
- `docs/integrations/PLANO_DE_CONEXOES.md` — mapa de integrações do sistema (Screeps Privado/MMO, PostgreSQL/Prisma e DeepSeek backend).
- `docs/research/` — fundamentação científica e protocolo experimental originais (referência teórica; menções a SQLite foram superadas pelo ADR-001).
