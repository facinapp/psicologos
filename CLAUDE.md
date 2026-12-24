# facin.app · psicologos

Agenda de sessões, pacientes, prontuário e evoluções, pacotes, assinaturas e caixa para psicólogos. Um dos 20 apps da facin, vendido por assinatura no thelinkpays. Worker `facin-psicologos`, D1 `db-psicologos`. É app de saúde: prontuário psicológico e o simples fato de alguém ser paciente são dado sensível (LGPD art. 11).

## Comandos

```bash
npm ci
npm test         # node --test com SQLite em memória; 54 testes em ~2 s
npm run build    # vite build, gera dist/
```

Não existe lint nem typecheck: `npx tsc --noEmit` falha no código atual (cerca de 220 erros, a maioria TS5097 de import com `.ts`), então não serve de verificação. A prova de que uma mudança funciona é `npm test` e `npm run build` passando. O CI (`.github/workflows/ci.yml`) roda os dois em todo PR. O `.gitignore` não lista `dist/`: não faça commit dela.

## Mapa

A parte viva é só o Worker em TypeScript: `package.json` e `wrangler.toml` não usam mais nada.

- `src/server/index.ts`: entrada do Worker (`main` do `wrangler.toml`). Monta o app Hono e a guarda de `/api/*`. A lista `ABERTO` e o prefixo `/api/public/` são as únicas rotas de API sem login; `/api/owner/*` passa por `requireOwnerStrict`, o resto por `requireOwner`.
- `src/server/routes/`: uma rota por área (`public`, `owner`, `prontuario`, `auth`, `settings`, `plano`, `thelinkpays`, `lembretes`, `mensagens`, `retencao`, `privacidade`).
- `src/server/lib/`: regras de negócio. `tenancy.ts` resolve o consultório do pedido (contexto, `?tenant=`, header `x-facin-tenant`, `FACIN_TENANT_ID`, `default`), `auth.ts` e `access.ts` validam o dono, `thelinkpays.ts`, `plano.ts` e `plg-config.ts` cuidam do plano e dos limites.
- `src/server/schema.sql`: o schema inteiro. Os testes sobem este arquivo num SQLite em memória (`test-db.ts`), então schema e testes nunca divergem.
- `src/server/migrations/`: migrações do D1 (`002-fase2.sql`, `003-fase3.sql`, `004-plg.sql`).
- `src/client/`: painel em Preact e Tailwind 4. `public/` são as telas sem login (landing, vitrine, agendar).
- `src/shared/`: código usado pelos dois lados.

**Código morto** (projeto PHP "OpenPsychologist", sem relação com o Worker): `src/config/`, `src/controllers/`, `src/models/`, `src/views/`, `public/` (`index.php`, `css/`, `js/`), `Dockerfile`, `docker-compose.yml`, `start.sh` e quase todo o `README.md`, que descreve o PHP. Não edite nem use como referência. Atenção: `public/` da raiz é o publicDir do Vite, então o build copia `index.php`, `css/` e `js/` para `dist/`. Não há AGENTS.md.

## Regras que não podem quebrar

1. **Toda query filtra `tenant_id`.** Cada consultório cliente é um tenant dentro do mesmo D1. Um id que chega no corpo ou na URL (`paciente_id`, `psicologo_id`, `sessao_id`, `produto_id`, `pacote_id`, id do agendamento) é conferido contra o tenant antes de usar, e todo JOIN repete o filtro.
   Estado atual: os JOINs de `BOOKING_SELECT` (`lib/bookings.ts:75-77`) ligam só por id, sem `tenant_id`. A troca de endereço (`routes/auth.ts:191`) não leva `prontuarios` nem `evolucoes` para o slug novo.
