# Contadores de Menções

Contadores públicos no estilo Frutiger Aero. Qualquer um vê; só quem tem a senha de um contador pode aumentar,
diminuir ou apagar. Cabem até 16 contadores ao mesmo tempo.

- **Criar** não exige senha de ninguém, mas exige uma chave de API do Gemini: o Gemini confere o título e o nome de
  quem criou e, se houver algo realmente escabroso, troca por uma versão mais leve. A chave fica salva só no navegador
  de quem cria e passa pelo servidor apenas durante a verificação. O formulário traz um passo a passo para pegar uma
  chave gratuita.
- **Senha**: ao digitar a senha uma vez, o navegador lembra (token no `localStorage`). As senhas são guardadas com
  PBKDF2 + sal; tentativas erradas demais bloqueiam o IP por 10 minutos.
- **Tempo real**: a página atualiza sozinha a cada 5 segundos.

## Stack

Cloudflare Workers (API em `src/worker.js`) + D1/SQLite (`migrations/`) + HTML/CSS/JS puros (`public/`).

## Desenvolvimento

```sh
npm install
npm run db:local   # cria o banco local
npm run dev        # http://localhost:8787
npm test           # sobe o Worker e um Gemini falso e testa a API ponta a ponta
```

## Deploy

```sh
npx wrangler login
npx wrangler d1 create contadores   # coloque o database_id em wrangler.jsonc
npm run deploy
```
