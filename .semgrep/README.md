# Semgrep — regras e exceções versionadas

- **Regras do Semgrep Registry:** `p/typescript`, `p/nodejs`, `p/secrets` — declaradas no script `npm run sast` (`package.json`) e na CI (`.github/workflows/ci.yml`).
- **Regras próprias do projeto:** [`roles.yml`](roles.yml).
- **Exceções:** [`../.semgrepignore`](../.semgrepignore) (caminhos ignorados). Exceções pontuais em código devem usar `// nosemgrep: <rule-id>` com justificativa no mesmo comentário — atualmente não há nenhuma.
