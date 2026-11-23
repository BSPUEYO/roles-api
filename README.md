# Rolês API 🌿📍

API REST de **catálogo de locais com pegada de natureza** (trilhas, cachoeiras, parques, jardins botânicos…) — Fase 1 do desafio Rolês.

O cliente da API **cadastra, consulta, edita e exclui locais** e **consulta a previsão do tempo** antes de sair.

| Regra | Descrição                                                           | Status | Endpoint                          |
| ----- | ------------------------------------------------------------------- | ------ | --------------------------------- |
| RN-01 | Cadastro (categoria × ambiente, GeoJSON `Point` + `2dsphere`)       | ✅     | `POST /places`                    |
| RN-02 | Leitura pública (lista paginada com filtros + ficha)                | ✅     | `GET /places`, `GET /places/{id}` |
| RN-03 | Duplicidade no cadastro (mesma categoria, ≤ 100 m, nome semelhante) | ✅     | `POST /places`                    |
| RN-04 | Edição (id imutável, validações da RN-01)                           | ✅     | `PATCH /places/{id}`              |
| RN-05 | Limite de 1 edição por dia (`America/Sao_Paulo`)                    | ✅     | `PATCH /places/{id}`              |
| RN-06 | Exclusão física (_hard delete_)                                     | ✅     | `DELETE /places/{id}`             |
| RN-07 | Previsão Open-Meteo + atribuição + 429/5xx + cache TTL 1 h          | ✅     | `GET /places/{id}/weather`        |

Itens complementares sugeridos (§3.2) entregues: **seed de dados**, **testes automatizados** (unitários + integração com MongoDB real), **containers** (Docker Compose, opcional) e **análise estática** (§4.1: ESLint + Prettier com typecheck separado, Semgrep, Gitleaks, OSV-Scanner + `npm audit`, localmente e no GitHub Actions). **Autenticação não foi implementada** (opcional; tudo é público nesta versão — §1.4).

- 📄 Documentação OpenAPI: `http://localhost:3000/docs` (Swagger UI) · `http://localhost:3000/docs/json` · [`docs/openapi.json`](docs/openapi.json)
- 🧭 Decisões e suposições: [`docs/decisions.md`](docs/decisions.md)
- ✅ Tarefas, critérios de aceite e dependências: [`docs/tasks.md`](docs/tasks.md)
- 🧪 Roteiro de requisições do cenário narrativo: [`requests.http`](requests.http)

---

## Stack

