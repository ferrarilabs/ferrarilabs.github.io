# Revamp dos bolões 2027 — o que foi feito, o que fica para a fase 2 e por quê

Data: 2026-12-13. Ponto de retorno: tag `bolao-pre-revamp` (c854841b).

Os requisitos de UX (A–K, P0/P1) vêm de um levantamento PRIVADO do organizador, fora do repositório.
Este documento usa só os identificadores e o resumo técnico de cada item — sem nomes, contatos ou
citações de pessoas.

## Escopo

- **Mudou:** o hub `/bolao/`, o arquivo `/bolao/anteriores/` e a apresentação dos quatro apps 2027
  (`br2027`, `cdb2027`, `lib2027`, `copafem2027`), todos prévias não publicadas.
- **Não mudou:** os apps de 2026 (`copa2026`, `br2026`, `cdb2026`), `bolao/loterias`, `powerball/`,
  pontuação, regras, prazos, banco, e-mail, `supabase/`. A CSP dos apps continua a mesma (nenhum
  script externo novo; `connect-src` intocado).
- **Classificação:** `PLATFORM_SHARED` restrito à temporada 2027 — os arquivos novos são carregados
  só pelas páginas acima; os apps de 2026 não os carregam (o gate `pool-ux-2027` confere).

## Peças

| Arquivo | O que é |
|---|---|
| `bolao/shared/css/season2027.css` | Tokens e componentes da temporada 2027 (preto/branco, acento verde, AA). Classes `.s27-*` das páginas estáticas, `.ux-*` dos componentes e, sob `<html class="s27">`, os ajustes da casca dos apps 2027 (botões, campos 16 px, alvos 44 px). Não altera `tokens.css`/`styles.css` compartilhados com 2026. |
| `bolao/shared/js/pool_ux.js` | `window.BOLAO_UX`: componentes só de apresentação, em pt-BR/es/en-US. Nenhuma regra de pontuação: recebe o que o motor do app já calculou. |
| `bolao/shared/scripts/test_pool_ux.mjs` | Gate `pool-ux-2027` (unitário, DOM falso, relógio fixo). |
| `bolao/scripts/test_revamp_2027.mjs` | Gate `revamp-2027-browser` (Playwright: 320/375/390/430/1280, contraste, alvos, fluxos). |

O hub e o arquivo passaram de `style-src 'unsafe-inline'` para `style-src 'self'` (não têm mais
estilo inline) e não têm JavaScript.

## P0 — situação por item

Legenda: **feito** · **parcial** · **fase 2** (depende de backend/dado/decisão) · **n/a** (não se
aplica a esta superfície).

