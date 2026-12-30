# Bolão Copa do Brasil - 2027 — CHANGELOG

## v0.5.1-preview — 1ª fase oficial importada (2026-12-29)

- **Dados oficiais:** `data/official/fase-1.json` com os 20 confrontos da 1ª fase, importados da tabela da CBF (`import_official.mjs --phase fase-1 --source cbf-html`). São jogos únicos de 05 a 07/01/2027, com horário e estádio. O primeiro jogo é em 05/01 às 19h30, então a 1ª fase fecha antes de 06/01.
- **Formato 2027 (FATO):** a 1ª fase tem 40 clubes e 20 confrontos, num sorteio eletrônico regionalizado feito em 10/12/2026. O REC 2026 previa 14 confrontos. `phases[fase-1].expectedTies` passou para 20, com a nova fonte `CBF-CDB27`. As demais fases continuam como INFERÊNCIA do REC 2026 e são conferidas quando cada sorteio sair. Pelo noticiário, a 2ª fase deve ter 40 confrontos (20 vencedores mais 60 clubes) e a semifinal terá sorteio próprio.
- **Gate:** as amostras da 1ª fase (`cbf_fase1_*`) foram para 20 confrontos. O teste "o app real não foi tocado" agora compara o `data/official/` versionado, byte a byte, antes e depois dos cenários. Nenhuma regra do importador foi afrouxada.
- **pipeline-health (`bolao/shared/scripts/pipeline_health.mjs` e o teste dele):** um `data/` que contém só `official/` (proveniência de sorteio oficial, sem feed ESPN por contrato: cdb2027 e, depois, lib2027) não é mais tratado como pool ESPN. Qualquer outro conteúdo em `data/` continua sendo descoberto e cobrado (controle negativo conferido).
- Nome do clube como a CBF publica: "Vitória" é o Vitória F.C., de Vitória-ES (id CBF 20081).
- Cache-bust: `node bolao/scripts/cachebust.mjs write --app=cdb2027`.

## v0.5.0-preview — revamp 2027 fase 2 (2026-12-18)

Decisões do organizador de 2026-12-18 (`docs/bolao/REVAMP.md`, "Fase 2"). Classificação: `PLATFORM_SHARED` restrito à temporada 2027 (`pool_ux.js`, `season2027.css`, `bracket_view.js`/`bracket.css`, carregados só pelos apps 2027).

- **D3 placar dos 90 minutos (decisão):** vale só o placar dos 90 minutos (tempo normal com acréscimos), inclusive na final; prorrogação e pênaltis não entram no placar, só decidem quem avança. Regras e nota do mata-mata viraram definitivas; `CONFIG.finalRule.scoreBasis: "90min"` registra a decisão e o `audit_scoring.py` a trava. `finalRule.extraTime` continua PENDENTE (é sobre o regulamento, não o bolão). **Motor inalterado:** `matchPoints` já pontuava o placar gravado pelo operador; nenhum fixture/paridade mudou de expectativa.
- **D4 exemplos:** tabela "Exemplos de pontuação no mata-mata" nas Regras, pontuada pelo próprio `E.matchPoints` + bônus de quem avança do config (sem prorrogação nos exemplos: no regulamento 2026 o empate vai direto aos pênaltis).
- **D1 caminho:** antes de o time existir, a chave e os jogos mostram "Quem passar entre X e Y" (ou "Quem passar no confronto f2-1 (2ª Fase)") em vez de "Vencedor de f1-1".
- **C3:** mantém o assistente por código.
- **C1 reenvio do comprovante:** o formulário agora pede o reenvio ao servidor (RPC `request_receipt_resend`, migração `20261218120000`) — mas só liga com `database.enabled: true`; na prévia continua DESLIGADO, explicando por quê. A resposta na tela é sempre a mesma (não revela se o e-mail tem entrada) e o servidor envia só para o endereço já cadastrado. Nenhum texto de e-mail novo.
- **J3 como pagar:** "Copiar" em cada meio (handles do próprio `js/config.js`, nada inventado) e a linha do Pix. Não há chave Pix pública: o novo campo `PIX` fica vazio e a linha diz para pedir a chave ao organizador. Para publicar uma, só chave ALEATÓRIA fornecida pelo organizador. PIX entrou como opção de meio de pagamento (o servidor já aceitava `pix`).
- G5 (marca de simulação): não se aplica — o app não tem simulador.
- Cache-bust: `node bolao/scripts/cachebust.mjs write --app=cdb2027`.

