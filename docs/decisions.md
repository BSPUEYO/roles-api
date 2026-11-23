# Decisões, suposições e ambiguidades

Pela instrução 0.8 do escopo, as ambiguidades devem ser conferidas antes do design; quando não bloqueiam a entrega, a suposição é **documentada** e segue-se com a opção mais simples. Este arquivo registra cada uma delas.

**Princípio adotado:** seguir o escopo à risca. Nenhuma regra normativa da seção 2 (campos, limites, validações) foi alterada ou estendida. Quando o escopo deixa algo "a critério do estudante", a escolha está aqui.

---

## D-01 — Cadastro (RN-01)

**Campos obrigatórios** (§2.3): nome, categoria, ambiente, coordenada (`lat`, `lon`) e descrição curta. O corpo usa exatamente esses campos, com `lat` e `lon` no nível raiz, como o material do desafio pede ("O desafio pede `lat` e `lon` na entrada"):

```json
{
  "name": "Parque da Aclimação",
  "category": "park",
  "environment": "urban",
  "lat": -23.5735,
  "lon": -46.6309,
  "description": "Parque urbano com lago, pista de caminhada e muitas árvores."
}
```

**Validações:**

- `category` aceita só os 10 códigos da tabela.
- `environment` aceita `nature` ou `urban` e precisa ser **compatível com a categoria** conforme a tabela. Caso contrário, retorna `400`.
- `lat` ∈ [-90, 90] e `lon` ∈ [-180, 180], em graus decimais (WGS84) e como números.

**Armazenamento:** a coordenada vira **GeoJSON `Point`** `{ type: "Point", coordinates: [lon, lat] }`, na ordem que o GeoJSON exige, com índice **`2dsphere`** em `location`. A resposta devolve `lat` e `lon`, no mesmo formato da entrada.

**Identificador interno:** `ObjectId` do MongoDB, exposto como `id` (24 caracteres hexadecimais). O local fica disponível **imediatamente** (`201`, sem moderação).

**Textos (suposição).** O escopo não define tamanhos, mas exige que "todo texto é validado, limitado e tratado como dado" (§1.4). Para atender sem criar regras novas:

- `name` e `description` são obrigatórios. Passam por `trim` e não podem ficar vazios.
- **Limites máximos:** 100 caracteres para o nome e 280 para a descrição ("descrição curta").
- Caracteres de controle são recusados. A descrição aceita quebra de linha.

**Dado não confiável (§1.4):**

- Campos não previstos no escopo são recusados (`400`), o que impede, por exemplo, enviar `id`.
- O corpo da requisição é limitado a 16 KB.

## D-02 — Leitura pública (RN-02)

Paginação e filtros ficam a critério do estudante (§2.3).

- `GET /places?page=1&limit=20&category=&environment=`. O `limit` vai de 1 a 100.
- A ordem é `createdAt` decrescente, com desempate por `_id`. É uma ordem determinística (§1.4).
- A resposta tem o formato `{ data, page, limit, total, totalPages }`.
- `GET /places/{id}` retorna a ficha do local.
- `id` malformado retorna `400 INVALID_ID`. `id` inexistente retorna `404 PLACE_NOT_FOUND`.
- Nada exige autenticação.

## D-03 — Critério de "nome semelhante" (RN-03)

A regra: o **cadastro** é recusado (`409 DUPLICATE_PLACE`) se existir local da **mesma categoria** a até **100 m** (`DUPLICATE_RADIUS_METERS`) com nome semelhante.

**Distância:** `$geoNear` sobre o índice `2dsphere` (esférico, em metros), filtrando a mesma categoria. A resposta de erro informa o local conflitante e a distância.

**Nome semelhante** (critério escolhido pelo estudante). Dois nomes são semelhantes quando, **após a normalização**, vale uma destas condições:

1. são **iguais**; ou
2. todas as palavras de um aparecem no outro. Exemplo: `"Ibirapuera"` × `"Parque Ibirapuera"`; ou
3. a **similaridade de Levenshtein** é ≥ **0,8**, isto é, `1 − distância / tamanho_do_maior`. Exemplo: `"Ibirapuera"` × `"Ibirapeura"`.

**Normalização:**

1. Unicode NFD e remoção de acentos.
2. Minúsculas.
3. Caracteres não alfanuméricos viram espaço.
4. Remoção das _stop words_ `a o as os e de da do das dos em na no nas nos the of and`.
5. Colapso dos espaços.

Exemplo: `"Parque da Aclimação!!"` vira `"parque aclimacao"`. O nome normalizado fica salvo em `nameNormalized`, para auditoria.

