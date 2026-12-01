# Aprovia — Compras do SAP à pasta final

Importa as SCs, monta a cotação, envia por e-mail/WhatsApp, recebe as propostas por link, gera o comparativo, controla aprovação, adiantamento, pedido e a pasta de cada SC.

## Rodar
```
cp .env.example .env     # preencha DATABASE_URL, APP_URL, APP_PASSWORD, AUTH_SECRET
npm install
npm run db:push          # cria as tabelas
npm run db:seed          # (opcional) dados de demonstração
npm run build && npm start
```

## Variáveis
- `DATABASE_URL`, `APP_URL` (endereço público — vai nos links dos fornecedores), `APP_TZ`
- `APP_PASSWORD`, `AUTH_SECRET` — acesso ao painel
- `SMTP_HOST/PORT/USER/PASS/FROM` — e-mail automático
- `WHATSAPP_PROVIDER` = `zapi` | `evolution` | `cloud` + chaves do provedor
- `SAP_B1_URL/COMPANY_DB/USER/PASSWORD` — leitura das SCs (SAP Business One Service Layer)
- `CRON_SECRET` — chame `GET /api/cron/reminders` com `Authorization: Bearer <CRON_SECRET>` 1×/dia para lembretes

Sem SMTP/WhatsApp/SAP o app funciona em modo manual (links `mailto:`/`wa.me`, itens colados).

## Limites conhecidos
- Conector SAP assume Business One; não testado contra um SAP real.
- Envios reais por SMTP/WhatsApp foram testados só com servidores simulados.
- Respostas por e-mail/WhatsApp não são lidas automaticamente: o fornecedor responde pelo link, ou você usa “Lançar proposta”.
