# Recorte

Salve links, notas, citações, imagens e arquivos para ver depois, com a mesma biblioteca no **Windows**, no **celular**, no **navegador** e numa **extensão do Chrome**.

## O que tem

- **Captura**: botão + flutuante, Ctrl+V (link, texto, imagem ou arquivo), arrastar e soltar em qualquer lugar, compartilhar pelo celular (PWA), captura rápida na bandeja do Windows (Ctrl+Shift+Espaço), extensão do Chrome (página, link, imagem, trecho).
- **Prévias inteligentes**: título, imagem, descrição, autor e data; 31 tipos de conteúdo detectados pela URL, JSON-LD e og:type; campos por tipo (preço de produto, tempos de receita, elenco de filme, páginas de livro, salário de vaga, local de evento, coordenadas de mapa…); leitores próprios para YouTube, X, TikTok, Spotify, Reddit, Hacker News e Bluesky; captura da página quando não há imagem.
- **Organização**: três colunas (barra lateral, lista e detalhes), grade/lista/compacta, pastas com cor e ~270 ícones, tags coloridas (somem quando ficam sem uso, a não ser que estejam fixadas), fixar, favoritar, Diário com carimbo de "visto", lixeira com restaurar e esvaziamento automático em 30 dias, limpeza de clipes soltos após 30/60/90 dias, calendário com "fotos" de cada dia, aviso de duplicado, desfazer.
- **Busca** em todos os campos, com `type:`, `tag:`, `domain:` e `in:` (ex.: `type:receita tag:"fim de semana"`), e Abrir rápido (Ctrl+K).
- **Estatísticas e níveis** (de "Rabisco" a "Memória Infinita"), sequências, trilhas por tipo, tag, aparelho, Diário e faxina.
- **Aparência**: 12 temas em 4 coleções, claro/escuro/sistema, pacotes de cores, tamanho do texto, altura das linhas, posição e cor do botão +, opção para desligar os toques divertidos.
- **Sincronização** pelo Supabase (login com e-mail e senha), em tempo real, com anexos no Storage. Sem conta, tudo fica salvo no próprio aparelho.

## Rodar

```bash
npm install
npm run dev              # site em http://localhost:5173 (com /api/preview local)
npm run electron:dev     # app de Windows apontando para o dev server
npm run dist:win         # instalador em release/Recorte Setup 1.0.0.exe
npm run build:extension  # extensão em dist-extension/ (chrome://extensions → Carregar sem compactação)
npm run icons            # regenera os ícones a partir de public/icon.svg
```

## Supabase

1. Crie um projeto em supabase.com.
2. No SQL Editor, rode `supabase/schema.sql`. Ele cria a tabela `items` com RLS, o tempo real e o bucket privado `attachments`.
3. Copie a URL e a chave anon (Project Settings → API) para o `.env` (veja `.env.example`) **ou** cole em Ajustes → Conta e sincronização → Servidor Supabase, no app e na extensão.
4. Para entrar logo após criar a conta, desative "Confirm email" em Authentication → Providers → Email, ou confirme pelo e-mail.

## Atalho do iPhone (salvar pelo Compartilhar)

O iOS não deixa um site instalado aparecer no Compartilhar, então o Recorte usa um Atalho da Apple:

1. Rode `supabase/atalho-iphone.sql` no SQL Editor do Supabase (uma vez).
2. No app, entre na conta e abra **Ajustes → Atalho do iPhone → Gerar chave do atalho**.
3. Siga o passo a passo que aparece no cartão para montar o atalho **Salvar no Recorte** no app Atalhos.

O atalho envia o link para `/api/save`, que confere a chave, busca título, imagem e tipo, e grava o clipe direto na biblioteca. O Supabase guarda só o hash da chave.

## Publicar na Vercel

Versão publicada: https://recorte-iota.vercel.app. Instalador do Windows e extensão do Chrome: aba Releases do repositório.

O site é estático (`dist/`), e `api/preview.js` é a função que busca as prévias dos links. Basta importar o repositório na Vercel; o `vercel.json` já define a instalação, o build e a saída. Configure `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` nas variáveis de ambiente.