## v0.4.0-preview — revamp 2027: visual e UX (2026-12-13)

Revamp visual e de UX da temporada 2027 (`docs/bolao/REVAMP.md`). Classificação: `PLATFORM_SHARED`
(novos `bolao/shared/css/season2027.css` e `bolao/shared/js/pool_ux.js`, carregados SÓ pelos quatro
apps 2027 e pelas páginas estáticas `/bolao/` e `/bolao/anteriores/`; os apps de 2026 não os
carregam). Só apresentação: nenhuma pontuação, regra, prazo, dado, banco ou e-mail mudou — os números
exibidos vêm do motor do app, e o "por que X pontos" só aparece quando a soma das parcelas bate com o
total do motor.

- Visual 2027 (`<html class="s27">`): preto/branco com acento verde, alvos de toque ≥ 44 px, campos com
  16 px (sem zoom no iPhone), contraste AA conferido pelo gate `revamp-2027-browser`.
- Selo de status (Em breve / Aberto / Fecha em breve / Fechado / Ao vivo / Encerrado + Prévia) e prazo
  ABSOLUTO em ET com o horário no fuso do aparelho, sempre visível no topo (A1/A2).
- "Como funciona" em 4 passos com o que se palpita e o valor (B1); reenvio do código do comprovante
  mostrado DESLIGADO, explicando que depende do servidor (C1 — fase 2).
- Erros de validação aparecem ao lado do campo, com rolagem até ele e `aria-invalid` (I1); aviso de
  e-mail que já tem entrada antes de criar outra (J2); "Salvo às HH:MM" no comprovante.
- Prêmio ao vivo (pote, 70/20/10 em US$) (F2) e nota de desempate por linha quando há empate (F1).
- "Por que X pontos" por perna e bônus de quem avança (D2); campeão/vice do palpite com estado
  (vivo/eliminado/acertou) e "máximo possível" contando só confrontos já sorteados (E1/E2);
  distribuição dos palpites por jogo depois do prazo (H1); assistente "editar pelo código" (C3);
  "Atualizado há X min" e aviso de versão nova (G1/G2); nota da prorrogação PENDENTE (D3).
- Cache-bust: `node bolao/scripts/cachebust.mjs write --app=cdb2027`.

## v0.3.0-preview — chave em árvore também no celular (2026-12-07)

Pedido do Eduardo: "sim, bracket no celular". Classificação: `PLATFORM_SHARED` (componente
`bolao/shared/bracket/` v1.1, carregado por copafem2027, cdb2027 e lib2027; nenhum app no ar o
carrega). Nada de pontuação, regra, dado ou texto de regra mudou.

- No celular (<= 900px) a chave agora é a ÁRVORE, como no desktop: bloco inicial (1ª → 2ª → 3ª fase; a 5ª fase, de uma coluna só, aparece inteira e sem barra), com conectores, num
  rolador horizontal da própria chave (a página nunca rola para o lado), parando fase a fase
  (`scroll-snap`). Pílulas das fases em cima mostram onde você está (`aria-current`) e levam à fase
  (toque ou setas/Home/End); o nome da fase aparece também em cada cartão.
- Edita na própria árvore: botões de time e campos de placar com 44px, fonte 16px nos campos (sem
  zoom do iOS), nome do time quebra linha em vez de ser cortado.
- A lista por fase (a tela antiga, com abas e "Próxima fase →") continua como alternativa: botão
  "Ver em lista" / "Ver chave" (3 idiomas: `bkt.viewList`, `bkt.viewTree` em `js/i18n.js`).
