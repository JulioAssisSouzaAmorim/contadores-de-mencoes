# Contadores de Menções

Contadores públicos no estilo Frutiger Aero. Qualquer um vê; só quem tem a senha de um contador pode aumentar,
diminuir ou apagar (apagar sempre pede a senha de novo). Cabem até 16 contadores ao mesmo tempo.

- **Admin**: a senha de admin (segredo `ADMIN_PASSWORD` no Cloudflare, `npx wrangler secret put ADMIN_PASSWORD`)
  apaga qualquer contador. Ela não destrava a edição.
- **Emojis** são mostrados com o [Twemoji](https://github.com/jdecked/twemoji) (CC-BY 4.0), para funcionar até no Windows 10.

- **Criar** não exige senha de ninguém, mas exige uma chave de API do Gemini: o Gemini confere o título e o nome de
  quem criou e, se houver algo realmente escabroso, troca por uma versão mais leve. A chave fica salva só no navegador
  de quem cria e passa pelo servidor apenas durante a verificação. O formulário traz um passo a passo para pegar uma
  chave gratuita.
- **Senha**: ao digitar a senha uma vez, o navegador lembra (token no `localStorage`). As senhas são guardadas com
  PBKDF2 + sal; tentativas erradas demais bloqueiam o IP por 10 minutos.
- **Tempo real**: a página atualiza sozinha a cada 5 segundos.
- **Rádio Aero**: uma tela de boas-vindas pede um clique (navegadores só liberam som depois de uma interação) e então
  toca, em volume baixo e num mini-player, a playlist [wake up! it's 2000s again](https://www.youtube.com/watch?v=Cz2YCRmDOFk)
  do canal nostalgate, pelo player oficial do YouTube.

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
