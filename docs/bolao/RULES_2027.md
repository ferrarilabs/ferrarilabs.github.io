# Regras dos bolões 2027 — resumo consolidado

**Fonte da verdade:** o `js/config.js` de cada app (constantes; superfície crítica
`SCORING_CONSTANTS`), o motor (`js/engine.js` ou `bolao/shared/bracket/bracket_core.js`) e o
`scripts/audit_scoring.py` do app, que confere os dois. Este documento resume; se divergir do
código, vale o código e este doc está errado. Decisões e itens `PENDENTE` com data e fala do
Eduardo: `CHANGELOG.md` de cada app. Plano da temporada: `2027_PLAN.md`. Estado/versões: `APPS.md`.

Todos os quatro apps estão **não publicados**. Mudar uma constante de pontuação exige
`CHANGE_INTENT.json` (`bolao/shared/safety/critical_surfaces.json`) e autorização do Eduardo.

## Comum a todos (decisões de 2026-12-03)

- Taxa US$ 5 por entrada; prêmio 70% / 20% / 10% do pote (só entradas pagas).
- Empate no prêmio: os empatados dividem a **soma** das posições que ocupam (`payoutTieRule: "sumPositions"`).
- Quando um **sorteio** do organizador decide uma posição, o bolão segue a classificação oficial.
- Prazo: o horário oficial só **antecipa** o prazo, nunca adia (lição R3).

## Mata-mata: as quatro decisões de 2026-12-06 (cdb2027, lib2027, copafem2027)

Decididas ao vivo depois da final do CDB2026, valem para todos os bolões de mata-mata:

1. **Placar pela VAGA**: o palpite de um jogo é comparado com o jogo real daquela vaga do
   chaveamento, mesmo que os times do palpite estejam errados (semifinal e final inclusive).
2. **Classificado pelo TIME**: os 5 pontos de quem avança só vão para quem escolheu exatamente o
   time que avançou (resolvido do próprio palpite), nunca pela letra/lado A/B.
3. **Final**: quem acertou o campeão ganha também os 5 de classificado, somados aos bônus de
   campeão e de vice.
4. **Vice** = o time que a entrada previu perdendo a final, pelo time.

Implementação: cdb2027 e lib2027 no próprio `js/engine.js` (`tieBonus`); copafem2027 com
`advanceRule: "teamAdvance"` em `bracket_core.js` (até 2026-12-06 o copafem2027 pagava pelo lado).

## Por app

### Copa do Brasil - 2027 (`bolao/cdb2027/`)

- Por perna, exclusivo: placar exato 10, resultado 5, gols de um lado 1. Classificado 5 por
  confronto. Bônus: campeão 30, vice 20 (não há 3º lugar). Regras de pontuação = CDB2026.
- Palpites fase a fase; prazo de cada fase = 1º jogo da fase − 1h. Inscrição tardia enquanto houver
  fase aberta; o roster congela no sorteio das quartas (PENDENTE de confirmação).
- **PENDENTE**: prorrogação × pênaltis na final única (`finalRule.extraTime`; o REC 2027 não saiu).

### Libertadores - 2027 (`bolao/lib2027/`)

- Começa na **fase de grupos** (preliminares fora). Por partida, exclusivo: 10 / 5 / 1;
  classificado 5; campeão 30, vice 20.
- Inscrição abre e fecha com a 1ª rodada dos grupos (sem inscrição tardia); a chave só abre depois
  do sorteio das oitavas.
- Desempate entre participantes: total → campeão → vice → placares exatos; persistindo, divide.
- Desligado (proposta sem aprovação): bônus por classificados de grupo (`groupQualifier`).
- **PENDENTE**: qual placar vale na final única (`singleMatchScoreBasis`). Pênaltis nunca entram no placar.

### Copa do Mundo Feminina - 2027 (`bolao/copafem2027/`)

- **Uma janela só**: os 48 placares de grupos e o bracket inteiro (M49–M64, com 3º lugar) até o
  prazo único antes da abertura (`stages.groupCutoffIso`); sem inscrição tardia.
- Grupos: exato 10 + resultado 5 / gols de um lado 1 (fórmula da Copa 2026; confirmada pelo
  Eduardo em 2026-12-07).
- Mata-mata: exato 10 / gols de um lado 1 pela vaga; classificado 5 pelo time (as quatro decisões
  acima). Bônus de pódio pelo time: campeã 25, vice 15, 3º 10, 4º 5.
- O bracket de cada um sai dos próprios palpites de grupo (2 por grupo, 3/1 pontos, critérios FIFA
  do regulamento 2027, art. 13.1: empatadas em pontos -> confronto direto (pontos, saldo, gols pró)
  antes do saldo e gols pró gerais; empate que o placar não decide, a entrada escolhe).
- Desempate: total → placares exatos → classificadas às oitavas → campeã → vice; persistindo, divide.

### Brasileirão - 2027 (`bolao/br2027/`)

- Sem mata-mata. Mesmas regras do BR2026 até aprovação: G4 posição exata 30/20/15/15, no G4 fora
  de posição 10; Z4 posição exata 12, no Z4 fora de posição 8; Sul-Americana (7º–12º) 8.
- Palpites fecham antes da 1ª rodada, temporada inteira (**PENDENTE DE APROVAÇÃO DO EDUARDO**).
