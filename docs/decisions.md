# Decisões, suposições e ambiguidades

O escopo (instrução 0.8) pede que as ambiguidades sejam conferidas antes do design e que, quando não bloqueiam a entrega, a suposição seja **documentada** e se siga com a opção mais simples. Este arquivo registra cada uma delas.

Nenhuma regra normativa (campos, limites e validações da seção 2) foi alterada.

---

## D-01 — Formato do cadastro (RN-01)

O escopo pede _nome, categoria, ambiente, coordenada (`lat`, `lon`) e descrição curta_.

```json
{
  "name": "Parque da Aclimação",
  "category": "park",
  "environment": "urban",
  "location": { "lat": -23.5735, "lon": -46.6309 },
  "description": "Parque urbano com lago, pista de caminhada e muitas árvores."
}
```

- **Coordenada:** objeto `location: { lat, lon }`, em graus decimais WGS84. `lat` ∈ [-90, 90] e `lon` ∈ [-180, 180], ambos números (strings são recusadas). No banco vira GeoJSON `{ type: "Point", coordinates: [lon, lat] }`, na ordem que o GeoJSON exige, com índice `2dsphere`. A resposta devolve `{ lat, lon }`, para não vazar o formato interno.
- **Identificador:** `ObjectId` do MongoDB, exposto como `id` (string de 24 caracteres hexadecimais). Um `id` malformado retorna `400 INVALID_ID`; um `id` bem formado e inexistente retorna `404 PLACE_NOT_FOUND`.
- **Limites de texto.** O escopo diz "descrição curta" sem número, e todo conteúdo é não confiável (§1.4). Por isso:
  - `name`: 2 a 100 caracteres após `trim`, sem caracteres de controle.
  - `description`: 10 a 280 caracteres após `trim` (o tamanho de um tweet). Aceita quebra de linha e recusa os demais caracteres de controle.
- **Campos desconhecidos** são recusados (`400`), o que evita _mass assignment_ (como enviar `id` ou `createdAt`).
- **Corpo** limitado a 16 KB.
- **Sem moderação:** o local fica disponível no `201` (header `Location: /places/{id}`).

## D-02 — Leitura pública (RN-02)

- `GET /places?category=&environment=&page=1&limit=20`, com `limit` máximo de 100.
- A ordem é `createdAt` decrescente, com `_id` decrescente no desempate. Assim a paginação é determinística.
- A resposta traz `{ data, page, limit, total, totalPages }`.
- **Busca por proximidade não foi exposta**, porque está fora do escopo (§3.3). O `$geoNear` é usado só internamente, pela RN-03.

## D-03 — Critério de "nome semelhante" (RN-03)

O escopo exige que o critério seja documentado. Dois nomes são semelhantes quando, **após normalização**, acontece uma destas condições:

1. são **iguais**; ou
2. todas as palavras de um aparecem no outro (contém). Exemplo: `"Ibirapuera"` × `"Parque Ibirapuera"`; ou
3. a **similaridade de Levenshtein** é ≥ **0,8**, ou seja, `1 − distância / tamanho_do_maior`. Pega erros de digitação, como `"Ibirapuera"` × `"Ibirapeura"`.

**Normalização:** Unicode NFD, remoção de acentos, minúsculas, todo caractere não alfanumérico vira espaço, remoção de _stop words_ (`a o as os e de da do das dos em na no nas nos the of and`) e colapso de espaços. Exemplo: `"Parque da Aclimação!!"` vira `"parque aclimacao"`.

**Fluxo:**

1. Uma consulta `$geoNear` (índice `2dsphere`) busca locais da **mesma categoria** a até `DUPLICATE_RADIUS_METERS` (100 m), do mais próximo ao mais distante.
2. O critério acima é aplicado a cada candidato.
3. O primeiro que casar gera `409 DUPLICATE_PLACE`, com o local conflitante e a distância em metros.

O nome normalizado fica salvo em `nameNormalized`, para auditoria.

**Por que esse critério?** É simples, explicável, **determinístico** (§1.4) e cobre os casos do cenário (acento, preposição, erro de digitação). O raio de 100 m e a exigência de mesma categoria já restringem muito os candidatos, o que reduz falsos positivos. Exemplo: "Parque Ibirapuera" e "Parque Villa-Lobos" não são semelhantes.

**Extensão para a edição (suposição):** a RN-03 fala de _cadastro_. Para a regra não poder ser contornada (cadastrar longe e depois mover para perto, por exemplo), a mesma verificação roda no `PATCH` quando muda o nome, a categoria ou a localização. O próprio local fica de fora da verificação.

**Limitação conhecida:** dois cadastros **simultâneos** de duplicatas podem passar juntos, porque o MongoDB não tem restrição de unicidade para "proximidade + similaridade". Isso é aceitável para o MVP. A solução futura seria uma transação ou um lock por célula geográfica.

## D-04 — Edição (RN-04)

- O endpoint é `PATCH /places/{id}`, uma atualização parcial.
- **Campos editáveis:** `name`, `category`, `environment`, `location` e `description`, ou seja, todos os campos da RN-01.
- É obrigatório enviar ao menos um campo.
- O `id` é imutável: enviar `id`, ou qualquer campo desconhecido, retorna `400`.
- **Validações da RN-01 no resultado mesclado:** se só `environment` for enviado, ele é validado contra a categoria atual, e vice-versa.
- `updatedAt` e `lastEditedAt` são atualizados.

## D-05 — Limite de 1 edição por dia (RN-05)