2. **Sem credencial válida, `/api/*` responde 401.** Não existe modo aberto. Rota nova de API nasce protegida; só entra em `ABERTO` ou em `/api/public/` com motivo escrito no PR. O PIN só é criado por dono já logado e o login Google confere o token.
   Estado atual: ainda existe modo piloto aberto para tenant sem PIN quando o Access não está configurado (`lib/auth.ts:166-170` e `:201`); `/api/owner/setup` está em `ABERTO` (`index.ts:47`); `/api/auth/google` só decodifica o `id_token`, sem verificar assinatura (`routes/auth.ts:52`, `:137`); `FACIN_OWNER_PIN` vale para todo tenant (`lib/auth.ts:113`); PIN e senha usam SHA-256 com sal, sem limite de tentativas (`lib/owner-crypto.ts:46`).
3. **Rota pública não devolve dado pessoal só com o telefone** e não dispara chamada ao thelinkpays.
   Estado atual: `GET /api/public/meus-agendamentos` devolve os agendamentos completos só com o telefone (`routes/public.ts:197-208`). Nenhuma rota pública chama o thelinkpays.
4. **O plano só muda pelo thelinkpays ou pelo suporte.** O dono não se promove sozinho.
   Estado atual: com `THELINKPAYS_SECRET` no Worker, `POST /api/owner/plano` responde 403 (`routes/thelinkpays.ts:15`); sem a chave, o dono ainda grava `pago` sozinho (`routes/plano.ts:31`).
5. **Segredos nunca entram no git**: `THELINKPAYS_SECRET`, `FACIN_JWT_SECRET` e `FACIN_OWNER_PIN` são secrets do Worker. `wrangler.toml` só leva vars públicas.
   Estado atual: o PHP morto traz um admin padrão com senha fixa (`src/config/Database.php:125`, repetida no `README.md`). O Worker não usa.
6. **Nenhuma rota pública devolve dado clínico** (prontuário, evolução, observações da sessão, histórico de um paciente). Prontuário e evoluções só existem em `/api/owner/*`.
   Estado atual: `meus-agendamentos` e a resposta de `POST /api/public/agendamentos` (`routes/public.ts:193`) trazem a linha inteira do agendamento, com `observacoes`, sessão e psicólogo.
7. **Consentimento do paciente nunca é marcado sozinho.** `termo_aceito` só vira verdadeiro por ato do paciente.
   Estado atual: o agendamento criado pelo painel grava `termoAceito: true` fixo (`routes/owner.ts:155`).

Mudança que encosta em auth, tenancy, cobrança, rota pública ou dado clínico vem com teste que prova a regra (por exemplo, o consultório B tentando ler o prontuário do consultório A e recebendo 404 ou 401).

## Testes

Não há `makeClient`: cada arquivo de teste tem um `setup()` próprio que chama `makeTestDb()` (`src/server/test-db.ts`), monta `createApp()` e faz `app.request(path, init, env)` com o banco no `env.DB`. Sem header de autorização o pedido é anônimo; para outro tenant use o header `x-facin-tenant`. Os testes ficam em `src/server/*.test.ts` e `src/shared/*.test.ts`.

## Entrega

- Branch padrão: `main`. O README diz que **cada merge nela publica pelo Workers Builds**. Por isso o trabalho termina em PR aberto com CI verde; merge e deploy são do Tales.
- Nunca rodar `wrangler deploy`, `wrangler d1 execute --remote` nem `wrangler secret` sem pedido explícito.
- Mudança de schema: `schema.sql` sozinho não altera o D1 de produção, que já tem dados. Inclua a migração em `src/server/migrations/` e diga no PR qual comando o Tales precisa rodar (o `wrangler.toml` não declara `migrations_dir`).
- Faça o que foi pedido. Não corrija, otimize nem estenda nada fora do pedido, a menos que o pedido não funcione sem isso; o que encontrar pelo caminho vai como nota no PR.
- Antes de dizer que terminou, rode `npm test` e `npm run build` e relate o resultado real.

## Os outros 19 apps

Os repositórios `facinapp/*` nasceram do mesmo molde e repetem `lib/auth.ts`, `lib/tenancy.ts`, `lib/owner-crypto.ts` e a camada do thelinkpays. Uma correção nesses arquivos quase sempre vale para os outros, então avise no PR quando for o caso em vez de corrigir só aqui em silêncio.
