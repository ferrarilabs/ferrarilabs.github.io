# CHANGELOG — Ferrari Lotteries (Powerball / Mega Millions)

Este arquivo não existia até 2026-08-13. As entradas anteriores a essa data estão nas mensagens
de commit e em `docs/bolao/loterias/`; daqui para frente o histórico do app mora aqui, como nos
outros três bolões.

---

## 2027-01-01 (noite) — Provedor de e-mail escolhível (etapa 1 da saída do EmailJS)

Pedido do organizador: estudar e trocar o EmailJS (plano pago) pelo melhor caminho gratuito para o
nosso volume. Escolha: Resend, num subdomínio só do bolão (`docs/bolao/loterias/EMAIL_PROVIDER.md`).
Esta etapa só cria a escolha: `bolao/shared/scripts/email_transport.py` (Python) e o mesmo seletor em
`email/send.mjs` (bilhetes), por `BOLAO_EMAIL_PROVIDER`. Sem a variável tudo continua no EmailJS com
o corpo byte a byte de antes; nenhum workflow mudou, então nenhum envio muda. Valor desconhecido ou
Resend sem chave falha em vez de cair para o outro provedor. Testes novos `email-transport` e
`send-provider-node`; a sentinela de verificação passa a barrar também a Resend.

## 2027-01-01 — Resultado da Mega da Virada (concurso 3100)

Dezenas 05 15 35 49 54 59, gravadas pelo organizador a partir do espelho da API da Caixa (o g1 não
foi achado pelo índice; o organizador autorizou gravar com o espelho). Rateio: sena R$ 129.299.651,00
(7 ganhadores), quina R$ 20.358,90, quadra R$ 408,78. O melhor dos nossos 200 jogos fez 3 acertos:
nenhum prêmio. Caixa em reais: R$ 1.200,00 − R$ 1.200,00 = R$ 0,00.

Com o resultado real no `data.js`, cinco testes que liam a Virada de produção como "ainda sem
resultado" quebraram. Corrigidos sem afrouxar nada: os fixtures de `test_virada_result.py`,
`test_open_next_draw_special.py` e o estado `viradaAberta` de `test_loterias_page.mjs` zeram o
resultado real na cópia (como já faziam com bilhetes e `financeBRL`), e `audit_draw_model_tests.mjs`
passa a conferir a forma do resultado da Mega-Sena (6 dezenas distintas de 1 a 60, sem bola
especial) em vez de exigir 5 bolas brancas + especial de todo sorteio.

## 2026-12-31 (noite) — Participantes antes dos bilhetes