- Desktop: sem mudança (capturas de 1280px antes/depois idênticas byte a byte).
- Testes: `scripts/test_bracket_browser.mjs`: a asserção "abas por fase, uma fase visível; setas" continua, depois de "Ver em lista"; antes dela entra "árvore por padrão com as 3 fases" + pílulas por teclado. Novos em 320/375/430: fases alcançáveis pela pílula sem rolar a página, controles >= 44px, escolha na árvore propagando 1ª → 2ª → 3ª fase com o placar do painel ainda decidindo, "Ver palpites" somente leitura em árvore (375), zero erro/zero requisição externa.

## Pré-envio dos vencedores: trilha de palpites + autoaudit (2026-12-06) — depende da PR do banco

Pedido do Eduardo depois da auditoria da final do CDB2026, que não conseguiu provar que nenhum
palpite mudou depois do prazo. Novo `scripts/winners_precheck.py`: antes de qualquer e-mail de
vencedores deste app, roda o autoaudit de pontuação (`scripts/audit_scoring.py`) e depois o
auditor público da trilha de palpites (`bolao/shared/scripts/pick_history_audit.py`, que lê
`public.pool_pick_audit('cdb2027')`); qualquer falha RECUSA o envio (`SELF_AUDIT_FAILED` /
`PICK_HISTORY_FAILED`). Não envia nada, não lê PII; o app continua sem remetente. A trilha no
banco é a migração `20261206120000_pools_2027_pick_audit_trail` (merge só com o "pode" do
Eduardo). Classificação: `PLATFORM_SHARED` (mesmo pré-envio nos quatro apps 2027). Pontuação
inalterada.

## v0.2.1-preview — helpers de UI vêm do módulo compartilhado `ui_util.js` (2026-12-06)

Registro atrasado do PR #884 (a entrada esperou o #878, que tinha este arquivo aberto).
Refatoração sem mudança de comportamento: `escapeHtml`, `fmtDay`, `showToast` (3,8 s) e
`downloadBlob` passam a ser apelidos finos de `window.BOLAO_UI` (`bolao/shared/js/ui_util.js`),
carregado antes de `js/app.js`; os pontos de chamada não mudaram. `fmtDateTime` (recebe ms) fica
local. `?v=` reescrito (`cachebust.mjs write --app=cdb2027`). Testes: `bolao/shared/scripts/test_ui_util.mjs` (saídas iguais
às das cópias antigas), guarda de "não publicado", `audit_scoring.py`. Pontuação inalterada.

## Regras: as quatro decisões do Eduardo escritas por extenso (2026-12-06) — só texto

Depois da final do CDB2026 (2026-12-06) o Eduardo teve de decidir ao vivo pontos que o texto das
regras deixava abertos; as decisões valem para todos os bolões. Esta entrada só ESCREVE o que o
código já faz — a pontuação (`js/engine.js`, `scripts/audit_scoring.py`, `js/config.js`) não mudou.
Classificação: `TOURNAMENT_SPECIFIC` (texto). Item `rulesSlot` de `js/i18n.js` (pt-BR, es, en-US):

1. semifinal e final: o placar vale pela VAGA, mesmo com os times do palpite errados;
2. os 5 pontos de classificado/quem avança valem pelo TIME (só quem escolheu exatamente o time
   que avançou);
3. na final, quem acertou o campeão ganha também os 5 de classificado, somados aos bônus de
   campeão e de vice;
4. vice = o time previsto perdendo a final, pelo time;

com um exemplo curto. Conferido contra o motor (`js/engine.js`) e o autoaudit Python: os dois já
implementam exatamente essas quatro regras. Propagação: cdb2027 e lib2027 (mesma regra, mesmo
código); copafem2027 NÃO (o motor de lá conta o classificado pelo LADO — divergência reportada ao
Eduardo, texto em PR separada, não mesclada); br2027 não tem mata-mata.

## v0.2.0-preview — pronto para RECEBER os sorteios e horários oficiais da CBF, fase a fase (2026-12-03)

Pedido do Eduardo (2026-12-03): "Como temos tempo ainda é possível sim que as tabelas não existam
mas já deixe o framework pronto para receber quando sair." A página da CBF da Copa do Brasil 2027
existe sem competição; REC 2027, sorteios e horários: DESCONHECIDOS. Classificação:
`TOURNAMENT_SPECIFIC` + `DATA_ONLY` (nenhum outro app tocado; runtime inalterado — só um comentário
em `js/data.js`).