| Item | Situação | Onde / por quê |
|---|---|---|
| A1 selo de status | **feito** | Hub (cada bolão "Em breve") e topo de cada app 2027 (`#uxStatus`): Em breve / Aberto / Fecha em breve (≤ 48 h) / Fechado / Ao vivo / Encerrado + selo "Prévia". |
| A2 prazo absoluto | **feito** | "Fecha sáb 04/07 12:00 ET (evento)" + "No seu fuso (cidade): …" quando o aparelho não está em ET. Sem prazo oficial: "a definir", nunca uma data inventada. |
| B1 URL estável | **feito** | `/bolao/` é o hub; continua sem link para os apps 2027 enquanto forem prévias (guardas de não publicação). |
| C1 reenviar comprovante | **fase 2** | Precisa de endpoint no servidor que envie SÓ para o e-mail já cadastrado (não existe; banco e e-mail desligados nas prévias). A UI mostra o botão DESLIGADO, explicando que depende do servidor — nada finge funcionar. |
| C2 mesmo termo no e-mail | **n/a aqui** | E-mail fora do escopo deste revamp. |
| C3 assistente de edição | **parcial** | cdb2027 e lib2027: assistente em passos (código → carregar → editar → salvar), procurando nas entradas deste navegador (prévia sem banco). copafem2027: o app não tem fluxo de edição pelo participante. br2027: edição é operação do organizador (decisão anterior). |
| D1 nome do time, nunca slot | **parcial** | Os componentes novos usam sempre o nome do time. Antes de o confronto existir, a chave ainda mostra o caminho ("Vencedora M49", "1º A") porque o time não existe — mudar isso é fase 2 (texto com o caminho em linguagem natural). |
| D2 por que X pontos | **feito** (cdb/lib/copafem) · **n/a** (br) | Linhas "10: placar exato", "+5: resultado certo"… geradas do detalhe do motor; se a soma das linhas não bater com o total do motor, mostra só o total (nunca uma explicação errada). |
| D3 nota de mata-mata | **feito, texto honesto** | A regra de prorrogação de 2027 está PENDENTE em `RULES_2027.md`; a nota diz isso em vez de afirmar "90 min + prorrogação". Quando o organizador decidir, troca-se o argumento de `koNote()`. |
| D4 tabela de exemplos nas regras | **fase 2** | Pode ser gerada por `pointsWhy()`, mas depende da decisão D3 para não publicar exemplo errado. |
| D5 "o que você vai palpitar" | **feito** | Quadro "Como funciona" no topo do formulário de cada app 2027, com o que se palpita e o valor. |
| E1 campeão/vice em jogo | **feito** (cdb/lib/copafem) · **n/a** (br) | "Seu campeão: X · Seu vice: Y" com vivo / eliminado / acertou. |
| E2 máximo possível / em jogo | **parcial** | copafem: teto de todos os jogos restantes. cdb/lib: só confrontos JÁ sorteados (fases futuras ainda não têm confronto) — o rótulo diz "em jogo" sobre o que existe. |
| F1 critério de desempate | **feito** | Nota por linha empatada em pontos, com a cascata do motor de cada app (br: SA6 → G4 → Z4; cdb/lib: campeão → vice → exatos; copafem: exatos → oitavas → campeão → vice). |
| F2 prêmio ao vivo | **feito** | Pote das entradas pagas, 70/20/10 em US$, nº de entradas pagas/total. Sem entradas: estado vazio honesto. |
| G1 "Atualizado há X min" | **feito** | Ranking e jogos. Sem dado ainda: "Sem resultados ainda…", nunca "agora". br2027: hora da classificação em uso. |
| G2 aviso de versão nova | **feito** (cdb/lib/copafem) · **já existia** (br) | Faixa fixa "Nova versão disponível. Toque para atualizar" (≥ 44 px). O br2027 mantém o mecanismo próprio (#246: recarrega sozinho com formulário limpo, avisa com formulário sujo). |
| G5 simulação × real | **parcial** | Os exemplos das prévias já mostram faixa "EXEMPLO". Marca visual dedicada para simulação de placar: fase 2. |
| H1 distribuição dos palpites | **feito** (cdb/lib/copafem) · **n/a** (br) | Depois do prazo de cada jogo; antes, aviso de que aparece depois do fechamento. |
| H2 palpites no card ao vivo | **fase 2** | Depende do card ao vivo com dado real, que as prévias não têm (banco/fonte ao vivo desligados). |
| I1 erro diz o que e onde | **feito** | Erro ao lado do campo, `aria-invalid`, rolagem e foco; o toast continua (os testes existentes contam com ele). No br2027 o `alert()` virou erro no campo. |
| I2 chave conferida com a fonte oficial | **já existia** | Importadores oficiais + gates `*-import-official`. |
| J1 "quantas entradas quiser, US$ 5" | **feito** | Hub e "Como funciona" de cada app. |
| J2 aviso de e-mail com entrada | **feito** | Antes de criar outra: editar a existente (cdb/lib), criar mais uma ou cancelar. |
| J3 como pagar com botões de copiar | **fase 2** | Pagamento não está aberto nas prévias ("paymentNotOpen"); os dados de pagamento de 2027 dependem do organizador. |

## Decisões que dependem do organizador

1. Regra de prorrogação 2027 (D3/D4) — com ela, a nota de mata-mata e a tabela de exemplos ficam definitivas.
2. Reenvio de comprovante (C1): criar o endpoint no servidor (fase de publicação, com banco ligado).
3. Edição pelo participante no copafem2027 e no br2027 (C3).
4. Meios de pagamento 2027 e botões de copiar (J3).

## Verificação

- `node bolao/shared/scripts/test_pool_ux.mjs` (gate `pool-ux-2027`).
- `node bolao/scripts/test_revamp_2027.mjs` (gate `revamp-2027-browser`; `REVAMP_SHOTS_DIR=<pasta>` salva capturas).
- Suítes dos apps 2027 (`*-bracket-browser`, `br2027-hero-boot-loading`) seguem verdes sem mudança de expectativa.
- `npm run test:scoring` e `npm run check`.