Pedido do organizador ("bota os participantes antes dos jogos para ficar mais fácil de visualizar, é
assim a skin dos outros"). `ordenaSecoes()` passa a pôr "Participantes" antes de "Bilhetes" em todos
os sorteios (antes e depois do resultado), e o `index.html` segue a mesma ordem. O resultado continua
subindo para o topo quando o sorteio tem números. Teste novo em `test_loterias_page.mjs`:
participantes antes dos jogos em todos os estados e larguras. cache-bust da página: `?v=0561ea9c`.

## 2026-12-31 (noite) — Mega da Virada: prêmio estimado por pessoa, em reais e sem impostos

Pedido do organizador ("bota o estimado do prêmio de cada um sem incluir impostos", "igual nos
outros"). A simulação dos sorteios americanos (`#lotSimulacao`) continua escondida na Mega-Sena,
porque calcula impostos e opções de recebimento dos EUA. Entra um bloco próprio,
`#lotSimulacaoBRL` (`renderSimulacaoBRL()` em `js/app.js`): prêmio estimado da sena ÷ cotas ×
cotas de cada pessoa, bruto, com aviso de que supõe o bolão como único ganhador e não desconta
imposto. Aparece só em sorteio em reais, com jackpot publicado, com participantes e antes do
resultado; depois do resultado vale o rateio oficial. No celular a coluna "Parte do bolão" sai e,
até 400px, os centavos também, para o valor caber sem rolar. Testes novos em
`test_loterias_page.mjs` (visível na Virada aberta, valores = jackpot ÷ cotas × cotas, cabe em
320/390/1280px, some depois do resultado, nunca aparece nos sorteios americanos). Só o app de
loterias tem simulação de prêmio; nada a propagar. cache-bust da página: `?v=bd76b34b`.

## 2026-12-31 (tarde) — Mega da Virada: nota de esclarecimento e comprovantes da Caixa

Dados apenas. `sharedTickets.observacao` (texto aprovado pelo organizador, no topo do e-mail dos
bilhetes) explica a conta inteira: 21 cotas convertidas pela mesma cotação, as duas compras, os
R$ 6,28 pagos pelo organizador sem mudar a divisão e a sobra zero. `sharedTickets.proofUrl` aponta
para `tickets/2027-01-01-v2/comprovantes-caixa.pdf`, o detalhamento das duas compras na Caixa,
juntado num PDF só, sem metadados do navegador; as 22 páginas foram conferidas e não têm dado
pessoal. O código de verificação dos bilhetes v2 não muda. Nenhum e-mail foi enviado.

## 2026-12-31 — Mega da Virada: segunda compra (43 apostas), 200 jogos e publicação v2

Dados apenas (`js/data.js`, sorteio `2027-01-01`). A segunda compra pelo app da Caixa (31/12, 11:01,
43 apostas simples de R$ 6,00 = R$ 258,00, jogos 158 a 200) entra como a série "Compra 2". Os
números foram transcritos do detalhamento da compra e conferidos: 200 apostas distintas no total,
6 números distintos de 1 a 60 cada, concurso 3100. Com 21 cotas, `financeBRL.reaisDisponiveis` =
21 × US$ 10 × 5,6844 = R$ 1.193,72 + R$ 6,28 do fundo próprio do organizador (decisão dele em 31/12)
= R$ 1.200,00; `valorApostas` = R$ 1.200,00 e `sobra` = R$ 0,00. `finance.valorUtilizado` = US$ 210.
Evidência pública da publicação v2 em `tickets/2027-01-01-v2/`. O comando de leitura pública do
banco em `docs/OPERADOR_PAGAMENTOS.md` passa a procurar a chave `sb_publishable_` atual. Nenhum
e-mail foi enviado.

---

## 2026-12-30 (noite) — Mega da Virada: 20 cotas e evidência pública da publicação v1

Entrou mais uma cota paga por Pix em reais, e o banco e o `data.js` passaram a ter 20 cotas.
`financeBRL.reaisDisponiveis` = 20 × US$ 10 × 5,6844 = R$ 1.136,88, `sobra` = R$ 194,88 e
`finance.valorUtilizado` = US$ 200. Os arquivos públicos da publicação v1 dos bilhetes ficam em
`tickets/2027-01-01-v1/` (`manifest.json`, `tickets.csv`, `tickets.pdf`) e foram gerados pelo dry-run
de `send_ticket_publication_real.mjs`. O workflow do e-mail exige que eles existam antes de
simular ou enviar. Nenhum e-mail foi enviado.

---

## 2026-12-30 — Mega da Virada: primeira compra (157 apostas) e `financeBRL`

Dados apenas (`js/data.js`, sorteio `2027-01-01`). A primeira compra pelo app da Caixa (30/12, 17:46,
157 apostas simples de R$ 6,00 = R$ 942,00) entra em `sharedTickets.series`, uma série por compra.
Os números foram transcritos do detalhamento da compra e conferidos: 157 apostas distintas, 6
números distintos de 1 a 60 cada, concurso 3100. O site da Caixa limitou a compra no dia, então o
restante entra numa segunda série depois da próxima compra.

`financeBRL` usa a cotação da transferência de 30/12 (5,6844), que o organizador decidiu aplicar a
todas as cotas. `reaisDisponiveis` = 19 cotas × US$ 10 × 5,6844 = R$ 1.080,04, e `sobra` é o que
ainda falta gastar. `finance.valorUtilizado` = US$ 190, porque o dólar inteiro vira reais.
`validateMegaSenaReais` e a reconciliação em dólar fecham ao centavo.

---

## 2026-12-20 — Cotas múltiplas: o escritor gravava sempre `cotas = 1`

**Defeito (muda dinheiro).** `operator_open_draw.py` criava toda participação com `cotas: 1` e
nenhuma contribuição seguinte mudava isso. Quem pagou várias cotas de uma vez ficava no banco com
cotas 1 e o valor cheio (RPC `lottery_public_open_draws`: cotas 1.0 / valor 30.0), e a divisão da
Virada (`megasena_virada.divisao_por_cota`, `send_virada_result_email.py`) divide por cotas. Caso
real: Amanda Quaresma, US$30 por Venmo em 19/12/2026, 3 cotas confirmadas pelo organizador, no
sorteio de 2027-01-01. Os outros 10 participantes desse sorteio têm 1 cota / US$10.

- **Preço da cota com fonte única**: `config/lottery_policy.json` → `cota.priceCents` (1000).
- **Escritor** (`operator_payments.py`, `operator_open_draw.py`, `powerball_payment_writer.py`):
  contribuição de N × preço vale N cotas; a participação nova já nasce com N; contribuição nova numa
  participação existente sobe as cotas em N (PATCH só de `cotas`, com guarda otimista). Valor que
  não é múltiplo inteiro é RECUSADO, nunca arredondado. Participação incoerente (cotas × preço ≠
  líquido) reprova antes de qualquer escrita. Reexecutar não sobe cotas de novo; se a execução
  anterior caiu entre gravar o dinheiro e subir as cotas, a reexecução completa. Ajuste e reversão
  continuam sem mexer em cotas. 1 cota / US$10 continua exatamente como antes.
- **Histórico intacto**: nada já gravado é reescrito. O manifesto de 05/12 ganhou `"cotas": 1` na
  entrada do organizador (US$25 = 1 cota + US$15 de complemento, decisão já registrada no próprio
  manifesto); o banco já tem esse valor. `cotas` só pode ser declarado no manifesto revisado em PR,
  nunca pelo `add_contribution` do workflow.
- **Correção da Amanda** (`scripts/operator_correct_cotas.py` +
  `operations/corrections/2027-01-01-amanda-quaresma-cotas.json`): nova operação `correct_cotas` no
  `powerball_record_payment.yml`, `apply=false` por padrão. Só grava se a participação estiver com
  cotas 1 e líquido 30.00; muda só `cotas` (1 → 3); idempotente. **Não foi executada.**
- Testes: `test_operator_payments.py` e `test_operator_open_draw.py` (cotas), novo
  `test_operator_correct_cotas.py` (gate `powerball-operator-correct-cotas`), e a divisão da Virada
  com 10 × 1 cota + Amanda com 3 = 13 cotas em `test_virada_result.py`.
- Fora do escopo, registrado: `void_payment`/`correct_payment` não ajustam cotas; depois de uma
  reversão a participação fica incoerente e o escritor recusa contribuição nova até uma correção.

## 2026-12-13 — Mega da Virada, parte 3: bilhetes, resultado, caixa em reais e e-mail de resultado

Tudo pronto ANTES da compra (prazo 29/12; sorteio 01/01/2027 11h de Brasília, concurso 3100).
Nenhum e-mail foi enviado e nenhum workflow foi disparado.

- **Bilhetes (página e e-mail)**: aposta da Mega-Sena tem 6 a 20 números de 1 a 60 e nenhuma bola
  especial. `email/payload.mjs` lê a aposta sem "— PB/MB"; o manifesto da Virada não tem `special` e
  traz `currency: "BRL"`; o CSV tem `betSize` e `costBRL` (C(n,6) × R$ 6,00). `validate.mjs` confere
  a compra em reais contra `financeBRL` (valor das apostas = soma de C(n,6) × aposta simples = soma
  dos seriais; disponível − apostas = sobra, ao centavo) e bloqueia sem `financeBRL`. `render.mjs` e
  `pdf.mjs`: "Mega da Virada" em verde, bolas em linhas de no máximo 6 (cabe em 320px), "Aposta de N
  números", compra em reais separada das cotas em dólar, prêmio "mais de R$ 1 bilhão". Powerball e
  Mega Millions: manifesto, hash e CSV iguais aos de antes (teste).
  Página: rótulo "N números" nas apostas com mais de 6; o serial mostra "N apostas · R$ total" (não
  uma média por jogo); "aposta simples (6 números) R$ 6"; resultado da Virada diz "Registrado em … ·
  conferido em duas fontes públicas independentes" (ou "informado pelo organizador"), nunca
  "automaticamente". Teste novo da página: Virada comprada com apostas de 6, 7, 15 e 20 números em
  320/390/1280, sem vazamento.
- **Resultado** (`scripts/register_virada_result.py`, `scripts/megasena_virada.py`): grava só com o
  espelho público da API da Caixa e a matéria do g1 concordando nas dezenas e no rateio das faixas
  premiadas, ou com os valores colados pelo organizador (e recusa se uma fonte disser outra coisa).
  Recusa antes do sorteio, sem bilhetes, com motores de prêmio divergentes (Python × `prizeForTicket`
  da página) ou com resultado já diferente gravado. Ensaio por padrão; `--gravar` escreve só o
  `result: null` da Virada e relê o data.js. Workflow manual `loterias_virada_resultado.yml`.
  O portão 0 de `fetch_and_send_results.py`/`should_kick_result_email.py` não muda.
- **Caixa em reais** (`settle_draw.py` → `liquida_virada`): a Virada fica fora da corrente de crédito
  em dólar (recusa `previousDrawId` ou crédito anterior). No livro em dólar a arrecadação entra e sai
  inteira para reais (saldo zero); `config/lottery_ledger_brl.jsonl` recebe os reais disponíveis, a
  compra, o prêmio bruto do rateio oficial e o IR retido se informado. Divisão por cota em centavos,
  com o resto separado. Nada é convertido para dólar (`--simular-ptax` só mostra).
- **E-mail de resultado** (`scripts/send_virada_result_email.py`, workflow manual
  `loterias_virada_result_email.yml`): `--dry-run` (prévia em arquivo, nenhum contato), `--preview`
  (só para o organizador) e `--apply --aprovado <código>` (exige caixa liquidado e todos os contatos;
  exatamente uma vez pela ponte m8m9).
- Testes novos: `test_virada_ticket_email.mjs`, `test_virada_result.py`,
  `test_virada_result_email.py` (registrados no `verify.mjs`).
- cache-bust da página: `?v=f845c67f`.

## 2026-12-10 — Assunto do convite/lembretes sem "/" (chegava como "&#x2F;")

O convite da Mega da Virada (2026-12-09, 30 destinatários) chegou com o assunto "Pagamento até
29&#x2F;12": o template do EmailJS passa o assunto por `{{chaves duplas}}`, que escapam HTML. Defeito
já conhecido e tratado nos outros e-mails (`subjectSafeDate()` em `email/render.mjs`,
`_fmt_date_range_subject()` no BR2026), mas não em `send_announcement.py`.

- Assunto de todas as ondas usa "29.12". Só o assunto mudou; o corpo aprovado é o mesmo.
  `TEXTOS_APROVADOS` atualizado (pedido do organizador: "tem que ajustar essas coisas cosmeticas antes
  de sair qualquer coisa").
- Portão novo: assunto com `/ & < > " ' ` =` não sai (`SUBJECT_UNSAFE`, rc 8), e o dry-run também
  acusa. Testes: todo assunto é seguro; o assunto real do defeito ("29/12") é recusado sem chamar o
  provedor.
- O convite não é reenviado: a chave do outbox é por pessoa, não por texto.

## 2026-12-09 — QA da página com a Virada no ar

QA ao vivo depois da abertura (#938) achou dois defeitos:
- a nota "Resultado e prêmio são conferidos automaticamente na fonte oficial — sem digitação
  manual" era falsa para a Virada (a Caixa bloqueia acesso dos EUA). O jogo agora pode trazer a
  própria nota (`resultNote`); a da Mega-Sena diz que o resultado é conferido em fontes públicas
  independentes e que o prêmio segue o rateio oficial da Caixa.
- no celular (375px e 320px) a coluna Prêmio do histórico ficava cortada: "aguardando" da Virada
  alargou a tabela. Agora "a sortear" (quebra em duas linhas), espaçamento lateral de 4px até 400px
  (o seletor de `tbody th` perdia na especificidade) e prêmio em reais compacto no histórico
  ("R$ 25,2 mil"). Dólar inalterado.
- `test_loterias_page.mjs`: o histórico tem de caber no bloco em 320/390/1280 em todos os estados, e
  a Virada não pode dizer "sem digitação manual".
- cache-bust da página: `?v=fc793f8d`.

## 2026-12-09 — Mega da Virada fora da corrente de crédito (correção da abertura)

A publicação automática da abertura (PR #936) reprovou no `powerball-draw-model`: o bloco da Virada
saiu com `previousDrawId: "2026-12-08"` e crédito 0, e o portão cobrou crédito = prêmio + guardado
do anterior (US$36). Isso contraria a decisão do organizador ("nao use o credito de $36") e faria
`settle_draw.py` recusar (ou lançar CARRYOVER) na liquidação da Virada.

- `open_next_draw.py`: evento especial sai com `previousDrawId: null` (fora da corrente). O próximo
  jogo americano continua herdando do último americano (inalterado).
- `audit_draw_model_tests.mjs`: novo teste "evento especial não entra na corrente de crédito"; a
  data de um sorteio de Mega-Sena tem de ser exatamente um `drawAtLocal` declarado em
  `lottery_policy.json` (antes o teste quebrava com `gameType` sem calendário).
- `test_result_pipeline.mjs`, `test_open_next_draw_special.py`, `test_loterias_page.mjs`: exigem
  `previousDrawId` nulo no evento especial. Mutações (data trocada, anterior reposto) reprovam.

## 2026-12-09 — Mega da Virada: abertura, convite e lembretes (parte 2)

Decisões do organizador em 2026-12-09:
- prazo de pagamento 29/12/2026 às 23h59 de Nova York;
- ele transfere o dinheiro (Nubank US → Nubank BR, sem taxas) e compra pelo app da Caixa com VPN
  do Brasil;
- **dinheiro em reais separado:** compra, prêmio e sobra da Mega da Virada vão para um livro em
  reais próprio (`config/lottery_ledger_brl.jsonl`, `lottery_core.LEDGER_BRL`), nunca para o livro
  em dólar. Só vira dólar se o grupo decidir, pela PTAX de venda do dia do Banco Central
  (`lottery_sources.ptax_do_dia`; a API responde fora do Brasil; dia sem PTAX levanta em vez de
  usar outro dia);
- Pix aceito para quem está no Brasil: US$10 por cota em reais, pelo dólar comercial do dia e da
  hora do pagamento. A chave Pix (CPF do organizador) fica no segredo `LOTERIAS_PIX_KEY`, nunca no
  repositório nem no log;
- se a compra não puder ser feita, a cota é devolvida;
- impostos sem simulação: a Caixa retém o IR na fonte e cada um cuida do seu lado.

**Abertura:**
- `open_next_draw.py` aceita `--game megasena`, com data explícita e horário de Brasília, e
  `--jackpot-minimo`: a Caixa só divulgou "mais de R$ 1 bilhão", e a página mostra "Mais de
  R$ 1 bi".
- O bloco do sorteio NÃO vai nesta PR: como nas outras aberturas, a PR leva o manifesto, e o
  workflow `powerball_open_draw.yml` grava o banco e publica o bloco (gerado por
  `open_next_draw.py` com procedência do jackpot e prazo) junto com os participantes, a projeção e o
  pin, numa PR automática.
- Sorteio `2027-01-01` aberto com a cota do organizador e SEM crédito: os US$36 do sorteio de 08/12 ficam guardados para o próximo bolão americano (decisão do organizador, 2026-12-09). `open_next_draw.py` passa a tirar o crédito (e o `previousDrawId`) do último sorteio AMERICANO, para a Virada não engolir esse saldo.
- Manifesto em `operations/2027-01-01.json`. O jackpot não vai ao banco: a coluna não tem moeda.

**Guardas contra falha recorrente**, porque nenhum desses caminhos tem fonte americana para a
Mega-Sena:
- `refresh_jackpot.py` daria DRAW_ID_MISMATCH a cada 6h;
- `should_kick_result_email.py` acionaria o workflow de resultado;
- `fetch_and_send_results.py` perguntaria ao NY Open Data.

Agora os três pulam jogos sem fonte automática, com o status `MANUAL_RESULT` /
`JOGO_SEM_FONTE_AUTOMATICA`, em vez de terminar em erro.

**Convite e lembretes** (`send_announcement.py` + workflow manual `loterias_announcement_email.yml`):
- **Destinatários:** todos os participantes de todos os bolões (segredos das loterias +
  `bolao_state` de Copa, Brasileirão e Copa do Brasil), sem repetir endereço.
- **Lembretes:** 14, 19, 24 e 28/12, só para quem ainda não entrou.
- **Aprovação:** texto só sai se o hash bater com o aprovado. O convite foi aprovado em 2026-12-09,
  na versão "à prova de perguntas óbvias": separado do futebol, todos os prêmios contam, devolução
  se a compra falhar, prazo firme sem exceções, Pix, e onde conferir o nome. Os textos partem das
  dúvidas reais do grupo. Os lembretes também foram aprovados em 2026-12-09.
- **Agendamento:** os lembretes saem por cron diário às 15:00 UTC (10h de NY). O script escolhe a
  onda pela data (14, 19, 24 e 28/12); nos outros dias sai sem ler contato. Remover o cron depois
  de 29/12.
- **Pix:** comprovante por e-mail obrigatório, comentário "Bolão Mega da Virada" e link da
  cotação ao vivo (Google Finance USD-BRL).

**QA antes do envio** (pedido do organizador), com a Virada aberta como vai ao ar. Corrigido:
- a seção "Bolão aberto" dizia que a Virada foi aberta "porque o jackpot passou de US$ 500
  milhões" (falso). Agora diz que é evento especial, aberto por decisão do organizador;
- sem crédito, a página ficava sem nenhum saldo corrente. "Disponível para tickets" agora existe com
  ou sem crédito;
- a simulação de impostos dos EUA aparecia num sorteio sem participantes;
- o prazo para entrar não aparecia em lugar nenhum. Agora aparece no topo ("Prazo para entrar:
  terça-feira, 29/12/2026, às 23h59 (horário de Nova York). Sem exceções."), até o prazo ou a
  compra;
- o link "Resultados no site oficial" ia para a Caixa, que bloqueia acesso dos EUA. Agora vai
  para a página da Mega-Sena no g1;
- o QA da página montava os cenários a partir do último sorteio da lista, que mudou para a
  Virada. Os cenários agora partem do sorteio fixo de 08/12, e há um cenário novo, "Virada aberta",
  com 283 verificações no total.
- **Sem duplicidade:** cada (onda, pessoa) é uma obrigação durável no banco, então rodar de novo
  não reenvia.
- **Lembrete suspenso** se algum participante do sorteio estiver sem contato, para não cobrar quem
  já pagou.
- **Log público só com contagens.**
- Gate novo `loterias-announcement`.

## 2026-12-09 — Mega da Virada: motor de rateio, regras oficiais e página (parte 1 do framework)

Pedido do organizador: preparar o bolão para a Mega da Virada. Decisões dele: cota de US$10 paga
em dólar como hoje, e a compra feita por ele pelo app da Caixa.

**Regras oficiais** (`lottery_policy.json`, chave nova `specialGames.megasena`, com a fonte de cada
item). Todas vêm da página da Mega-Sena da Caixa, lida por cópia no Wayback porque a Caixa responde
403 para IP dos EUA:
- 6 a 20 números de 1 a 60;
- R$ 6,00 a aposta simples desde jul/2025, e C(n,6) × R$ 6,00 para n números, conferido contra a
  tabela oficial de 7 a 20;
- faixas sena, quina e quadra, com rateio;
- **concurso 3100: apostas até 22h de 31/12/2026 e sorteio em 01/01/2027 às 11h (Brasília)**.

A Mega-Sena fica fora de `games`. Nada mede jackpot, compara com o limiar de US$500M ou escolhe
próximo bolão para ela, porque é um evento aberto por decisão do organizador.

**Motor de prêmio** (`lottery_core.premio_parimutuel`):
- Uma aposta de n números concorre com todas as combinações de 6 dentro dela, e a quantidade por
  faixa é C(k,j)·C(n−k,6−j). Por exemplo, 8 números com a sena dão 1 sena, 12 quinas e 15 quadras.
- O valor por faixa é o rateio oficial por ganhador. Faixa premiada sem rateio levanta erro, em vez
  de virar zero ou estimativa.
- `test_megasena_prize.py` confere a fórmula contra a força bruta em 300 apostas aleatórias.
- Com o resultado real da Virada 2025 (concurso 2955), devolve exatamente o valor oficial da sena.

**Página:**
- Tipo de jogo `megasena` no `data.js`, e o parser aceita apostas só com números ("04-15-23-38-41-59").
- Bilhetes e prêmios aparecem em reais. A frase do topo e o histórico usam a moeda do sorteio.
- Sem "lucro" misturando reais e dólares.
- A simulação de impostos dos EUA fica escondida.
- O resultado não é buscado no navegador, porque a API da Caixa recusa fora do Brasil: ele entra
  pelo organizador, com o rateio.
- O QA da página ganhou o estado "Mega da Virada liquidada", com o resultado real de 2025 e
  bilhetes sintéticos: bolas sem especial, premiados iguais à força bruta, valores em reais, nada
  vazando em 320px.
- Esse QA achou e corrigiu um defeito: o rótulo longo de prêmio ("2 Quinas + 5 Quadras · R$ …")
  não quebrava linha e vazava em 320px.

**Ainda falta**, nas próximas partes:
- abrir o sorteio e publicar os bilhetes (e o e-mail de bilhetes) com aposta sem bola especial;
- registrar o resultado oficial colado pelo organizador e mandar o e-mail de resultado;
- decidir como o prêmio em reais volta para o caixa em dólar.

## 2026-12-09 — Sem "powerball" nos caminhos internos

Continuação do pedido do organizador. Tudo o que ainda morava em `bolao/loterias/powerball/` passou
para `bolao/loterias/`, com `git mv` e sem mudar conteúdo:

- `js/data.js`, `operations/`, `data/` (projeção pública), `scripts/` (98 arquivos, junto dos 16 que
  já estavam em `bolao/loterias/scripts/`, sem nenhum nome repetido), `docs/`, `email-previews/`,
  `logs/`, `debug.html` e este `CHANGELOG.md`.
- Os caminhos relativos que subiam pastas perderam um nível. Os que apontavam para
  `bolao/loterias/scripts/` agora apontam para a própria pasta.
- **Bilhetes publicados novos** saem em `bolao/loterias/tickets/` (links
  `https://www.ferrarilabs.com/bolao/loterias/tickets/...`). Os anteriores continuam em
  `powerball/tickets/`, porque os links já foram enviados por e-mail e arquivo não redireciona.
- Em `powerball/` ficam só o redirect (`index.html`), o `sw.js` antigo (para registros já
  existentes) e os bilhetes já enviados.
- **Workflows:** só os caminhos mudam, e os nomes de exibição passam de "Powerball ..." a
  "Loterias ...". Os arquivos `.yml` mantêm o nome, porque quem dispara por arquivo (inclusive o
  job local do organizador) e o histórico de execuções continuam valendo.
- **Registro de gates:** as 50 entradas foram renomeadas para os caminhos novos, com a mesma
  classificação.
- **Varredura de PII:** cobre `bolao/loterias/` inteira (página, dados, bilhetes, scripts).

## 2026-12-09 — Página única em /bolao/loterias/ (redesenho para o celular)

Pedido do organizador: tirar "/powerball" do endereço e refazer a página. A página tinha quase
9.000 px de altura no celular (cada participante virava um cartão de 11 linhas de simulação de
imposto).

**Endereço.** A página passa a ser `/bolao/loterias/` (`index.html`, `js/app.js`, `js/config.js`,
`js/live_participants.js`, `css/styles.css`, `assets/`, `sw.js`, movidos com `git mv`).
`/bolao/loterias/powerball/` vira redirect que preserva `?draw=` e `#id`, porque já foi enviado
por e-mail. Os bilhetes publicados (`powerball/tickets/`) ficam onde estão, já que arquivo não
redireciona no GitHub Pages, e os e-mails novos continuam apontando para lá. Dados
(`powerball/js/data.js`), operações e scripts continuam em `powerball/` nesta etapa. Os e-mails
passam a linkar a página nova. O `Referer` mandado ao provedor de e-mail não muda.

**Ordem da página.** Topo com a situação em uma frase (resultado, jogos comprados, aberto ou
conferindo), depois este sorteio (dinheiro), resultado, bilhetes, participantes, próximos bolões e
todos os sorteios. Com resultado gravado, o Resultado sobe para logo depois do topo.

**O que mudou de forma:**
- Bolas no lugar de texto. Acerto em verde, e a bola especial na cor do jogo (vermelha no
  Powerball, dourada na Mega Millions).
- Com resultado, os jogos premiados aparecem logo, e a lista completa fica num bloco recolhido.
  Antes do resultado, a lista fica aberta.
- Participantes em lista compacta (nome, estado, valor, meio, data). A simulação "se ganharmos o
  jackpot" (Lump Sum e anuidade com impostos) fica num bloco recolhido, com as mesmas contas
  (`calculatePrizePerParticipant`) e o mesmo aviso.
- Nova tabela com todos os sorteios (cotas, jogos, prêmio). Tocar numa linha abre aquele sorteio,
  pelo mesmo caminho do seletor do topo.
- O relógio some depois do sorteio, e o tile "Jackpot" saiu do resumo (o topo já mostra).
- O saldo corrente (`data-current-balance`, um só) é o único tile em verde.
- Próximos bolões: jogo com `JACKPOT_EM_ATUALIZACAO` (#924) aparece como "atualizando", sem
  número. Os horários de medição aparecem em ET, não em ISO.

**O que não mudou:** contas de dinheiro e de prêmio, regra de saldo corrente único, seletor de
sorteio (ARIA), participantes ao vivo do banco, e-mails e bilhetes.

**CSS removido:** as regras de admin, modal e formulário que nenhuma página usava mais.

**QA novo:** `test_loterias_page.mjs` (gate `loterias-page`, 184 verificações). Cobre cada estado
do sorteio (aberto, comprado, realizado, liquidado com e sem prêmio) em 320, 390 e 1280 px:
- a frase do topo;
- nada vazando da tela e nenhum erro de console;
- exatamente um saldo corrente;
- participantes e jogos batendo com os dados;
- jogos premiados batendo com a tabela oficial de prêmios (contados pelo teste, não pela página);
- a ordem das seções;
- o relógio;
- o escape de nome vindo do banco;
- "em atualização" sem número;
- o histórico;
- o redirect do endereço antigo.

Quatro mutações no app.js real provam que o portão fica vermelho.

**Achado fora do escopo, não corrigido aqui:** no desktop, o texto do botão compartilhado
"Reportar problema" encosta na borda. O defeito já existe em produção e vem de
`bolao/shared/css/report.css`.

## 2026-12-05 — Powerball de 05/12: reembolsos ao organizador (só no site)

A pedido do organizador, o cabeçalho dos tickets do sorteio de 05/12 passa a dizer quem já o
reembolsou. A frase foi aprovada por ele. Ela entra em `sharedTickets.dataComprovante`, campo que só
o site lê: o e-mail de bilhetes, o PDF e o código de conferência não mudam. No banco, essas cotas
continuam registradas como fundo próprio do organizador, que pagou os jogos antes. Valores, cotas e
caixa não mudam.

## 2026-12-05 — Powerball de 05/12: sorteio especial pago pelo organizador (48 jogos)

Em 04/12 o organizador comprou por engano 45 jogos de Powerball (Power Play, US$135) com o
próprio dinheiro e os deu aos 12 participantes do Mega Millions de 04/12, que não pagaram nada.
Cada uma dessas cotas aparece paga por ele (`Fundo próprio (organizador)`), e o complemento de
US$15 entra na cota dele (US$25), que continua sendo uma cota só. Samuel Huller entrou com a
própria cota de US$10 (Zelle), que pagou os jogos 46–48 (US$9). Ao todo são 13 cotas, US$145
arrecadados e 48 jogos (US$144), e qualquer prêmio é dividido igualmente entre as 13 cotas. O
prêmio de 04/12 (US$29) entra como crédito, não paga bilhete e segue inteiro para o próximo
sorteio com o US$1 que sobrou (guardado US$30). O e-mail de bilhetes usa
`sharedTickets.observacao` com o texto aprovado pelo organizador. Publicação
`tickets/2026-12-05-v1` (48 jogos, seriais públicos).

## 2026-12-04 — Observação opcional no e-mail de bilhetes

Novo campo opcional `sharedTickets.observacao` no sorteio do `data.js`. Quando existe, o e-mail
"Bilhetes publicados" mostra o texto logo abaixo do título, no HTML (escapado) e no texto puro.
Motivo: o sorteio Powerball de 05/12/2026 foi pago pelo organizador e dado aos 12 participantes
de 04/12, e o modelo do e-mail não tinha como dizer isso. O texto foi aprovado por ele.
Sem o campo, nada muda: o payload não ganha a chave e o e-mail sai byte a byte igual ao de antes
(testado em `audit_email_tests_round3.mjs` e conferido contra os 17 sorteios reais com bilhetes).
Manifesto, hash, CSV e PDF não mudam.

## 2026-11-21 — Abertura do sorteio de Mega Millions de 24/11

Jackpot anunciado US$645 milhões (cash US$270,8 milhões), acima do limite de US$500 milhões.
Manifesto `operations/2026-11-24.json` abre com a cota do organizador; os demais entram ao pagar.
Crédito herdado de 20/11: US$1 guardado + US$10 de prêmio (1x Mega Ball) = US$11.
A reserva dos ganhadores de 02/11 (US$33) não paga cota.

## 2026-11-18 — Site lê os participantes do sorteio aberto direto do banco

Pedido do organizador: "ter uma maneira de atualizar tudo no banco e o site le de la sem ter que
fazer PR toda hora". Até aqui cada depósito exigia PR do manifesto, o apply no banco e o PR
automático do `data.js`, cada um esperando `npm run check`; em 18/11 três depósitos ficaram horas
fora do site porque o check travou instalando o Playwright.

- **Banco → site sem PR.** RPC pública `lottery_public_open_draws` (migração
  `20261118140000`), SECURITY DEFINER, só leitura, ratificada. Devolve, para os sorteios de até 7
  dias atrás em diante, exatamente o que o `data.js` já publica: nome, cotas, valor líquido, meio e
  horário da contribuição, e se houve contribuição (o "verificado" × "pendente" da projeção).
  Nada de e-mail, telefone, referência ou memo. `anon` continua sem privilégio nas tabelas
  `lottery_*`. Conferida contra produção antes do merge (só leitura): idêntica ao `data.js` nos
  sorteios de 13/11, 17/11 e 20/11.
- **`js/live_participants.js`** busca a RPC depois que a página desenha com o `data.js` e troca
  só os participantes dos sorteios sem resultado e sem bilhetes comprados (depósito tardio não
  entra nos jogos). Falha de rede, timeout de 6 s, resposta fora de forma ou um nome com cara de
  e-mail/telefone (a mesma segunda tranca de `assertSemPII`) deixam a página como o `data.js` a
  fez; o banco com menos gente que o `data.js` não apaga ninguém. Só roda na origem de produção
  (`liveDb.origins`): servidor local e testes de navegador continuam só com o `data.js`.
  Desligar: `liveDb.enabled: false` em `js/config.js`.
- **CSP** passa a permitir `connect-src` para o Supabase do projeto.
- **Escape na tabela**: nome, estado, meio e data/hora agora passam por `esc()`, porque podem
  vir do banco em tempo real e não só do `data.js` revisado.
- **`powerball_open_draw.yml`**: novo `publish_site` (padrão `true`, comportamento antigo) e novo
  `add_contribution`. Depósito do dia a dia, sem PR e sem commit:
  `gh workflow run powerball_open_draw.yml -f manifest=bolao/loterias/powerball/operations/<data>.json
  -f add_contribution='{"name":"…","amount":10,"method":"Zelle","paid_at":"…-05:00"}' -f apply=true
  -f publish_site=false`. O workflow parte do manifesto commitado e acrescenta o depósito num arquivo
  do runner (`manifest_add_contribution.py`, que só aceita essas quatro chaves porque o input sai no
  log público); `operator_open_draw.py` valida o resto como sempre. Segunda cota da mesma pessoa
  ou correção continua indo pelo manifesto em PR. O manifesto do repositório é atualizado uma vez,
  na sincronização antes da compra dos bilhetes.
- **Trava nos e-mails**: `check_datajs_matches_db.mjs` roda antes do e-mail dos bilhetes (só o
  sorteio daquele envio; banco inalcançável reprova) e do de resultado (só sorteios já realizados;
  banco inalcançável vira aviso para não derrubar o e-mail; sem sorteio a conferir nem consulta)
  e reprova se alguém pagou no banco e não está no `data.js`, casando por nome com contagem. É o que impede que um depósito não sincronizado fique sem e-mail
  e fora da divisão de prêmio. Sincronizar = `publish_site=true` antes da compra dos bilhetes.
- Testes: `test_live_participants.mjs` (gate `powerball-live-participants`) e
  `test_manifest_add_contribution.py` (gate `powerball-add-contribution`).

## 2026-11-18 — Abertura do sorteio de Mega Millions de 20/11

Jackpot anunciado US$629 milhões (cash US$258,8 milhões), acima do limite de US$500 milhões.
Manifesto `operations/2026-11-20.json` abre com a cota do organizador; os demais entram ao pagar.
Crédito herdado de 17/11: US$1 guardado + US$80 de prêmio (2x Mega Ball + 1x 3 acertos) = US$81.
A reserva dos ganhadores de 02/11 (US$33) não paga cota.

## 2026-11-14 — Abertura do sorteio de Mega Millions de 17/11

Jackpot anunciado US$600 milhões (cash US$246,9 milhões), acima do limite de US$500 milhões; o
Powerball (US$63 milhões) segue abaixo. Manifesto `operations/2026-11-17.json` abre com a cota do
organizador; os demais entram ao pagar. Crédito herdado de 13/11: US$1 guardado + US$20 de prêmio
(1x Mega Ball 4X) = US$21. A reserva dos ganhadores de 02/11 (US$33) não paga cota.

## 2026-11-11 — E-mail de resultado do Mega Millions não espera mais o data.ny.gov

O e-mail do sorteio de 06/11 saiu 7h30 depois do sorteio e o de 10/11 só saiu por reenvio manual.
O sender lia apenas o data.ny.gov, que publica o Mega Millions na manhã seguinte (10/11: 08:34
UTC, 4h30 depois do sorteio), e o GitHub acordou o `powerball-results-email.yml` 3 vezes naquela
noite e pulou o catch-up das 08:00 UTC. Todas as execuções terminaram verdes. Três mudanças:

- **Fonte**: Mega Millions lê primeiro `megamillions.com` (`lottery_sources.py`, a mesma primária
  do coletor), validada para o sorteio esperado; o data.ny.gov fica de fallback. Powerball não muda.
- **Relógio**: o `live_cache_producer.yml` (Cloudflare, 5 em 5 min) aciona o e-mail quando há
  sorteio com bilhetes sem resultado entre 10 min e 24h depois do horário oficial, no máximo a
  cada 15 min (`should_kick_result_email.py`). E o cron ganha revisitas às 08:45, 09:45 e 10:45
  UTC nas manhãs seguintes aos sorteios.
- **Alarme**: resultado sem fonte 2h depois do sorteio gera `::warning::` e resumo no job; em
  execução agendada, sai 1 (vermelho) a partir de 2h no Mega Millions e 12h no Powerball.

Identidade, tempo, ledger e completude de destinatários não mudam: rodar mais vezes não pode
duplicar e-mail. Prêmio, razão e participantes intocados.

## 2026-11-11 — Reserva dos ganhadores de 02/11 fica só para jogos adicionais

Decisão do organizador (2026-11-11): no sorteio de Mega Millions de 13/11 cada um dos ganhadores
de 02/11 paga a própria cota, e a reserva (US$33) não paga cota nenhuma. O saldo fica guardado só
para jogos adicionais. Registrado em `config/lottery_reserves.json` (`rule` e `decisions`);
`paysDraws` não muda, e o livro-razão não ganha lançamento: nenhum dinheiro se moveu.

## 2026-11-11 — PayPal como meio aceito no manifesto de abertura

`operator_open_draw.py` passa a aceitar `PayPal` em `METODOS`: o organizador informou que Marcelo
Barsotti vai pagar a cota do sorteio de 13/11 por PayPal. O meio nao tem restricao no banco nem
em `operator_payments.py`; so a lista do manifesto barrava. Sem efeito em scoring, razao ou e-mails.

## 2026-11-08 — Issue #578: o refresh do jackpot grava a procedência que faltava

Um sorteio aberto com `open_next_draw.py --jackpot` entra com o valor certo e sem `jackpotSource`.
`refresh_jackpot.py` saía em `NO_CHANGE` só por o valor bater, então a procedência nunca chegava
e o gate `powerball-open-draw` reprovava (aconteceu na abertura de 2026-11-10, PR #577). Agora
valor igual sem procedência grava só a procedência (`precisa_gravar`); valor igual com
procedência continua `NO_CHANGE`. A âncora passa a ser conferida por busca, e não por "o bloco
mudou?", e o script confere depois de gravar que a procedência entrou. Sem efeito em
participantes, pagamentos, razão ou e-mails.

## 2026-11-03 — Imposto estimado para participante do Canadá (ON)

Marcelo Barsotti (Ottawa, Ontário) entrou no sorteio de 04/11 e a linha dele aparecia sem
estimativa (`stateKnown: false`). Agora `ON` tem regra própria: 30% federais fixos de não
residente (IRC 871/1441, Form 1042-S; o tratado EUA–Canadá não reduz loteria) + 3,99% da NC, onde
o bilhete é comprado; o Canadá não tributa prêmio de loteria. Total 33,99%. As alíquotas de
NC/FL/TX não mudaram. Aviso da página e `docs/PARTICIPANT_FRAMEWORK.md` atualizados (a regra
"todos nos EUA" passou a admitir o Canadá por decisão do organizador). Sem efeito em pagamentos,
razão ou e-mails já enviados.

## 2026-10-05 — Issue #451: Worker de reporte aponta para `eduardomferrari/support-intake`

Na migração GitHub da FerrariLabs a conta pessoal `ferrarilabs` virou `eduardomferrari` e
`ferrarilabs` passou a ser uma Organization; o repositório privado de relatos ficou na conta
pessoal (decisão do Eduardo). O Worker `ferrarilabs-support-intake` ainda declarava
`REPORT_GITHUB_OWNER: "ferrarilabs"`, e a busca de reconciliação `repo:ferrarilabs/support-intake`
passou a devolver 422 — a busca do GitHub não segue rename —, o que desligava a deduplicação em
silêncio. Agora o dono é `eduardomferrari` no Worker, no `provisionar.mjs` e no `readiness.mjs`.
Mesmo endpoint para BR2026, CDB2026 e Powerball: nenhuma mudança de UI nos apps. O deploy do
Worker é um passo separado e exige autorização explícita.

## 2026-08-26 — Issue #321: ações de suporte no cabeçalho

`Reportar problema` saiu do fim da página e passou a formar, ao lado do WhatsApp, um grupo único
de ações de suporte no cabeçalho. Os dois controles agora compartilham dimensões, tipografia,
espaçamento e comportamento responsivo; o reporte usa um `!` circular decorativo e contido, sem
aparência de ação destrutiva. Em 320 px eles ocupam duas metades equilibradas da mesma linha, sem
rolagem horizontal.

Powerball não tem painel Admin no navegador, portanto a parte de hierarquia administrativa é
genuinamente não aplicável aqui. A flag, o modal, o payload, o Worker, scoring, ranking,
pagamentos e controles de segurança não mudaram.

## 2026-08-25 — Issue #321: corrigir a fiação do `config.js` (o botão não aparecia)

A leitura de produção da ativação achou o que nenhum gate via: a flag estava `true` no
`js/config.js`, o `index.html` declarava `data-report-config="POWERBALL_CONFIG"` — e a página
**nunca carregava o `js/config.js`**. O global não existia, a UI falhava fechada (comportamento
correto) e o botão simplesmente não aparecia neste app.

Os outros dois apps carregam o `config.js` no `<head>` desde sempre; só o Powerball não carregava.

Uma flag num arquivo que ninguém carrega não é uma flag — é um comentário caro. O gate passou a
exigir que, para cada app ativo, a página **carregue** o `config.js` e que a âncora resolva um
global que o `config.js` de fato define. Provado por controle negativo: sem a linha, o gate reprova.

Sem efeito colateral: este app não carrega EmailJS, então o `emailjs.init()` guardado do `config.js`
continua sendo pulado.

## 2026-08-25 — Issue #321: canal de reporte ABERTO ao público

Com autorização explícita do dono, o canal de **"Reportar problema"** foi **aberto a participantes**.

As duas chaves foram viradas — e nessa ordem, que é a ordem que importa:

1. **servidor** primeiro (`REPORT_INTAKE_ENABLED=true` no Cloudflare Worker isolado), verificado
   antes de qualquer UI aparecer;
2. **cliente** depois (`reportProblem.enabled: true` neste app).

O estado de rollout agora é **declarado uma vez** em `bolao/shared/safety/report_rollout.json`
(`PUBLIC_ENABLED`), e os gates que antes exigiam literalmente "desligado" passaram a exigir
**coerência** com essa declaração. A proteção não diminuiu: ligar continua exigindo uma alteração
visível e revisável, e passou a ser impossível ligar **metade** do canal (servidor sim, cliente
não, ou um app fora de sincronia) sem reprovar.

**Rollback** continua começando pelo servidor: `REPORT_INTAKE_ENABLED=false` é o que para
requisição de verdade. Esconder o botão não é rollback — um navegador com a página em cache
continua conseguindo POSTar.

Nada de scoring, ranking, entradas ou pagamentos foi tocado.

## 2026-08-25 — Issue #321: endereço do Worker e CSP

O endereço do Worker foi **decidido** e escrito neste app, e a CSP passou a permitir exatamente
essa origem:

```
https://ferrarilabs-support-intake.automotive-dashboard-private-status.workers.dev
```

`workers.dev` e não `report.ferrarilabs.com` porque a conta Cloudflare tem `zones = 0` — verificado
pela API, não suposto. Um subdomínio próprio exigiria mover o DNS de `ferrarilabs.com` inteiro,
arrastando site, GitHub Pages e e-mail para uma migração alheia a este canal. Domínio próprio fica
como endurecimento futuro; trocar depois é uma rota nova mais uma linha de CSP. Ver ADR-021,
"Endereço público".

**Isto não liga nada.** `reportProblem.enabled` continua `false`, então a UI não monta e não há
botão. E o servidor tem a chave que de fato importa: `REPORT_INTAKE_ENABLED != "true"` faz toda
requisição morrer em 503 antes de tocar Durable Object, rate limit, GitHub ou segredo. Preencher o
endpoint é a metade mais fraca das duas chaves — o rollback começa sempre pelo servidor, porque
apagar a URL daqui só esconde o botão e um navegador com a página em cache continua conseguindo
POSTar.

Hoje o endereço responde `404`: o recurso Worker existe na Cloudflare, mas o deploy está **bloqueado
de propósito** — `wrangler.jsonc` declara `secrets.required`, e o deploy recusa enquanto faltarem os
três segredos da GitHub App, que ainda não existe.

**Na CSP, origem exata e nunca curinga.** `*.workers.dev` é um domínio compartilhado por todas as
contas Cloudflare do mundo; um curinga autorizaria o Worker de qualquer estranho a receber POST
desta página. Há catraca proibindo isso.

---

## 2026-08-24 — Issue #321: intake migrado para Cloudflare Worker

O canal de reporte mudou de runtime: deixou de ser uma Edge Function do projeto Supabase que
guarda participante, pagamento e scoring, e virou um **Cloudflare Worker isolado**
(`ferrarilabs-support-intake`). Motivo em `docs/bolao/adr/ADR-021-intake-em-cloudflare-worker.md`.

Em uma frase: no Supabase os segredos do projeto sao **injetados** em toda Edge Function; num Worker
os bindings sao **declarados**. O que nao esta no `wrangler.jsonc` nao existe no ambiente.

**O que muda neste app:** so o `endpoint` do `reportProblem`, que ficou **vazio**. Ele sera
preenchido no momento da ativacao, quando o endereco publico do Worker existir. Deixar a URL antiga
apontaria o cliente exatamente para o runtime que a migracao existe para abandonar.

**Nada aparece:** `reportProblem.enabled` continua `false`, e sem endpoint o componente nao monta.
As duas chaves de ativacao seguem desligadas.

**Scoring, ranking, entradas e pagamentos: intocados.**


## 2026-08-24 — Issue #321: versao do aviso de privacidade no coletor

O coletor compartilhado (`bolao/shared/js/report_safe_context.js`) passa a enviar
`noticeVersion` — qual versao do aviso de privacidade a pessoa VIU ao enviar o relato.

O texto do aviso vai mudar. A partir dai, "o que foi comunicado a esta pessoa" viraria pergunta de
memoria, e essa e exatamente a pergunta que importa se alguem pedir remocao ou questionar o que foi
coletado.

**Nada aparece e nada e enviado:** `reportProblem.enabled` continua `false`, e o canal segue inerte
tambem no servidor.

**Scoring, ranking, entradas e pagamentos: intocados.**


## 2026-08-24 — Issue #321: UI de reporte, montada e desligada

Entra o componente compartilhado do "Reportar problema" (`bolao/shared/js/report_ui.js` e
`report.css`): modal acessivel, quatro idiomas (pt-BR, en, es, ja), foco preso enquanto aberto,
`Escape` fecha, foco devolvido ao elemento de origem, e tela cheia a partir de 320px — porque
caixa flutuante em 320px vira janela de 280px com scroll duplo.

**Nada disso aparece.** `reportProblem.enabled` continua `false`, e com a flag desligada o
componente nao cria botao, nao registra listener e nao toca no DOM. O ponto de montagem no HTML
fica um `<div>` vazio. Um botao visivel sem backend aceito seria um botao morto — pior que a
ausencia dele, porque ensina o participante que reportar nao funciona.

O modal traz o aviso de privacidade em destaque (nao escondido atras de clique) e uma divulgacao
tecnica recolhida que mostra o objeto REAL que sairia do navegador, campo a campo — se algum campo
novo entrar no coletor, ele aparece la sozinho. E diz a verdade sobre expectativa: este canal nao e
suporte e nao garante resposta.

**Scoring, ranking, entradas e pagamentos: intocados.** Os tres `audit_scoring.py` continuam
passando.


## 2026-08-24 — Issue #321: canal de reporte de problema, desligado

O app ganha a chave de configuracao `reportProblem`, **desligada** (`enabled: false`), e mais
nada: nenhuma UI, nenhuma requisicao, nenhuma mudanca de comportamento para o participante.

A Edge Function `user-report-intake` foi implementada no mesmo PR mas **nao esta implantada**, e
nenhum dos oito segredos exigidos existe. Enquanto isso for verdade, um botao visivel seria um
botao morto — pior que nao ter botao, porque ensina o participante que reportar nao funciona. Por
isso a UI fica para a fase 2, junto com a provisao de producao.

O canal foi desenhado como um intake de incidentes **externo e nao confiavel**: o relato bruto vai
para um repositorio **privado** e nunca cruza automaticamente a fronteira privado->publico. O
endpoint nao alcanca banco de participante, pagamento, scoring nem competicao.

**Scoring, ranking, entradas e pagamentos: intocados.** Os tres `audit_scoring.py` continuam
passando.

Detalhe completo — modelo de ameacas, dados coletados e excluidos, retencao, rollback e runbook de
triagem — em `docs/bolao/SECURE_USER_REPORTING.md`.


## 2026-08-13 — Modernização do ciclo de vida das loterias

### Incidente fechado: run 31679185588

Na noite de 12/08 os 16 participantes receberam o resultado por e-mail e o workflow terminou
**vermelho**. Sequência real:

```
07:46:57  resultado gravado no data.js e commitado
07:47:48  "Broadcast completed: 16 sent, 0 failed"
07:47:49  settle_outbox_event -> 400 TRANSICAO_ILEGAL (evento em pending, esperado in_flight)
          exit 2
```

`emit_outbox_event` cria a obrigação em `pending`; o banco só liquida `in_flight`. **Nada a
reivindicava** entre uma coisa e outra. Consequência: entrega feita, obrigação presa em `pending`
para sempre — nenhuma execução seguinte voltava a olhar para ela — e o painel vermelho por um
motivo sem relação com a entrega.

O relatório de erro ainda **mentiu**: decidia `PROVIDER_CALLS` procurando a substring `"send"` na
mensagem da exceção. A mensagem não continha `"send"`, então afirmou **zero envios** depois de 16
e-mails reais aceitos.

**Estado de produção reconciliado** (leitura + reparo via `lottery_production_state.yml`):

| | |
|---|---|
| `PB_20260812_CANONICAL_RESULT_NULL` | NO — `[4, 26, 66, 67, 69] PB 9`, Power Play 2x |
| `PB_20260812_RESULT_HASH_PRESENT` | YES — `63bc7d9fc48cd620` |
| `PB_20260812_PRIZE_CREDIT_COUNT` | 1 (US$ 38,00) |
| `PB_20260812_DRAW_SETTLED` | YES (outbox `pending` → `sent`) |
| `PB_20260812_PROVIDER_CALLS_DURING_REPAIR` | 0 |
| `PB_20260812_RESENT` | 0 |
| `CURRENT_CARRYOVER` | US$ 39,00 |

### Corrigido

- **O jackpot lido era o do sorteio já realizado.** `jackpot_oficial` lia
  `powerball.com/draw-result`, cujo "Estimated Jackpot: $1.04 Billion" é o prêmio do sorteio de
  12/08 — fato histórico. O próximo sorteio vale **US$ 20 milhões**: o jackpot foi ganho e o jogo
  voltou ao piso. A política abre bolão acima de US$ 500M, então a leitura antiga concluiria
  "ELEGÍVEL" sobre um jackpot que não existe mais. A guarda é estrutural: jackpot só vale se
  pertencer a um sorteio que **ainda não ocorreu**.
- **A matriz da Mega Millions não era multiplicação.** Conferida contra a matriz que a própria
  megamillions.com publica (MatrixID 4, vigente desde 2025-04-04): em três faixas o valor oficial
  não é base × fator — 4 acertos US$599 → 2X US$1.000; 1+Mega Ball US$4 → 2X US$14; 0+Mega Ball
  US$2 → 2X US$10. `matrixVerified` passa a `true`, sustentado por `verify_mm_matrix.py`, que
  reconfere centavo por centavo contra o endpoint oficial.
- **A reivindicação virou portão.** Sem lease, o provedor não é tocado. Falhar antes de enviar
  custa um ciclo; falhar depois custa e-mail duplicado.
- **A obrigação órfã ganhou recuperação.** `_reconcilia_outbox_orfao` fecha a obrigação a partir
  do ledger por destinatário (que prova a entrega), com zero chamadas ao provedor.
- **Assunto de e-mail:** o resultado da Powerball saía com ⚽. Política única em
  `bolao/shared/scripts/subject_policy.py` — Powerball 🔴, Mega Millions 🔵, futebol ⚽, campeão
  final de competição 🏆 (e só ele).
- **`RESULT_EMAIL_DUPLICATE` lia `entry_ref`**; o campo é `entryRef`. Anunciava 15 duplicatas numa
  entrega sem nenhuma.
- **`DRAW_SETTLED` comparava com `'settled'`**; o enum do banco diz `'sent'`.

### Adicionado

- `lottery_status.py` / `lottery_status.json` — um documento só com jackpots, elegibilidade, pool
  escolhido e caixa. A UI e o e-mail leem daqui; nenhum dos dois recalcula a regra.
- `poll_results.py` — coleta idempotente com janela de recuperação de 10 dias. Slot perdido vira
  atraso, nunca perda. Powerball seg/qua/sáb, Mega Millions ter/sex, mais catch-up diário.
- `settle_draw.py` — liquidação derivada e idempotente. Reprocessar credita zero.
- `inspect_production_state.py` — os quatro fatos (resultado, livro-razão, ledger, outbox) num
  lugar só. Leitura por padrão.
- Parser da **NC Education Lottery** (secundária) para os dois jogos, escrito contra o HTML real.
- **NY Open Data** passa a procurar a linha do sorteio pedido e vira fallback também da Mega
  Millions — é a única fonte com histórico, e é o que faz a recuperação funcionar.
- Painel **"Próximo bolão"** na página, com o limiar em português claro.
- Bloco de caixa e jackpots no e-mail de resultado (**futuros**; o de 12/08 não foi reenviado).
- `test_failure_injection.py` — SIGKILL no meio da escrita, diretório sem permissão, linha
  truncada, 12 processos disputando a mesma chave, 6 coletores simultâneos.
- `test_run_31679185588_regression.py` — reproduz a noite inteira contra a máquina de estados
  real do banco.

### Testes corrigidos que estavam vermelhos por motivo errado

- `test_production_workflow_health` procurava `"return 2"` numa janela de 700 caracteres depois de
  `except Exception`; um comentário novo empurrou o `return` para fora e a suíte ficou vermelha com
  o código certo. Passa a **executar** `main()` e conferir o código de saída.
- `test_metadata_concurrency` esperava que o `data.js` de produção tivesse um sorteio aberto. Com
  o resultado de 12/08 gravado, não havia mais. Agora constrói a precondição na cópia.
- `test_outbox_precedes_provider`: o dublê nunca implementou `claim_outbox` e o ciclo engolia o
  `AttributeError` — passava verde pelo mesmo defeito da run 31679185588.

### Não alterado, de propósito

Scoring, bracket e regra de torneio dos três bolões de futebol. Os quatro `audit_scoring.py`
passam. Nenhum e-mail real enviado, nenhum bilhete comprado, `autoPurchase` segue `false` e não
existe caminho de código que fale com meio de pagamento.
