# Matriz de conformidade com o escopo

Cada item do documento de escopo (`desafio-roles-fase-1.md`, v2.1) aparece abaixo junto com o lugar onde é atendido e a forma de verificar.

## 0. Instruções obrigatórias

| #   | Exigência                                                                                               | Atendimento                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 0.1 | Repositório privado no GitHub, com os instrutores como colaboradores                                    | Repositório privado `roles-api`, com os 6 instrutores convidados                                             |
| 0.2 | Regras normativas inalteradas; RN-01 obrigatória; opcionais na ordem RN-02 a RN-07                      | Todas implementadas, na ordem. Nenhum campo, limite ou validação foi alterado ([decisions.md](decisions.md)) |
| 0.3 | Tarefas pequenas e verificáveis, com critério de aceite e dependências                                  | [tasks.md](tasks.md)                                                                                         |
| 0.4 | MVP executável. Sem microsserviços, Kubernetes, Kafka, Redis, GraphQL ou frontend. Containers opcionais | Monólito Fastify + MongoDB. Docker Compose é opcional; o README ensina a rodar sem containers                |
| 0.5 | Identificadores, caminhos, contratos, variáveis, código e testes em inglês                              | ✅ Só a documentação funcional está em português                                                             |
| 0.6 | Nada de código fictício; capacidade não pronta retorna erro explícito                                   | Não há stubs. As falhas do provedor de clima retornam erros explícitos (`502`/`503`/`504`)                   |
| 0.7 | Testes e análise estática opcionais                                                                     | Ambos entregues: `npm test` e `npm run sast`/`secrets`/`deps:*`                                              |
| 0.8 | Ambiguidades documentadas                                                                               | [decisions.md](decisions.md)                                                                                 |

## 2. Regras de negócio

| Regra | Exigência                                                                                                                                                   | Implementação                                                              | Teste                                                              |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| RN-01 | nome, categoria, ambiente, `lat`, `lon`, descrição curta; ambiente compatível com a categoria; GeoJSON `Point` + `2dsphere`; id interno; disponível na hora | `POST /places` · `src/places/schemas.ts`, `categories.ts`, `repository.ts` | `RN-01 — create`, `RN-01 category × environment table`             |
| RN-02 | Listar e consultar sem autenticação                                                                                                                         | `GET /places`, `GET /places/{id}`                                          | `RN-02 — public read`                                              |
| RN-03 | Cadastro recusado se houver local da mesma categoria a ≤ 100 m com nome semelhante; critério documentado                                                    | `$geoNear` + `src/places/similarity.ts` · critério em D-03                 | `RN-03 — duplicates`, `areNamesSimilar`                            |
| RN-04 | Edição com as validações da RN-01; id imutável                                                                                                              | `PATCH /places/{id}`                                                       | `RN-04 / RN-05`                                                    |
| RN-05 | No máximo 1 edição por dia; fuso documentado                                                                                                                | `America/Sao_Paulo` (D-05), update atômico                                 | `edits once per day…`, `only one of two concurrent edits succeeds` |
| RN-06 | Exclusão (_hard delete_ recomendado)                                                                                                                        | `DELETE /places/{id}` (hard delete)                                        | `RN-06 — delete`                                                   |
| RN-07 | Open-Meteo Forecast sob demanda: precipitação, temperatura, nascer e pôr do sol; cache opcional com TTL de 1 h por coordenada com 2 casas                   | `GET /places/{id}/weather` · `src/weather/*`                               | `RN-07 — weather`, `OpenMeteoClient`                               |

O cenário narrativo da §2.5 pode ser executado passo a passo em [`requests.http`](../requests.http).

## 3. Limites do MVP

| Item                                                                                                                         | Atendimento                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| P0: API REST em Node.js, documentada em OpenAPI, sem frontend                                                                | Swagger UI em `/docs`, spec em `/docs/json` e [`openapi.json`](openapi.json)             |
| P0: RN-01                                                                                                                    | ✅                                                                                       |
| P0: repositório privado com os instrutores                                                                                   | ✅                                                                                       |
| P0: README reproduzível sem containers (pré-requisitos, instalação do MongoDB local ou gerenciado, `.env.example`, comandos) | [README](../README.md), opções A (local), B (Atlas) e C (Docker, opcional)               |
| P1: RN-02 a RN-07 na ordem; atribuição CC BY 4.0; tratamento de `429`/`5xx`                                                  | ✅                                                                                       |
| Complementares: seed, testes, containers, análise estática                                                                   | ✅ `npm run seed`, `npm test`, `docker-compose.yml`, §4.1                                |
| Complementar: autenticação                                                                                                   | Não implementada (opcional)                                                              |
| §3.3 fora do escopo                                                                                                          | Nada foi implementado (nem busca por proximidade, geocodificação, frontend, deploy etc.) |

## 4. Stack e decisões obrigatórias

| Camada          | Exigido                                                                                                            | Entregue                                                                       |
| --------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| Linguagem       | TypeScript                                                                                                         | TypeScript (strict)                                                            |
| Runtime         | Node.js 22 LTS ou a LTS suportada; versão fixada                                                                   | Node.js 24 LTS (`.nvmrc`, `engines`)                                           |
| Pacotes         | npm, sem workspaces                                                                                                | npm, projeto único                                                             |
| Backend         | Framework à escolha; REST; validação de payload; OpenAPI/Swagger                                                   | Fastify + Zod + `@fastify/swagger`                                             |
| Banco           | MongoDB; `2dsphere`; cache opcional; local ou gerenciado                                                           | MongoDB; índices `2dsphere` e TTL                                              |
| Acesso ao banco | Driver oficial; validação por Zod; ODM opcional                                                                    | Driver `mongodb` oficial, sem ODM                                              |
| Clima           | Open-Meteo, sem chave, uso não comercial, CC BY 4.0                                                                | ✅ `attribution` em toda resposta                                              |
| §4.1            | ESLint + Prettier (typecheck separado), Semgrep (regras e exceções versionadas), Gitleaks, OSV-Scanner + auditoria | ✅ Ver D-09                                                                    |
| §4.2            | Variáveis de ambiente esperadas                                                                                    | `.env.example` idêntico ao bloco da §4.2 (`PORT`/`HOST` opcionais, comentados) |