- **Contrato de dados** `docs/DATA_INTAKE.md` (`cdb2027.official.v1` + o formato real da página da
  CBF): sorteio por fase, horários por perna, sedes, prazos; clubes = nomes da CBF (sem catálogo).
- **Importador** `scripts/import_official.mjs --phase <fase> --source official|cbf-html|cbf-json`:
  `cbf-html` lê a página da CBF salva no formato REAL (blocos `__next_f`, `"data":[{"id_jogo",
  "grupo", "rodada", "mandante", "visitante", "local", "data", "hora"}]`, visto na CDB 2026 em
  03/12/2026). Valida com o PRÓPRIO motor (`registerDraw`, a função do admin) e ainda: forma da fase
  (jogo único = uma perna; ida e volta = duas, com o mando invertido; final única nunca ida/volta —
  R1), `expectedTies` do REC 2026 (`--allow-count-change` se o REC 2027 mudar), kickoff com fuso e
  perto das datas oficiais. Prazo só antecipa (R3) via `cutoffAt`. Grava `data/official/<fase>.json`
  e imprime as linhas que o admin aceita. `--dry-run` padrão (R11), `--apply` idempotente.
- **Gate** `scripts/test_import_official.mjs` (17 casos; amostras sintéticas no formato real da CBF e
  no contrato, mais fontes malformadas), em `verify.mjs` (`cdb2027-import-official`), `npm test` e
  `gate_registry.json` (só acréscimos).
- `siteVersion` v0.2.0-preview; cache-bust regravado. Continua prévia local e inerte.

## v0.1.0-preview — app completo, NÃO PUBLICADO e INERTE (2026-12-03)

Decisões do Eduardo (2026-12-03): "mesmas regras de 2026 ... para todas competições" e "toda,
completa, para todas competições completas em 2027". Este app cobre a Copa do Brasil 2027 inteira,
da 1ª fase à final, com os palpites do mata-mata em CHAVE (`bolao/shared/bracket/`).

**Inerte:** `noindex`; CSP `connect-src 'self'`; sem Supabase/EmailJS na página;
`database.enabled:false`, `emailjs.enabled:false`; nada linka para o app; nenhum workflow e nada
em `supabase/`; dados só no `localStorage` (`bolao_cdb2027_preview_state`). Guardado por
`scripts/test_unpublished_guard.mjs`. Não altera copa2026, br2026 nem cdb2026 (nenhum deles carrega
arquivo deste app; `cachebust.mjs` só ganhou a entrada `APP_SHARED_FILES.cdb2027`, fora de `APPS`).

### Base e motor

Motor puro em `js/engine.js` (Node + navegador), herdado do CDB2026 (`bolao/cdb2026/js/app.js`):
fases dinâmicas, confrontos cadastrados pelo operador depois de cada sorteio (nenhum confronto no
código), prazo por fase (`effectivePhaseCutoffMs` v3.156: kickoff − 1h, manual mais cedo prevalece,
o kickoff nunca adia), ciclo de vida da fase (aguardando sorteio / sorteada sem data = FECHADA /
aberta / encerrada), pontuação `rules-2026-07-13` e rateio `sumPositions`. A UI (`js/app.js`)
segue o shell do copafem2027 / golden master copa2026.

### Pontuação (transcrição de 2026, conferida contra `bolao/cdb2026/js/config.js` pelo audit)

