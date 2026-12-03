// Os 20 clubes da Série A 2027 — displayName deve bater EXATAMENTE com a API bra.1 da ESPN.
//
// Composição (pesquisa de 2026-12-02, fontes em docs/bolao/2027_PLAN.md):
//   - 16 que ficaram na Série A 2026 (Z4 rebaixado: Botafogo, Internacional, Remo, Chapecoense);
//   - 4 promovidos da Série B 2026: Novorizontino (campeão), Juventude, Vila Nova e Fortaleza.
// PENDENTE (conferência antes de abrir palpites): o displayName exato dos 4 promovidos na ESPN
// bra.1 2027 só existe quando a ESPN publicar a temporada; o app já avisa no console qualquer time
// da ESPN sem correspondência aqui ("Time(s) da ESPN sem correspondência em DATA.teams").
// Nome novo da ESPN para um promovido NÃO muda esta lista: vira `--alias` do importador.
// TABELA 2027 (rodadas/datas/horários/estádios): NÃO fica aqui — entra em data/espn-normalized.json
// pelo importador `scripts/import_official.py` quando a CBF/ESPN publicar (docs/DATA_INTAKE.md).
window.BR2027_DATA = {
  teams: [
    "Athletico Paranaense",
    "Atlético-MG",
    "Bahia",
    "Corinthians",
    "Coritiba",
    "Cruzeiro",
    "Flamengo",
    "Fluminense",
    "Fortaleza",
    "Grêmio",
    "Juventude",
    "Mirassol",
    "Novorizontino",
    "Palmeiras",
    "Red Bull Bragantino",
    "Santos",
    "São Paulo",
    "Vasco da Gama",
    "Vila Nova",
    "Vitória",
  ],
};
