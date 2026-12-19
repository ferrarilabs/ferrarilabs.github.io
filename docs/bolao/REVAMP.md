# Revamp dos bolões 2027 — o que foi feito, o que fica para a fase 2 e por quê

Data: 2026-12-13 (fase 1, PR #950) e 2026-12-18 (fase 2, decisões do organizador). Ponto de retorno da fase 1: tag `bolao-pre-revamp` (c854841b).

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
| C1 reenviar comprovante | **feito (servidor + UI), desligado** | Fase 2: RPC `request_receipt_resend` (migração `20261218120000_pool2027_receipt_resend_request`) — envia SÓ para o e-mail já cadastrado na entrada, resposta idêntica exista ou não a entrada, limites por entrada e por solicitante, allowlist VAZIA. A UI chama a RPC só com `database.enabled: true`; nas prévias o botão continua DESLIGADO, explicando por quê. Falta (ativação): o consumidor que entrega o e-mail com o modelo de comprovante EXISTENTE e a migração de ativação por pool (`docs/bolao/2027_DB_MIGRATIONS.md`). |
| C2 mesmo termo no e-mail | **n/a aqui** | E-mail fora do escopo deste revamp. |
| C3 assistente de edição | **feito** | Decisão de 2026-12-18: cdb2027 e lib2027 mantêm o assistente em passos (código → carregar → editar → salvar). copafem2027 e br2027: edição SÓ pelo organizador — sem fluxo de edição pelo participante; nota curta no formulário ("as correções são feitas só pelo organizador"). |
| D1 nome do time, nunca slot | **feito** | Fase 2: antes de o time existir, a chave e a lista de jogos mostram o caminho em linguagem natural — "Quem passar entre Brasil e Japão" (times do jogo de origem conhecidos), "Quem passar entre 1º A e 2º B" ou "Quem perder o jogo M61 (Semifinais)" — no lugar de "Vencedora M49" (`bracket_view.js` `placeholder()`, opção `seedShort`; cdb/lib/copafem). |
| D2 por que X pontos | **feito** (cdb/lib/copafem) · **n/a** (br) | Linhas "10: placar exato", "+5: resultado certo"… geradas do detalhe do motor; se a soma das linhas não bater com o total do motor, mostra só o total (nunca uma explicação errada). |
| D3 nota de mata-mata | **feito, definitivo** | Decisão de 2026-12-18: só o placar dos 90 minutos (tempo normal com acréscimos); prorrogação e pênaltis não entram no placar, só decidem quem passa. `koNote("90")` nos três apps de mata-mata; regras de cada app reescritas (o copafem2027 dizia "90 minutos + prorrogação"). Motores inalterados (pontuam o placar gravado); o leitor ESPN do lib2027 deixou de devolver o placar de 120 min. |
| D4 tabela de exemplos nas regras | **feito** | Fase 2: "Exemplos de pontuação no mata-mata" nas Regras (cdb/lib/copafem). Os casos ficam em `pool_ux.js` (`KO_CASES`), os pontos vêm do MOTOR de cada app e a explicação de `pointsWhy()` — se as linhas não somarem o total do motor, aparece só o total. O gate `revamp-2027-browser` confere os pontos esperados de cada caso. |
| D5 "o que você vai palpitar" | **feito** | Quadro "Como funciona" no topo do formulário de cada app 2027, com o que se palpita e o valor. |
| E1 campeão/vice em jogo | **feito** (cdb/lib/copafem) · **n/a** (br) | "Seu campeão: X · Seu vice: Y" com vivo / eliminado / acertou. |
| E2 máximo possível / em jogo | **parcial** | copafem: teto de todos os jogos restantes. cdb/lib: só confrontos JÁ sorteados (fases futuras ainda não têm confronto) — o rótulo diz "em jogo" sobre o que existe. |
| F1 critério de desempate | **feito** | Nota por linha empatada em pontos, com a cascata do motor de cada app (br: SA6 → G4 → Z4; cdb/lib: campeão → vice → exatos; copafem: exatos → oitavas → campeão → vice). |
| F2 prêmio ao vivo | **feito** | Pote das entradas pagas, 70/20/10 em US$, nº de entradas pagas/total. Sem entradas: estado vazio honesto. |
| G1 "Atualizado há X min" | **feito** | Ranking e jogos. Sem dado ainda: "Sem resultados ainda…", nunca "agora". br2027: hora da classificação em uso. |
| G2 aviso de versão nova | **feito** (cdb/lib/copafem) · **já existia** (br) | Faixa fixa "Nova versão disponível. Toque para atualizar" (≥ 44 px). O br2027 mantém o mecanismo próprio (#246: recarrega sozinho com formulário limpo, avisa com formulário sujo). |
| G5 simulação × real | **feito** | Exemplos: faixa "EXEMPLO" (fase 1). Fase 2: depois de "Simular", faixa "Simulação" sobre os placares até salvar (copafem2027 grupos e mata-mata; lib2027). cdb2027 e br2027 não têm simulador. |
| H1 distribuição dos palpites | **feito** (cdb/lib/copafem) · **n/a** (br) | Depois do prazo de cada jogo; antes, aviso de que aparece depois do fechamento. |
| H2 palpites no card ao vivo | **fase 2** | Depende do card ao vivo com dado real, que as prévias não têm (banco/fonte ao vivo desligados). |
| I1 erro diz o que e onde | **feito** | Erro ao lado do campo, `aria-invalid`, rolagem e foco; o toast continua (os testes existentes contam com ele). No br2027 o `alert()` virou erro no campo. |
| I2 chave conferida com a fonte oficial | **já existia** | Importadores oficiais + gates `*-import-official`. |
| J1 "quantas entradas quiser, US$ 5" | **feito** | Hub e "Como funciona" de cada app. |
| J2 aviso de e-mail com entrada | **feito** | Antes de criar outra: editar a existente (cdb/lib), criar mais uma ou cancelar. |
| J3 como pagar com botões de copiar | **feito** | Fase 2 (meios decididos: Zelle, Venmo, CashApp e Pix): "Copiar" em cada handle do `js/config.js` de cada app. Pix: NÃO há chave pública — campo `PIX` vazio e a linha diz para pedir a chave ao organizador; para publicar, só chave aleatória fornecida por ele (nunca CPF). Nas prévias segue o aviso "não pague nada por enquanto". |

## Decisões do organizador (2026-12-18) — fase 2

1. **Mata-mata 2027 (D3/D4):** só o placar dos 90 minutos (tempo normal com acréscimos) conta;
   prorrogação e pênaltis não entram na pontuação. Registrado em `finalRule.scoreBasis` (cdb2027),
   `rules.singleMatchScoreBasis` (lib2027) e `rules.knockoutScoreBasis` (copafem2027), travados pelos
   `audit_scoring.py`.
2. **Reenvio de comprovante (C1):** o próprio participante pode pedir. Servidor construído e
   DESLIGADO (allowlist vazia); a UI só chama com o banco ligado.
3. **Edição (C3):** copafem2027 e br2027 só pelo organizador; cdb2027 e lib2027 com assistente por código.
4. **Pagamento (J3):** Zelle, Venmo, CashApp e Pix, com botão de copiar.

## Ainda depende do organizador

- **Chave Pix:** fornecer uma chave ALEATÓRIA para o campo `PIX` dos apps (ou manter "peça ao organizador").
- **C1, ativação:** o consumidor que entrega o comprovante (com o modelo de e-mail EXISTENTE, sem texto
  novo) e a migração de ativação por pool entram com a publicação de cada app.
- **H2** continua fase 3 (precisa de dado ao vivo real).

## Verificação

- `node bolao/shared/scripts/test_pool_ux.mjs` (gate `pool-ux-2027`).
- `node bolao/scripts/test_revamp_2027.mjs` (gate `revamp-2027-browser`; `REVAMP_SHOTS_DIR=<pasta>` salva capturas).
- Suítes dos apps 2027 (`*-bracket-browser`, `br2027-hero-boot-loading`) seguem verdes sem mudança de expectativa.
- `npm run test:scoring` e `npm run check`.