| Camada       | Escolha                                                               |
| ------------ | --------------------------------------------------------------------- |
| Linguagem    | TypeScript 6 (strict)                                                 |
| Runtime      | Node.js **24 LTS** (fixado em `.nvmrc` e `engines`)                   |
| Pacotes      | npm (projeto único)                                                   |
| HTTP         | Fastify 5 + `fastify-type-provider-zod`                               |
| Validação    | Zod 4 (mesmos schemas validam a entrada e geram o OpenAPI)            |
| Documentação | `@fastify/swagger` + `@fastify/swagger-ui` (OpenAPI 3.1)              |
| Banco        | MongoDB 7+ com **driver oficial** (sem ODM)                           |
| Clima        | [Open-Meteo Forecast](https://open-meteo.com/) — sem chave, CC BY 4.0 |
| Testes       | `node:test` nativo + `tsx`                                            |

---

## Como executar

### Pré-requisitos

- **Node.js 24 LTS** e npm (`node -v` → `v24.x`). Com nvm: `nvm use`.
- **MongoDB 7 ou superior** — escolha **uma** das opções abaixo (A, B ou C).

### 1. Instalar dependências

```bash
npm install
```

### 2. Subir o MongoDB

#### Opção A — MongoDB instalado na máquina (sem containers)

1. Baixe o **MongoDB Community Server**: <https://www.mongodb.com/try/download/community>
   - **Windows:** instale o `.msi` marcando _"Install MongoDB as a Service"_. O serviço `MongoDB` sobe sozinho na porta `27017`.
   - **macOS (Homebrew):**
     ```bash
     brew tap mongodb/brew
     brew install mongodb-community@8.0
     brew services start mongodb-community@8.0
     ```
   - **Ubuntu/Debian:** siga o guia oficial <https://www.mongodb.com/docs/manual/administration/install-on-linux/> e depois `sudo systemctl start mongod`.
2. Confira se está no ar (opcional, com o [mongosh](https://www.mongodb.com/try/download/shell)):
   ```bash
   mongosh --eval "db.adminCommand({ ping: 1 })"
   ```
3. Use `MONGODB_URI=mongodb://localhost:27017` (já é o padrão do `.env.example`).

#### Opção B — MongoDB Atlas (serviço gerenciado, sem instalar nada)

1. Crie um cluster gratuito (M0) em <https://www.mongodb.com/cloud/atlas>.
2. Em **Database Access**, crie um usuário; em **Network Access**, libere o seu IP.
3. Em **Connect → Drivers**, copie a connection string e coloque no `.env`:
   ```dotenv
   MONGODB_URI=mongodb+srv://<usuario>:<senha>@<cluster>.mongodb.net/?retryWrites=true&w=majority
   ```

#### Opção C — Docker (opcional)

```bash
npm run db:up        # = docker compose up -d mongo
```

### 3. Configurar variáveis de ambiente

```bash
cp .env.example .env      # Windows (PowerShell): Copy-Item .env.example .env
```

As variáveis são exatamente as esperadas pelo escopo (§4.2):

| Variável                    | Padrão                          | Descrição                                                  |
| --------------------------- | ------------------------------- | ---------------------------------------------------------- |
| `MONGODB_URI`               | `mongodb://localhost:27017`     | Conexão com o MongoDB                                      |
| `MONGODB_DB`                | `roles`                         | Nome do banco                                              |
| `OPEN_METEO_BASE_URL`       | `https://api.open-meteo.com/v1` | Base da API Open-Meteo                                     |
| `WEATHER_CACHE_TTL_SECONDS` | `3600`                          | TTL do cache da previsão (RN-07; o cache foi implementado) |
| `DUPLICATE_RADIUS_METERS`   | `100`                           | Raio da regra de duplicidade (RN-03)                       |

Opcionais do servidor HTTP: `PORT` (padrão `3000`) e `HOST` (padrão `127.0.0.1`; use `0.0.0.0` em container).

A configuração é validada com Zod na inicialização: valores inválidos derrubam a API com uma mensagem clara. O `.env` é lido automaticamente se existir; variáveis já definidas no ambiente têm precedência.

### 4. Executar a API

```bash
npm run dev          # desenvolvimento (recarrega ao salvar)
# ou
npm run build && npm start   # produção (JavaScript compilado em dist/)
```

A API sobe em `http://localhost:3000` e cria os índices necessários (`2dsphere` e TTL) automaticamente.

- Swagger UI: <http://localhost:3000/docs>
- Especificação OpenAPI (JSON): <http://localhost:3000/docs/json>

### 5. (Opcional) Dados de demonstração

```bash
npm run seed            # insere 10 locais de exemplo (idempotente)
npm run seed -- --reset # apaga todos os locais antes
```

### Tudo em containers (opcional)

```bash
docker compose --profile api up --build   # MongoDB + API em http://localhost:3000
```

---

## Uso rápido

```bash
# RN-01 — cadastrar
curl -X POST http://localhost:3000/places \
  -H "Content-Type: application/json" \
  -d '{"name":"Parque da Aclimacao","category":"park","environment":"urban","lat":-23.5735,"lon":-46.6309,"description":"Parque urbano com lago e pista de caminhada."}'

# RN-02 — listar / consultar
curl "http://localhost:3000/places?category=park&page=1&limit=20"
curl http://localhost:3000/places/<id>

# RN-04 — editar (1x por dia — RN-05)
curl -X PATCH http://localhost:3000/places/<id> -H "Content-Type: application/json" \
  -d '{"description":"Parque com lago, pedalinho e pista de caminhada."}'

# RN-07 — previsão do tempo
curl http://localhost:3000/places/<id>/weather

# RN-06 — excluir
curl -X DELETE http://localhost:3000/places/<id>
```

> 💡 No **Windows**, o `curl` do Git Bash/cmd pode enviar acentos com a codificação errada. Para textos acentuados prefira o Swagger UI (`/docs`), o arquivo [`requests.http`](requests.http) (extensão REST Client do VS Code) ou o PowerShell com `Invoke-RestMethod`.

O cenário narrativo completo do escopo (Ana, Bruno e Carla) está pronto para execução em [`requests.http`](requests.http).

### Categorias e ambientes (RN-01)

| Categoria                     | Código             | Ambiente(s) aceitos |
| ----------------------------- | ------------------ | ------------------- |
| 🥾 Trilha                     | `trail`            | `nature`            |
| 💧 Cachoeira                  | `waterfall`        | `nature`            |
| ⛰️ Pico                       | `peak`             | `nature`            |
| 🏕️ Camping                    | `camp_site`        | `nature`            |
| 👀 Mirante                    | `viewpoint`        | `nature`, `urban`   |
| 🏖️ Praia                      | `beach`            | `nature`, `urban`   |
| 🦜 Reserva / área de proteção | `nature_reserve`   | `nature`, `urban`   |
| 🛶 Lago / lagoa               | `lake`             | `nature`, `urban`   |
| 🌳 Parque                     | `park`             | `urban`             |
| 🌺 Jardim botânico            | `botanical_garden` | `urban`             |

### Formato de erro

Todos os erros seguem o mesmo contrato, com um `code` estável:

```json
{
  "error": {
    "code": "DUPLICATE_PLACE",
    "message": "a similar place of the same category already exists within 100 m",
    "details": {
      "conflictingPlace": { "id": "…", "name": "Parque da Aclimação", "category": "park" },
      "distanceMeters": 39.1,
      "radiusMeters": 100
    }
  }
}
```

| HTTP | `code`                                | Quando                                                               |
| ---- | ------------------------------------- | -------------------------------------------------------------------- |
| 400  | `VALIDATION_ERROR`                    | Payload/query inválidos, campos desconhecidos, ambiente incompatível |
| 400  | `INVALID_ID`                          | `id` que não é um ObjectId (24 hex)                                  |
| 404  | `PLACE_NOT_FOUND` / `ROUTE_NOT_FOUND` | Local ou rota inexistente                                            |
| 409  | `DUPLICATE_PLACE`                     | RN-03                                                                |
| 409  | `EDIT_LIMIT_REACHED`                  | RN-05 (inclui `nextEditAllowedOn`)                                   |
| 502  | `WEATHER_PROVIDER_UNAVAILABLE`        | Open-Meteo respondeu 5xx ou está inacessível                         |
| 502  | `WEATHER_PROVIDER_BAD_RESPONSE`       | Open-Meteo respondeu 4xx ou payload inesperado                       |
| 503  | `WEATHER_PROVIDER_RATE_LIMITED`       | Open-Meteo respondeu 429 (com `Retry-After`)                         |
| 504  | `WEATHER_PROVIDER_TIMEOUT`            | Open-Meteo não respondeu a tempo                                     |

### Atribuição

Os dados de previsão do tempo são fornecidos por **[Open-Meteo.com](https://open-meteo.com/)**, sob licença **[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)**. Toda resposta de `GET /places/{id}/weather` inclui o objeto `attribution`. Uso não comercial, conforme os [termos](https://open-meteo.com/en/terms).

---

## Qualidade

```bash
npm run typecheck     # tsc --noEmit
npm run lint          # ESLint (typescript-eslint)
npm run format:check  # Prettier
npm test              # unitários + integração (precisa de MongoDB em MONGODB_URI)
npm run test:unit     # só unitários (sem banco)
npm run check         # tudo acima
npm run openapi:export  # regenera docs/openapi.json

# Análise estática de segurança (§4.1) — usam Docker
npm run sast          # Semgrep (regras em .semgrep/, exceções em .semgrepignore)
npm run secrets       # Gitleaks (config em .gitleaks.toml)
npm run deps:audit    # npm audit
npm run deps:osv      # OSV-Scanner
```

Os testes de integração usam um banco descartável (`roles_test_<aleatório>`), apagado ao final, e um **relógio** e um **fetch do Open-Meteo falsos** — assim RN-05 (virada do dia) e RN-07 (TTL, 429, 5xx) são testados de forma determinística, sem rede.

A CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) roda typecheck, lint, formatação, testes com MongoDB, `npm audit`, **Gitleaks** (segredos), **Semgrep** (SAST) e **OSV-Scanner** (dependências).

## Estrutura

```text
src/
  app.ts                  # monta o Fastify: Swagger, error handler, rotas, injeção de dependências
  server.ts               # entrypoint: conecta no MongoDB, cria índices, sobe o HTTP
  config.ts               # variáveis de ambiente validadas com Zod
  places/
    categories.ts         # tabela normativa categoria × ambiente (RN-01)
    schemas.ts            # schemas Zod de entrada/saída (validação + OpenAPI)
    similarity.ts         # critério de "nome semelhante" (RN-03)
    repository.ts         # acesso ao MongoDB (2dsphere, $geoNear, update atômico RN-05)
    service.ts            # regras de negócio RN-01..RN-06
    routes.ts             # rotas HTTP (inclui /places/{id}/weather)
  weather/
    open-meteo-client.ts  # cliente Open-Meteo, timeout e mapeamento de 429/5xx
    cache.ts              # cache MongoDB com índice TTL de 1 h (otimização opcional)
    service.ts            # orquestra cache + provedor (RN-07)
  shared/                 # erros de domínio e relógio injetável
scripts/                  # seed e exportação do OpenAPI
test/                     # unit/ e integration/
docs/                     # decisões, tarefas e openapi.json
```