Por perna, mutuamente exclusivo: placar exato 10 / resultado 5 / gols de um lado 1. Por confronto:
classificado certo 5 (pelo TIME previsto, CDB2026 #440). Campeão 30, vice 20. Desempate: total →
campeão → vice → placares exatos; empate = mesma posição. Prêmio 70/20/10 entre PAGAS, US$ 5;
empatados dividem a soma das posições que ocupam. Placar por VAGA (id do confronto + perna, "o
placar migra por vaga"); o time previsto vem do snapshot `teamA/teamB` gravado no palpite.

### Jogo único de primeira classe (lição R1)

`tie.shape ∈ {single, two_leg}` sai SEMPRE da fase (`data.js`), nunca do operador. `registerDraw`
cria `legs.single` para jogo único; `saveLeg` recusa perna fora da forma; `lockTie` recusa lado
que contradiz placar/pênaltis. Toda leitura de perna — pontuação, prazo, pódio, Jogos, admin,
"Ver palpites", comprovante e o plano de e-mails — passa por `readLegs(tie)`; a auditoria Python
tem a transcrição independente `read_legs`. Os dois leitores aceitam também a forma legada de
produção do CDB2026 (`first` com placar + `second` fantasma) e pontuam igual (fixture).
`scripts/test_full_flow.mjs`: fluxo inteiro com a forma de produção — jogo único na 1ª fase
(empate nos pênaltis, alimentando a 2ª fase pela chave) e a final única criada sem kickoff,
aberta por prazo manual, kickoff gravado depois (R2/R3) — conferido contra a auditoria Python
sobre o MESMO estado.

### Formato das fases (pesquisado; fontes em `js/data.js`)

REC 2026 da CBF (FATO para 2026; INFERÊNCIA para 2027, REC 2027 não publicado): 1ª–4ª fase e final
em jogo único, empate direto aos pênaltis (Art. 12 e 22 I) — **a regra antiga "o visitante/melhor
ranqueado avança com empate" NÃO vale desde 2026**; ela fica só como opção de dado
(`drawRule: "advantage"`, entendida pelo motor e pela auditoria) caso o REC 2027 a traga de volta.
5ª fase à semifinal em ida e volta: agregado, sem gol fora, depois pênaltis (Art. 22 II).
Caminho fixo (Opção A do plano §3.3): o sorteio da 2ª fase fixa 3ª e 4ª (Art. 14–16; a 1ª é
pareada pelo ranking e em 2026 o sorteio foi antes dela) → bloco "inicial" abre de uma vez; 5ª
fase e oitavas têm sorteio próprio; o sorteio das quartas fixa semifinal e final (Art. 19–20) →
bloco "caminho-final" abre de uma vez. Cada FASE fecha no seu prazo. Datas: calendário CBF 2027
(plano §1.2). Conflito registrado: 126 clubes (REC 2026) × 128 (notícia do calendário 2027).

### Inscrição tardia (espelho do CDB2026)

Uma entrada nova pode ser criada enquanto houver fase com palpites abertos; ela palpita só fases
abertas e as fases já fechadas valem 0 (sem retroativo, sem proporcional, mesma taxa). Palpites de
fases fechadas nunca mudam ao salvar de novo. O roster congela quando o sorteio das QUARTAS é
cadastrado — o mesmo ponto em que o CDB2026 congelou (`entryRosterFrozen`, 2026-08-07).
**PENDENTE de confirmação do Eduardo** (`rules.entryRosterFreezeAtPhase`).

### PENDENTE (não inventado)

- Final única: prorrogação × pênaltis em 2027 (`finalRule.extraTime: "PENDENTE"`; em 2026 foi
  direto aos pênaltis). O motor pontua o placar gravado; se houver prorrogação, falta decidir se o
  placar do bolão é o de 90 ou 120 minutos.
- Ponto de congelamento do roster (acima).

### Sorteio que decide posição (decidido)

Decisão do Eduardo (2026-12-03, `docs/bolao/2027_PLAN.md` §0, PR #844): quando um sorteio decidir
uma posição, o bolão segue a classificação OFICIAL do organizador (CBF). Gravado em
`drawDecidedPositionRule: "OFFICIAL_CLASSIFICATION"` e na aba Regras. Na prática o motor já usa o
classificado oficial travado pelo operador (`lockTie`), então nada no cálculo muda.

### Gates (registrados em `scripts/verify.mjs`, `package.json` e `gate_registry.json`)

`audit_scoring.py` (Python independente: config = 2026 e = cdb2026, estrutura, leitor de pernas,
pontos por perna, fixture do fluxo inteiro), `test_scoring_parity.mjs` (JS no mesmo fixture),
`test_engine.mjs`, `test_full_flow.mjs`, `test_unpublished_guard.mjs`,
`test_bracket_browser.mjs` (Playwright, desktop 1366 e mobile 390).
