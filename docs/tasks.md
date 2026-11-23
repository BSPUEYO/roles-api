# Plano de tarefas

O trabalho foi quebrado em tarefas pequenas e verificáveis, conforme a instrução 0.3. Cada tarefa traz a regra atendida, as dependências, o critério de aceite e como conferir.

**Legenda:** ✅ concluída · 🔁 coberta por teste automatizado

```text
T00 ─► T01 ─► T02 ─► T03 ─► T04 (RN-01) ─┬─► T05 (RN-02) ─► T10 (RN-07)
                                         ├─► T06 (RN-03) ─► T11 (seed)
                                         ├─► T07 (RN-04) ─► T08 (RN-05)
                                         └─► T09 (RN-06)
T12 (testes) · T13 (análise estática/CI) · T14 (docs/entrega) — transversais
```

---

### T00 — Leitura do escopo e registro de ambiguidades ✅

- **Regra:** instruções 0.3 e 0.8.
- **Dependências:** nenhuma.
- **Aceite:** toda ambiguidade listada com a suposição adotada.
- **Conferir:** [`decisions.md`](decisions.md).

### T01 — Esqueleto do projeto ✅

- **Regra:** P0 / §4.
- **Dependências:** T00.
- **Aceite:** TypeScript strict, npm, Node 24 fixado (`.nvmrc` e `engines`), scripts `dev`, `build`, `start` e `typecheck`, `.env.example` com as variáveis da §4.2.
- **Conferir:** `npm install && npm run typecheck && npm run build`.

### T02 — Configuração e conexão com o MongoDB ✅ 🔁

- **Regra:** P0.
- **Dependências:** T01.
- **Aceite:** variáveis validadas com Zod (_fail fast_); a API conecta no `MONGODB_URI` e cria os índices; mensagem clara quando o Mongo está fora.
- **Conferir:** `npm run dev` (log `Server listening`).

### T03 — Servidor HTTP, OpenAPI e contrato de erro ✅ 🔁

- **Regra:** P0.
- **Dependências:** T02.
- **Aceite:** Swagger UI em `/docs` e spec em `/docs/json` (OpenAPI 3.1); erros no formato `{error:{code,message,details?}}`; rota inexistente retorna `404 ROUTE_NOT_FOUND`; JSON malformado retorna 400.
- **Conferir:** abrir `/docs`; `npm run openapi:export`.

### T04 — RN-01: cadastro de local ✅ 🔁

- **Regra:** RN-01 (obrigatória).
- **Dependências:** T03.
- **Aceite:**
  - `POST /places` com os campos obrigatórios (`name`, `category`, `environment`, `lat`, `lon`, `description`) retorna `201` com `id` e header `Location`;
  - ambiente incompatível com a categoria retorna `400`;
  - campo ausente ou desconhecido retorna `400`;
  - coordenada fora da faixa retorna `400`;
  - fica salvo como GeoJSON `Point [lon, lat]` e existe índice `2dsphere` em `location`.
- **Conferir:** `requests.http` passos 1 e 1b; testes `RN-01 — create`.

### T05 — RN-02: listagem e ficha ✅ 🔁

- **Regra:** RN-02.
- **Dependências:** T04.
- **Aceite:**
  - `GET /places` paginado (`page` e `limit` ≤ 100) e com filtros `category`/`environment`, em ordem determinística;
  - `GET /places/{id}` retorna 200; inexistente retorna 404; `id` inválido retorna 400;
  - sem autenticação.
- **Conferir:** `requests.http` passos 3a a 3c.

### T06 — RN-03: duplicidade ✅ 🔁

- **Regra:** RN-03.
- **Dependências:** T04.
- **Aceite:**
  - mesma categoria + nome semelhante a ≤ 100 m retorna `409 DUPLICATE_PLACE`, com a distância;
  - categoria diferente, nome diferente ou distância > 100 m é aceito;
  - critério documentado (D-03) e coberto por testes unitários.