**Por que esse critério:** é simples, explicável e **determinístico** (§1.4), pois a mesma entrada sempre gera o mesmo resultado. Ele cobre o cenário do escopo: Bruno cadastra "Parque Aclimacao" a 40 m de "Parque da Aclimação" e é recusado.

**Escopo da regra:** a RN-03 fala só do **cadastro**, então a verificação roda apenas no `POST /places`. A edição (RN-04) não verifica duplicidade.

**Limitação conhecida:** dois cadastros duplicados **exatamente simultâneos** podem passar juntos, porque o MongoDB não tem restrição de unicidade para "proximidade + semelhança". Isso é aceitável para o MVP.

## D-04 — Edição (RN-04)

Os campos editáveis ficam a critério do estudante, desde que respeitem as validações da RN-01.

- `PATCH /places/{id}`, uma atualização parcial.
- **Editáveis:** `name`, `category`, `environment`, `lat`, `lon` e `description`.
- É preciso enviar ao menos um campo.
- **Identificador imutável:** enviar `id`, ou qualquer campo não previsto, retorna `400`.
- **Validações da RN-01 sobre o resultado final:**
  - Se o cliente envia só `environment`, ele é validado contra a categoria atual, e vice-versa.
  - Se envia só `lat`, o `lon` atual é mantido, e vice-versa.
- Os campos `updatedAt` e `lastEditedAt` são atualizados.

## D-05 — Limite de 1 edição por dia (RN-05)

**Fuso horário que define o "dia":** `America/Sao_Paulo` (horário de Brasília), o do público da API. Fica fixo na constante `EDIT_LIMIT_TIME_ZONE` em `src/config.ts`. Exemplo: 23h59 de São Paulo (02h59 UTC do dia seguinte) ainda é o mesmo dia.

**Funcionamento:**

- O documento guarda `lastEditDay` (`YYYY-MM-DD` nesse fuso) e `lastEditedAt`.
- Uma edição adicional no mesmo dia é recusada com `409 EDIT_LIMIT_REACHED`. Os detalhes informam `day`, `timeZone` e `nextEditAllowedOn`.
- O status é `409 Conflict` porque é uma regra de negócio sobre o estado do recurso, não um limite de taxa.
- A gravação é atômica: `findOneAndUpdate` condicional em `lastEditDay ≠ hoje`. Assim, duas edições simultâneas não passam juntas.

**Suposições:**

- O **cadastro não conta como edição**, porque a RN-05 limita _edições_.
- Uma edição **recusada** por validação não conta.

## D-06 — Exclusão (RN-06)

**Exclusão física** (_hard delete_), como o escopo recomenda.

- `DELETE /places/{id}` retorna `204`, e o local passa a retornar `404`.
- O cache de previsão não é apagado: ele é indexado por coordenada, não por local, e expira pelo TTL.

## D-07 — Previsão do tempo (RN-07)

**Endpoint:** `GET /places/{id}/weather`, a previsão da ficha do local. É consultado **sob demanda** no **Open-Meteo Forecast**, pela coordenada do local.

**Dados entregues** (exatamente os do escopo):

| Pedido no escopo | Variável do Open-Meteo                                   | Campo na resposta                                       |
| ---------------- | -------------------------------------------------------- | ------------------------------------------------------- |
| Precipitação     | `current.precipitation`, `daily.precipitation_sum`       | `current.precipitationMm`, `daily[].precipitationSumMm` |
| Temperatura      | `current.temperature_2m`, `daily.temperature_2m_max/min` | `current.temperatureC`, `daily[].temperatureMaxC/MinC`  |
| Nascer do sol    | `daily.sunrise`                                          | `daily[].sunrise`                                       |
| Pôr do sol       | `daily.sunset`                                           | `daily[].sunset`                                        |

- O período é de 7 dias (padrão do Open-Meteo).
- Usamos `timezone=auto`: nascer e pôr do sol vêm no horário **local do lugar**, e a resposta informa o `timezone`.

**Atribuição (CC BY 4.0):**

- Toda resposta inclui `attribution`: "Weather data by Open-Meteo.com", com link e licença.
- O OpenAPI e o README também trazem a atribuição.
- O uso é não comercial, conforme os termos do Open-Meteo.

**Falhas do provedor:** sempre um erro explícito, sem dado inventado (instrução 0.6).

