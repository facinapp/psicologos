# facin.app — psicólogos

Agendamento e gestão para consultórios de psicologia: agenda pública,
painel do dono, prontuário e evolução por paciente, pacotes, assinaturas,
produtos, caixa, lembretes por WhatsApp (manuais) e plano pago pelo
thelinkpays.

## Stack

Hono no Cloudflare Workers + D1 + Preact + Tailwind 4 + Vite + TypeScript.
O Worker é `src/server/index.ts` (`wrangler.toml`); o painel e a agenda
pública são `src/client/`, servidos de `dist/` (gerado por `vite build`).
A política de privacidade é servida pelo Worker em `/privacidade`.

## Comandos

```sh
npm ci
npm test
npm run build
```

## Banco

`src/server/schema.sql` cria um banco novo. Bancos que já existem recebem as
migrações de `src/server/migrations/`, na ordem, com
`npx wrangler d1 execute db-psicologos --remote --file=<arquivo>`.

## Plano pago pelo thelinkpays

O plano pago deste app é vendido como assinatura no [thelinkpays](https://thelinkpays.com).
O app conta o uso no plano grátis e, quando o dono quer mais, o botão
"Assinar o plano pago" abre o checkout no thelinkpays. Ao voltar, o app
confere o plano e libera o pago.

- `THELINKPAYS_URL` fica em `wrangler.toml` (`[vars]`).
- `THELINKPAYS_SECRET` (chave `tlp_sk_…`) é segredo do Worker: no painel da
  Cloudflare, em Settings › Variables and secrets, tipo Secret. A chave sai do
  Studio do thelinkpays, em Apps, e aparece uma vez só.
- O dono nunca marca o plano pago pelo painel. Sem a chave, o pago só é
  ativado pelo suporte, direto no D1 (`tenant_plano`).
- Publicação: cada merge no branch principal publica pelo Workers Builds.

## Segurança e LGPD

Prontuário e evolução são dado de saúde (dado pessoal sensível, LGPD art. 11).
O que o app garante, para que um consultório que se cadastra nunca alcance os
dados de outro:

- **Painel só com token do próprio consultório.** Toda rota do dono exige o token assinado com o segredo do consultório (`owner_auth.jwt_secret`) e com o consultório do pedido no token. Não existe modo piloto aberto, Cloudflare Access nem PIN/segredo global (`FACIN_OWNER_PIN`, `FACIN_JWT_SECRET`, `CF_ACCESS_*` foram removidos).
- **PIN.** `/api/owner/setup` sem login só cria o primeiro PIN do piloto (`default`) numa instalação nova, e só com o header `x-facin-suporte` igual ao segredo `FACIN_SUPORTE_TOKEN` (24+ caracteres; sem ele, 404). Um consultório cadastrado cria o PIN já logado na conta. Trocar o PIN (Ajustes, `POST /api/owner/pin`) pede o PIN atual ou a senha da conta e troca o segredo do consultório (os tokens antigos caem). PIN novo tem de 6 a 8 dígitos (o antigo de 4 continua entrando até a troca), e `/api/owner/status` não diz quem tem PIN. O suporte destranca um consultório sem entrada em `PUT /api/suporte/acesso/:tenant` (mesmo header).
- **Login com Google** confere o ID token no Google (`aud`, `iss`, `exp`, e-mail verificado). Sem `GOOGLE_CLIENT_ID`, a rota responde 503. A conta é achada só pelo `google_sub`, e só entra se o e-mail do Google for o da conta (id plantado pelo código antigo → 409); um e-mail já cadastrado com senha responde 409 (entre com a senha), porque o cadastro não confirma o e-mail.
- **Limite de tentativas** (`core/limite.ts`, `tentar`: conta antes de conferir, numa instrução só, então pedidos em paralelo não furam; no login, cada bloqueio seguido dobra, até 24 h, com teto por dia): PIN e senha, 5 tentativas por consultório/e-mail ou 20 por IP em 15 minutos; cadastro (e-mail ou Google), 5 por IP por hora; agendar pela agenda pública, 30 por hora por IP em cada consultório, contados só depois de o pedido passar na validação; consultar, cancelar, remarcar e aceitar o termo, 20 em 15 minutos por IP em cada consultório (no IPv6, por bloco /64; sem limite por telefone, que deixava terceiros travarem o paciente). PIN e senha usam PBKDF2 (o hash antigo é refeito no próximo login certo).
- **Plano pago** só vem do thelinkpays (ou do suporte); o dono não marca o pago pelo painel.
- **Isolamento**: todo id que chega no pedido é conferido no consultório do pedido, e todo JOIN entre tabelas de consultório compara o `tenant_id`.
- **Dado clínico nunca sai por rota aberta.** Prontuário, evolução, observações, nome e telefone do paciente ficam só no painel. A consulta pública do agendamento pede o telefone **e** o código (`SES-N-XXXXXXX`, com sufixo aleatório de 7 símbolos: não dá para percorrer SES-1, SES-2...) e devolve só data, hora, psicólogo e status (nem o tipo de sessão, nem se o termo foi aceito, que diria se o telefone já é paciente). Cancelar e remarcar também pedem os dois. Código antigo (`SES-N`, sem sufixo) é recusado nas rotas públicas com o aviso para falar com o consultório; o painel segue vendo e mexendo nele. Rota pública de consultório que não existe dá 404.
- **Telefone de outra pessoa na agenda pública** não troca o nome dela, não gasta pacote nem assinatura (todo agendamento público é avulso; o consultório aplica o crédito no painel, em "Usar crédito") e não aceita o termo por ela (paciente já cadastrado fica com o termo pendente, e a resposta é igual à de um telefone novo).
- **Termo de consentimento** marcado pelo próprio paciente (a caixa nunca vem marcada), gravado com data e hora (`agendamentos.termo_aceito_em`). Agendamento feito pelo painel nasce com o termo pendente; o consultório manda ao WhatsApp do paciente o link `/termo?codigo=...&chave=...` que o painel mostra (a `termo_chave` nunca vai para quem agendou), e o aceite guarda a origem (`termo_origem`: `agenda_publica`, sem confirmação do telefone, ou `link_do_consultorio`).
- **Direitos do titular** (LGPD art. 18): no painel, em Pacientes, o dono exporta todos os dados de um paciente (`GET /api/owner/pacientes/:id/exportar`, JSON) e apaga o paciente com prontuário, evoluções, agendamentos, lembretes, pacotes e assinaturas (`DELETE /api/owner/pacientes/:id`).
- **Política de privacidade** (`/privacidade`): o consultório é o controlador, o facin é o operador, e o titular faz o pedido ao consultório (ou ao facin, que encaminha).
- **Pix por consultório**: cada consultório cadastra a própria chave em Ajustes. `FACIN_PIX_*` e `FACIN_SHOP_NAME` do Worker só valem para o piloto `default`.
- **Código do agendamento** (`SES-N-XXXXXXX`): o número vem de um contador único e atômico, sem repetir; o sufixo é aleatório.
- **Corridas**: a última vaga é conferida na própria instrução que grava (o segundo pedido vai para a lista de espera); usar crédito e cancelar só gastam ou devolvem quando o UPDATE condicional mudou a linha, e o crédito volta ao pacote de onde saiu.
- **Troca de endereço** uma vez só, antes do plano pago, levando todas as tabelas do consultório (prontuários e evoluções inclusos), numa transação. Endereço em uso (qualquer linha em qualquer tabela, não só em `tenants`) dá 409 e nada é apagado; o endereço antigo fica reservado. O cadastro nunca recebe o endereço (nem o segredo) de um consultório que já existe.
- **CSV do fechamento** neutraliza fórmula (`=`, `+`, `-`, `@` no começo da célula).

Bancos que já existem precisam da migração `src/server/migrations/005-seguranca.sql` antes do deploy (ela também cria a linha em `tenants` para consultório antigo que só tinha `owner_auth` ou conta):

```sh
npx wrangler d1 execute db-psicologos --remote --file=src/server/migrations/005-seguranca.sql
```

O núcleo comum (`src/server/core/`) é igual nos apps facin; não edite aqui (veja `src/server/core/README.md`).

## Licença

Apache 2.0 (veja `LICENSE`).