- **Conferir:** `requests.http` passo 2; testes `RN-03` e `areNamesSimilar`.

### T07 — RN-04: edição ✅ 🔁

- **Regra:** RN-04.
- **Dependências:** T04.
- **Aceite:**
  - `PATCH /places/{id}` parcial, com o `id` imutável;
  - as validações da RN-01 valem no resultado mesclado (incluindo `lat`/`lon` parciais);
  - corpo vazio retorna 400.
- **Conferir:** `requests.http` passo 4a.

### T08 — RN-05: limite diário ✅ 🔁

- **Regra:** RN-05 (depende da RN-04).
- **Dependências:** T07.
- **Aceite:**
  - a segunda edição no mesmo dia (`America/Sao_Paulo`) retorna `409 EDIT_LIMIT_REACHED`, com `nextEditAllowedOn`;
  - no dia seguinte, a edição é permitida;
  - edição recusada não consome o limite;
  - de duas edições concorrentes, só uma passa (update atômico).
- **Conferir:** `requests.http` passo 4b; testes com relógio falso.

### T09 — RN-06: exclusão ✅ 🔁

- **Regra:** RN-06.
- **Dependências:** T04.
- **Aceite:** `DELETE` retorna `204` e remove o documento (_hard delete_); um novo `GET` ou `DELETE` retorna 404.
- **Conferir:** `requests.http` passos 6 e 6b.

### T10 — RN-07: previsão do tempo ✅ 🔁

- **Regra:** RN-07.
- **Dependências:** T05.
- **Aceite:**
  - `GET /places/{id}/weather` retorna precipitação, temperatura, nascer e pôr do sol, com `attribution` CC BY 4.0;
  - provedor `429` retorna `503` + `Retry-After`;
  - `5xx` retorna `502`; timeout retorna `504`; payload inválido retorna `502`;
  - cache opcional: TTL de 1 h por coordenada arredondada a 2 casas (índice TTL + filtro na leitura).
- **Conferir:** `requests.http` passo 5; testes `RN-07` e `OpenMeteoClient`.

### T11 — Seed de demonstração ✅

- **Dependências:** T06.
- **Aceite:** `npm run seed` insere 10 locais de categorias variadas, passando pelas mesmas validações; é idempotente (repetir não duplica); `--reset` limpa antes.

### T12 — Testes automatizados ✅

- **Dependências:** T04 a T10.
- **Aceite:** `npm test` roda os unitários (normalização, similaridade, tabela RN-01, dia civil, cache key, cliente Open-Meteo) e a integração (cenário completo com MongoDB real, relógio e fetch falsos).

### T13 — Qualidade e CI ✅

- **Dependências:** T01.
- **Aceite:** `npm run check` (typecheck, ESLint, Prettier e testes) passa; Semgrep com regras e exceções versionadas (`.semgrep/`, `.semgrepignore`), Gitleaks (`.gitleaks.toml`), OSV-Scanner e `npm audit` sem achados — localmente (`npm run sast`, `secrets`, `deps:*`) e na CI do GitHub Actions.

### T14 — Documentação e entrega ✅

- **Dependências:** todas.
- **Aceite:** README reproduzível **sem containers** (MongoDB local ou Atlas), `.env.example`, `docs/openapi.json`, decisões e tarefas; repositório privado no GitHub com os instrutores como colaboradores.

---

## Pendências e capacidades não implementadas

O escopo pede que elas sejam rastreáveis (instrução 0.6).

| Item                                                       | Situação                                                       |
| ---------------------------------------------------------- | -------------------------------------------------------------- |
| Autenticação                                               | Não implementada (opcional). Todas as rotas são públicas.      |
| Concorrência na RN-03                                      | Dois cadastros duplicados simultâneos podem passar (ver D-03). |
| Busca por proximidade, geocodificação, reviews, fotos etc. | Fora do escopo (§3.3). Não há endpoints nem stubs.             |