| Open-Meteo                         | Resposta da API                                   | `code`                          |
| ---------------------------------- | ------------------------------------------------- | ------------------------------- |
| `429`                              | `503` + header `Retry-After` (repassado, ou 60 s) | `WEATHER_PROVIDER_RATE_LIMITED` |
| `5xx` ou falha de rede             | `502`                                             | `WEATHER_PROVIDER_UNAVAILABLE`  |
| outros `4xx` ou payload inesperado | `502`                                             | `WEATHER_PROVIDER_BAD_RESPONSE` |
| sem resposta em 5 s                | `504`                                             | `WEATHER_PROVIDER_TIMEOUT`      |

Não há retry automático. Insistir num `429` iria contra o "respeito às APIs externas" (§1.4).

**Cache (otimização opcional, implementada):**

- Coleção `weather_cache` no MongoDB, com **TTL de 1 h** (`WEATHER_CACHE_TTL_SECONDS=3600`) por **coordenada arredondada a 2 casas decimais**. A chave tem o formato `"-23.57,-46.63"`.
- A consulta ao Open-Meteo também usa a coordenada arredondada, para o valor guardado corresponder exatamente à chave.
- Índice TTL em `expiresAt`.
- O monitor de TTL do MongoDB roda a cada ~60 s, e o TTL só define quando o documento pode ser removido. Por isso a leitura **também filtra** `expiresAt > agora`, garantindo que nada com mais de 1 h seja servido.
- A resposta indica `source` (`provider` ou `cache`) e `fetchedAt`.
- Uma falha do cache só gera log e não derruba a requisição.

## D-08 — Stack (§4)

| Camada       | Escolha                                                   | Justificativa                                                         |
| ------------ | --------------------------------------------------------- | --------------------------------------------------------------------- |
| Linguagem    | TypeScript (strict)                                       | Obrigatório                                                           |
| Runtime      | Node.js **24 LTS**, fixado em `.nvmrc` (`24`) e `engines` | Obrigatório: é a LTS suportada no momento da implementação (nov/2026) |
| Pacotes      | npm, projeto único                                        | Obrigatório                                                           |
| HTTP         | **Fastify**                                               | Framework à escolha                                                   |
| Validação    | **Zod**                                                   | Obrigatório. O mesmo schema valida a requisição e gera o OpenAPI      |
| Documentação | **OpenAPI 3.1 / Swagger UI** em `/docs`                   | Obrigatório                                                           |
| Banco        | **MongoDB** com o **driver oficial**, sem ODM             | Obrigatório. O ODM é opcional                                         |
| Clima        | **Open-Meteo Forecast**                                   | Obrigatório                                                           |

**Justificativa das dependências** (§4.1, "sem dependências críticas não justificadas"):

| Dependência                                                    | Uso                                                   |
| -------------------------------------------------------------- | ----------------------------------------------------- |
| `fastify`                                                      | Servidor HTTP REST                                    |
| `@fastify/swagger`, `@fastify/swagger-ui`                      | Gerar e servir o OpenAPI/Swagger (P0)                 |
| `fastify-type-provider-zod`                                    | Ligar os schemas Zod ao Fastify (validação + OpenAPI) |
| `zod`                                                          | Validação (stack obrigatória)                         |
| `mongodb`                                                      | Driver oficial (stack obrigatória)                    |
| _dev:_ `typescript`, `tsx`, `@types/node`                      | Compilação, execução em desenvolvimento e testes      |
| _dev:_ `eslint`, `@eslint/js`, `typescript-eslint`, `prettier` | Lint e formatação (§4.1)                              |
| _dev:_ `openapi-types`                                         | Tipos exigidos pelo `fastify-type-provider-zod`       |

O `npm audit` e o OSV-Scanner rodam na CI sem vulnerabilidades críticas.

**Fora do escopo e não implementado** (§3.3 e instrução 0.4): frontend, autenticação (opcional), busca por proximidade, geocodificação, microsserviços, Kubernetes, Kafka, Redis, GraphQL, filas, deploy.

## D-09 — Análise estática (§4.1, sugestão)

| Camada          | Ferramenta                                                      | Onde                                                                         |
| --------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Lint/formatação | ESLint + Prettier, com typecheck separado (`npm run typecheck`) | `eslint.config.js`, `.prettierrc.json`                                       |
| SAST            | Semgrep. As **regras e exceções ficam versionadas**             | `.semgrep/roles.yml`, rulesets no script `npm run sast`, `.semgrepignore`    |
| Secrets         | Gitleaks                                                        | `.gitleaks.toml`. Nenhum segredo no repositório: `.env` está no `.gitignore` |
| Dependências    | OSV-Scanner + `npm audit`                                       | `npm run deps:osv`, `npm run deps:audit`                                     |

As ferramentas rodam localmente (via Docker) e também no GitHub Actions (`.github/workflows/ci.yml`).