- O **"dia" é o dia civil no fuso `America/Sao_Paulo`**, que é o público da API. Ele é configurável por `EDIT_LIMIT_TIMEZONE` (validado na inicialização). Exemplo: 23h59 de São Paulo (02h59 UTC do dia seguinte) ainda é o mesmo dia.
- O documento guarda `lastEditDay` (`YYYY-MM-DD` naquele fuso) e `lastEditedAt`.
- **O cadastro não conta como edição.** Dá para editar no mesmo dia em que o local foi criado.
- **Edições recusadas** (validação ou duplicidade) **não consomem** a edição do dia.
- **Concorrência:** a gravação é um `findOneAndUpdate` condicional `{ _id, lastEditDay: { $ne: hoje } }`. Duas edições simultâneas não passam juntas, e isso tem teste.
- A segunda edição recebe `409 EDIT_LIMIT_REACHED`, com `day`, `timeZone` e `nextEditAllowedOn`.
- Usei `409 Conflict`, e não `429`, porque é uma regra de negócio sobre o estado do recurso, não um limite de taxa do cliente.

## D-06 — Exclusão (RN-06)

Exclusão **física** (_hard delete_), como recomenda o escopo. Retorna `204` e, depois, o local passa a retornar `404`. O cache de previsão não é apagado junto: ele é indexado por coordenada, não por local, e expira sozinho pelo TTL.

## D-07 — Previsão do tempo (RN-07)

- `GET /places/{id}/weather`, consultado **sob demanda** no Open-Meteo Forecast.
- **Variáveis:**
  - `current`: `temperature_2m`, `precipitation`;
  - `daily` (7 dias): `temperature_2m_max/min`, `precipitation_sum`, `precipitation_probability_max`, `sunrise`, `sunset`;
  - `timezone=auto`. Nascer e pôr do sol vêm no horário **local do lugar**, e a resposta informa o `timezone`.
- **Coordenada consultada:** é arredondada a 2 casas, a mesma chave do cache. Assim o valor guardado corresponde exatamente à chave. A diferença máxima é de cerca de 0,6 km, menor que a resolução da grade do modelo meteorológico.
- **Atribuição:** toda resposta inclui `attribution` (Open-Meteo.com, CC BY 4.0, links). O OpenAPI e o README também trazem a atribuição.
- **Falhas do provedor**, sempre com erro explícito e sem dado inventado (instrução 0.6):

  | Provedor                               | API                                        | `code`                          |
  | -------------------------------------- | ------------------------------------------ | ------------------------------- |
  | `429`                                  | `503` + `Retry-After` (repassado, ou 60 s) | `WEATHER_PROVIDER_RATE_LIMITED` |
  | `5xx` ou rede                          | `502`                                      | `WEATHER_PROVIDER_UNAVAILABLE`  |
  | outros `4xx` ou payload fora do schema | `502`                                      | `WEATHER_PROVIDER_BAD_RESPONSE` |
  | timeout (`OPEN_METEO_TIMEOUT_MS`)      | `504`                                      | `WEATHER_PROVIDER_TIMEOUT`      |

- A resposta do provedor é **validada com Zod**, porque também é dado não confiável.
- **Cache (otimização opcional, implementada):**
  - Coleção `weather_cache` com `_id = "lat,lon"` arredondado a 2 casas, além de `forecast`, `fetchedAt` e `expiresAt`.
  - Índice TTL `{ expiresAt: 1 }` com `expireAfterSeconds: 0`. Mudar `WEATHER_CACHE_TTL_SECONDS` nunca conflita com o índice existente.
  - O monitor de TTL do MongoDB roda a cada ~60 s, então a remoção não é exata. Por isso a leitura **também filtra** `expiresAt > agora`, garantindo o TTL de 1 h.
  - A resposta indica `source: "cache" | "provider"` e `fetchedAt`.
  - Uma falha do cache só gera log e **nunca** derruba a requisição.
  - `WEATHER_CACHE_TTL_SECONDS=0` desliga o cache.
- **Sem retry automático** em `429`/`5xx`: o cliente recebe o erro e o `Retry-After`. Fazer retry agressivo em `429` iria contra o "respeito às APIs externas".

## D-08 — Stack e arquitetura

- **Fastify + `fastify-type-provider-zod`:** um único schema Zod valida a requisição, tipa o handler, **valida a resposta** e gera o OpenAPI 3.1. Isso evita documentação divergente do código.
- **Driver oficial do MongoDB, sem ODM** (o ODM é opcional no escopo). Fica mais explícito para `2dsphere`, `$geoNear` e TTL.
- **Camadas simples:** `routes` (HTTP) → `service` (regras) → `repository` (MongoDB). O relógio (`Clock`) e o provedor de clima são **injetados**, o que permite testar RN-05 e RN-07 sem esperar o dia virar e sem rede.
- **Node 24 LTS:** é a LTS ativa na data de implementação (nov/2026). Está fixada em `.nvmrc` e `engines`.
- **TypeScript 6.0**, porque o `typescript-eslint` ainda não suporta o TypeScript 7.
- **Fora do escopo e não implementado:** frontend, autenticação, busca por proximidade, geocodificação, deploy, filas e Redis.

## D-09 — Segurança e robustez

- Toda entrada é validada (body, params, query) e os campos desconhecidos são recusados.
- Os textos são limitados e passam por `trim`, e caracteres de controle são recusados.
- O limite de corpo é de 16 KB.
- Os erros têm formato único `{ error: { code, message, details? } }`. Um erro 500 **não** expõe stack nem detalhes internos, que ficam só no log.
- Nenhum segredo vai para o repositório: `.env` está no `.gitignore` e a CI roda o Gitleaks.
- A configuração é validada na inicialização (_fail fast_).
