# Bolão Copa do Mundo Feminina - 2027 — CHANGELOG

## v0.1.0-preview — prévia NÃO PUBLICADA com bracket de mata-mata (2026-12-02)

Pedido do Eduardo: "já vai preparando o próximo (Copa Feminina)... Vamos tentar fazer estilo
bracket para entrar os palpites dessa vez nas fases de mata a mata."

**Status: prévia local.** Sem link no seletor de bolões, em `/bolao/`, no site ou no sitemap;
`noindex`; CSP `connect-src 'self'` e nenhum script de CDN (sem Supabase, sem EmailJS); entradas,
resultados e "admin" ficam só no `localStorage` do navegador (`bolao_copafem_2027_preview_state`).
`test_unpublished_guard.mjs` reprova se qualquer um desses pontos mudar.

### ⚠️ PENDENTE DE APROVAÇÃO DO EDUARDO — regras propostas

Idênticas à Copa do Mundo 2026 (`bolao/copa2026/js/config.js`), adaptadas ao bracket:

| Item | Proposta (= Copa 2026) |
|---|---|
| Entrada | US$ 5 por entrada, entradas ilimitadas |
| Prêmio | 70% / 20% / 10% do pote |
| Placar exato | 10 pts |
| Acertar quem avança | 5 pts |
| Gols exatos de um time | 1 pt por time (só quando o placar não é exato) |
| Bônus | campeã +25, vice +15, 3º +10, 4º +5 (pelo pódio do PRÓPRIO bracket) |
| Desempate | pontos → placares exatos → acertos de campeã/vice/3º → posição e prêmio divididos |
| Empate no prêmio | `payoutTieRule: "copa2026"` — o grupo divide o prêmio da posição que ocupa e a seguinte fica sem dono (1,1,3: o 2º prêmio não é pago). **Atenção:** em 2026-12-02 o Eduardo decidiu para o CDB2026 que os empatados dividem a SOMA das posições ocupadas e o CONSISTENCY_MATRIX chama a regra da Copa de defeito; `"sumPositions"` está implementado e testado, falta só a escolha |
| Placar válido | 90 min + prorrogação; pênaltis só decidem quem avança |
| Regra de avanço | `slot`: cada jogo do bracket é comparado com o jogo real de mesmo número (o time real "herda a posição"), como na Copa 2026 |
| Prazo | antes do M49 (10/07/2027, Fortaleza) — horário a confirmar pela FIFA; provisório `2027-07-10T12:00-03:00` |

`audit_scoring.py` trava esses valores contra o config da Copa 2026 (`PROPOSAL_MATCHES_COPA2026`):
se o Eduardo aprovar valores diferentes, a mudança é deliberada e vai no mesmo PR que o config.

### Bracket (decisão de produto — explicada)

- **Semeadura padrão: classificadas OFICIAIS** (`bracket.seedMode: "official"`). Os palpites abrem
  depois da fase de grupos (termina 08/07) e fecham antes do M49 (10/07) — o mesmo modelo da Copa
  2026, que abriu os palpites com os times reais do mata-mata e pontuava só o mata-mata. Mantém a
  pontuação idêntica e justa: todo mundo parte das mesmas 16 seleções.
- **Alternativa pronta, desligada: `seedMode: "groupPicks"`** — o participante escolhe 1º e 2º de
  cada grupo antes da Copa e o bracket sai dessas escolhas (reconcilia ao vivo quando um grupo
  muda). Exige decidir a pontuação: com `advanceRule: "slot"` alguém que errou as classificadas
  ainda pontuaria "por posição"; o recomendado nesse modo é `advanceRule: "team"` (já implementado
  e testado no componente). Janela curta (2 dias) do modo oficial é o principal argumento a favor.
- O participante preenche o bracket visual: toca em quem avança (preenchimento "vencedor primeiro")
  e informa o placar. Vencedores sobem sozinhos; perdedores das semis vão ao 3º lugar.
- **Consistência ao vivo:** mudar um jogo anterior apaga (e destaca, com aviso falado) os palpites
  seguintes que dependiam da seleção eliminada; se só a adversária mudou, o palpite fica marcado
  "confira o placar"; palpites cuja seleção ainda pode chegar ficam "adormecidos" e voltam se o
  caminho for refeito.
- Desktop: árvore com conectores (3º lugar empilhado sob a final). Mobile: abas por fase (ARIA
  tablist, setas), botões "Próxima fase", swipe.

### Componente compartilhado

`bolao/shared/bracket/` (core puro + view + CSS + testes, API em `README.md`), pensado para
CDB2027/Libertadores 2027. Nenhum dos três apps no ar o carrega.

### Dados do torneio (pesquisa 2026-12-02, fontes em `js/data.js`)

32 seleções, 8 grupos de 4, 1º e 2º às oitavas (nenhum 3º avança), 64 jogos, 24/06–25/07/2027,
8 sedes; mata-mata M49–M64 com datas/sedes; sorteio 11/12/2026 13h30 (MAM Rio), Brasil = A1.
22 de 32 classificadas. **Placeholders:** grupos B–H, confrontos por sede fora do Grupo A
(`pairingTbc`), horários. Instruções de preenchimento no topo de `js/data.js`.

### Diferenças em relação à Copa 2026 (golden master)

- `INTENTIONALLY_DIFFERENT`: `js/app.js` é novo e enxuto (sem ESPN/ao vivo, Polymarket, Monte Carlo,
  EmailJS, Supabase, operador) — prévia local; o shell, seções, ranking, pódio, comprovante e CSS
  (`css/styles.css` copiado literalmente + bloco próprio no fim) seguem a Copa.
- Admin sem senha: não existe nada remoto a proteger; o painel avisa que tudo é local. Antes de
  publicar, volta o padrão de admin da plataforma (hash + lockout) ou o caminho de operador.
- Sem seletor "Alternar bolão" (não publicado).
- Comprovante só para download (nenhum envio).

### Infra

- `bolao/scripts/cachebust.mjs`: `APP_SHARED_FILES.copafem2027` (os 3 arquivos do bracket). O app
  NÃO entra em `APPS` — o default e o `sync_version.yml` continuam cobrindo só os três apps no ar;
  tags dos três inalteradas.
- Gates novos registrados em `package.json`, `scripts/verify.mjs` e `gate_registry.json`:
  `bracket-core`, `scoring-copafem`, `copafem-scoring-parity`, `copafem-unpublished-guard`,
  `copafem-bracket-browser`.
- Persistência futura: plano em `docs/DATABASE_PLAN.md` (nada aplicado, nada em `supabase/`).
