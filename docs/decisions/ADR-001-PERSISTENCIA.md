# ADR-001 — Persistência relacional externa
Data: 18/12/2026 | Estado: decisão arquitetural inicial, validação prática pendente.
## Contexto
Pesquisa original recomendava SQLite pela simplicidade. Lucena dispõe de Docker e quer aprender ORM Prisma. PostgreSQL atende aprendizado relacional, retenção de telemetria, consultas analíticas e evolução de schema.
## Decisão
PostgreSQL local em contêiner Docker (Compose, volume nomeado, healthcheck, porta publicada somente em loopback se necessário), Prisma ORM no backend TypeScript (preferir 7 estável enquanto 8 em RC, fixar versões após inventário), migrations versionadas, Prisma Studio para inspeção local. Não conectar jogo/frontend ao banco. Não usar Prisma como substituto do aprendizado de SQL.
## Alternativas
SQLite: menos infraestrutura, mas não aproveita o objetivo pedagógico Docker/PostgreSQL. Acesso direto pg: flexível, porém menos direcionado ao aprendizado ORM; driver pode ser usado por Prisma conforme versão. Banco gerenciado: custo/conectividade desnecessários inicialmente.
## Consequências
Mais serviços, configuração de rede, gestão de credenciais e backup. Volume não equivale a backup. Schema conceitual antes do SQL, testes de migração e integridade, retenção de dados. Banco de testes separado. O runtime Screeps é imune a indisponibilidade do PostgreSQL externo por projeto.
## Rastreabilidade
Substitui menções a SQLite nos dois relatórios históricos de Fase 01. T08 agora verifica PostgreSQL/Prisma/dashboard e persistência no volume; T01 inclui Docker. Sem execução ou migração neste ADR.
## Fontes verificadas em 18/12/2026
https://www.prisma.io/docs/orm
https://www.prisma.io/docs/orm/release-status
https://www.prisma.io/docs/studio
