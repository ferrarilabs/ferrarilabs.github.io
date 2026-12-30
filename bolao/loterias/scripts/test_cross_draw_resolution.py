"""
test_cross_draw_resolution.py — resolucao de contato entre sorteios.

O segredo e {draw_id: {nome: {campos}}}. Um sorteio novo no data.js sem a entrada correspondente
no segredo produz RESOLVED = 0 e bloqueia o envio inteiro -- silenciosamente, ate alguem olhar o
log. Foi o que o preflight de 2026-08-10 encontrou.

Como o endereco de uma pessoa nao muda entre sorteios, os nomes faltantes sao resolvidos pelas
entradas dos outros sorteios. A propriedade que torna isso seguro, e que estes testes protegem:
ENDERECO DIVERGENTE ENTRE SORTEIOS NAO E RESOLVIDO. Adivinhar mandaria o resultado de dinheiro
real para o endereco errado.

Executar: POWERBALL_TEST_RUN=1 python3 test_cross_draw_resolution.py
"""

import json
import os
import sys
import unittest

os.environ["POWERBALL_TEST_RUN"] = "1"
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import send_result_email as S

# Fixtures com dominio reservado (RFC 2606) -- nunca um endereco real.
ANA = "ana@example.invalid"
BRUNO = "bruno@example.invalid"


# Sorteio que NUNCA existira no data.js.
#
# Estes casos exercitam a resolucao cruzada quando o sorteio alvo nao tem participacao canonica
# -- e para isso o id precisa nao existir. Antes era "2026-08-12", que era inexistente no dia em
# que os testes foram escritos e virou um sorteio REAL no dia seguinte, com 7 participantes. Os
# testes passaram a falhar sozinhos: o filtro por participacao, funcionando corretamente,
# descartava Ana e Bruno.
#
# Um id datado dentro do horizonte da competicao vira dado real mais cedo ou mais tarde.
SORTEIO_INEXISTENTE = "2099-12-31"


def segredo(d):
    os.environ["POWERBALL_PRIVATE_PARTICIPANT_DATA"] = json.dumps(d)


class ResolucaoEntreSorteios(unittest.TestCase):
    def tearDown(self):
        os.environ.pop("POWERBALL_PRIVATE_PARTICIPANT_DATA", None)

    def nomes(self, participantes):
        return {p.get("name") or p.get("nome") for p in participantes or []}

    def test_entrada_propria_tem_prioridade(self):
        segredo({SORTEIO_INEXISTENTE: {"Ana": {"email": ANA}},
                 "2026-08-10": {"Ana": {"email": "antigo@example.invalid"}}})
        r = S.load_participants_from_private_env(SORTEIO_INEXISTENTE)
        self.assertEqual([p["email"] for p in r], [ANA],
                         "existindo entrada propria, nao se olha para outros sorteios")

    def test_sorteio_sem_entrada_resolve_pelos_outros(self):
        segredo({"2026-08-08": {"Ana": {"email": ANA}, "Bruno": {"email": BRUNO}}})
        r = S.load_participants_from_private_env(SORTEIO_INEXISTENTE)
        self.assertEqual(self.nomes(r), {"Ana", "Bruno"},
                         "sorteio novo sem entrada no segredo tem de resolver pelos anteriores")

    def test_endereco_divergente_nao_e_resolvido(self):
        """A propriedade central: na duvida, ninguem e escolhido."""
        segredo({"2026-08-05": {"Ana": {"email": ANA}},
                 "2026-08-08": {"Ana": {"email": "outro@example.invalid"}}})
        r = S.load_participants_from_private_env(SORTEIO_INEXISTENTE)
        self.assertEqual(self.nomes(r), set(),
                         "endereco divergente entre sorteios nao pode ser adivinhado")

    def test_divergencia_de_um_nao_derruba_os_demais(self):
        segredo({"2026-08-05": {"Ana": {"email": ANA}, "Bruno": {"email": BRUNO}},
                 "2026-08-08": {"Ana": {"email": "outro@example.invalid"}}})
        r = S.load_participants_from_private_env(SORTEIO_INEXISTENTE)
        self.assertEqual(self.nomes(r), {"Bruno"},
                         "so o nome ambiguo fica de fora")

    def test_endereco_repetido_em_varios_sorteios_e_consistente(self):
        segredo({"2026-08-03": {"Ana": {"email": ANA}},
                 "2026-08-05": {"Ana": {"email": ANA}},
                 "2026-08-08": {"Ana": {"email": ANA}}})
        r = S.load_participants_from_private_env(SORTEIO_INEXISTENTE)
        self.assertEqual([p["email"] for p in r], [ANA],
                         "mesmo endereco repetido nao e divergencia")

    def test_segredo_vazio_nao_inventa_ninguem(self):
        segredo({})
        self.assertEqual(S.load_participants_from_private_env(SORTEIO_INEXISTENTE) or [], [])

    def test_nome_sem_email_nao_e_resolvido(self):
        segredo({"2026-08-08": {"Ana": {"cotas": 2}}})
        self.assertEqual(self.nomes(S.load_participants_from_private_env(SORTEIO_INEXISTENTE)), set())

    def test_nao_resolve_quem_nao_participa_do_sorteio(self):
        """REGRESSAO 2026-08-11 — o superconjunto que bloqueou o e-mail do sorteio de 08/10.

        A resolucao cruzada colhia TODO nome presente em qualquer outra entrada do segredo, e nao
        apenas os nomes que ESTE sorteio espera. Em producao devolveu 16 contatos para um sorteio
        de 15 participantes; o portao TUDO-OU-NADA do `build_send_plan` recusou o envio inteiro
        com "1 contato(s) que NAO participam deste sorteio" e ZERO e-mails sairam no dia seguinte
        ao sorteio.

        Os testes anteriores deste arquivo nao pegavam isso porque todos usam um `draw_id` que
        nao existe no data.js -- sem participacao canonica nao ha o que filtrar, e o defeito
        ficava invisivel. Aqui o sorteio alvo EXISTE e tem participacao definida.
        """
        original = S.DRAWS
        S.DRAWS = {"powerball": [{"id": SORTEIO_INEXISTENTE, "gameType": "powerball",
                                  "participants": [{"name": "Ana"}]}]}
        try:
            segredo({"2026-08-08": {"Ana": {"email": ANA}, "Bruno": {"email": BRUNO}}})
            r = S.load_participants_from_private_env(SORTEIO_INEXISTENTE)
            self.assertEqual(
                self.nomes(r), {"Ana"},
                "Bruno nao participa de 2026-08-12; resolver o contato dele transforma o "
                "conjunto num superconjunto e o portao TUDO-OU-NADA bloqueia o envio inteiro")
        finally:
            S.DRAWS = original

    def test_suplemento_nao_cancela_a_resolucao_cruzada(self):
        """REGRESSAO 2026-08-11 — medida EM PRODUCAO, causada por mim.

        O segredo suplementar (`POWERBALL_PRIVATE_CONTACTS_EXTRA`) existe para acrescentar quem
        entrou depois da ultima escrita do segredo principal, que so pode ser ESCRITO, nunca lido.

        A primeira versao aplicava o suplemento ANTES, sobre o dicionario inteiro. O sorteio novo
        nao tem entrada propria no segredo -- entao o suplemento CRIAVA uma, com uma pessoa so.
        `draw_entries` deixava de ser vazio, a resolucao entre sorteios era PULADA, e o preflight
        de producao caiu de 9/9 para 1/10:

            EXPECTED = 10  RESOLVED = 1  MISSING = [os outros nove]

        Acrescentar um contato apagou nove. O suplemento tem de ser ADITIVO de verdade: entra
        depois de todas as fontes canonicas terem falado, e so onde ainda falta.
        """
        original = S.DRAWS
        S.DRAWS = {"powerball": [{"id": SORTEIO_INEXISTENTE, "gameType": "powerball",
                                  "participants": [{"name": "Ana"}, {"name": "Bruno"},
                                                   {"name": "Novato"}]}]}
        os.environ["POWERBALL_PRIVATE_CONTACTS_EXTRA"] = json.dumps(
            {"Novato": "novato@example.invalid"})
        try:
            # Ana e Bruno so existem em OUTRO sorteio: dependem da resolucao cruzada.
            segredo({"2026-08-08": {"Ana": {"email": ANA}, "Bruno": {"email": BRUNO}}})
            r = S.load_participants_from_private_env(SORTEIO_INEXISTENTE)
            self.assertEqual(self.nomes(r), {"Ana", "Bruno", "Novato"},
                             "o suplemento cancelou a resolucao entre sorteios — acrescentar um "
                             "contato nao pode apagar os outros")
        finally:
            os.environ.pop("POWERBALL_PRIVATE_CONTACTS_EXTRA", None)
            S.DRAWS = original

    def test_suplemento_nunca_vence_o_segredo_canonico(self):
        """O principal e a fonte canonica; o suplemento so preenche buraco."""
        original = S.DRAWS
        S.DRAWS = {"powerball": [{"id": SORTEIO_INEXISTENTE, "gameType": "powerball",
                                  "participants": [{"name": "Ana"}]}]}
        os.environ["POWERBALL_PRIVATE_CONTACTS_EXTRA"] = json.dumps(
            {"Ana": "impostor@example.invalid"})
        try:
            segredo({SORTEIO_INEXISTENTE: {"Ana": {"email": ANA}}})
            r = S.load_participants_from_private_env(SORTEIO_INEXISTENTE)
            self.assertEqual([p["email"] for p in r], [ANA],
                             "o suplemento sobrescreveu o endereco canonico")
        finally:
            os.environ.pop("POWERBALL_PRIVATE_CONTACTS_EXTRA", None)
            S.DRAWS = original

    def test_suplemento_ignora_quem_nao_joga_o_sorteio(self):
        original = S.DRAWS
        S.DRAWS = {"powerball": [{"id": SORTEIO_INEXISTENTE, "gameType": "powerball",
                                  "participants": [{"name": "Ana"}]}]}
        os.environ["POWERBALL_PRIVATE_CONTACTS_EXTRA"] = json.dumps(
            {"Nao Participa": "x@example.invalid"})
        try:
            segredo({SORTEIO_INEXISTENTE: {"Ana": {"email": ANA}}})
            r = S.load_participants_from_private_env(SORTEIO_INEXISTENTE)
            self.assertEqual(self.nomes(r), {"Ana"},
                             "o suplemento injetou alguem que nao joga este sorteio")
        finally:
            os.environ.pop("POWERBALL_PRIVATE_CONTACTS_EXTRA", None)
            S.DRAWS = original

    def test_segundo_segredo_suplementar_acrescenta_sem_apagar_o_primeiro(self):
        """Segredo nao se le: um contato novo vai em POWERBALL_PRIVATE_CONTACTS_EXTRA_2."""
        original = S.DRAWS
        S.DRAWS = {"powerball": [{"id": SORTEIO_INEXISTENTE, "gameType": "powerball",
                                  "participants": [{"name": "Ana"}, {"name": "Novato"},
                                                   {"name": "Outro"}]}]}
        os.environ["POWERBALL_PRIVATE_CONTACTS_EXTRA"] = json.dumps(
            {"Novato": "novato@example.invalid"})
        os.environ["POWERBALL_PRIVATE_CONTACTS_EXTRA_2"] = json.dumps(
            {"Outro": "outro@example.invalid", "Novato": "impostor@example.invalid"})
        try:
            segredo({SORTEIO_INEXISTENTE: {"Ana": {"email": ANA}}})
            r = {p["name"]: p["email"] for p in S.load_participants_from_private_env(SORTEIO_INEXISTENTE)}
            self.assertEqual(r, {"Ana": ANA, "Novato": "novato@example.invalid",
                                 "Outro": "outro@example.invalid"})
        finally:
            os.environ.pop("POWERBALL_PRIVATE_CONTACTS_EXTRA", None)
            os.environ.pop("POWERBALL_PRIVATE_CONTACTS_EXTRA_2", None)
            S.DRAWS = original

    def test_quarto_segredo_suplementar_acrescenta_e_nunca_vence_os_anteriores(self):
        """2026-12-30: o 4o lote (EXTRA_4) acrescenta quem faltava; quem ja tem contato num lote
        anterior ou no segredo canonico mantem o endereco de la."""
        original = S.DRAWS
        S.DRAWS = {"powerball": [{"id": SORTEIO_INEXISTENTE, "gameType": "powerball",
                                  "participants": [{"name": "Ana"}, {"name": "Novato"},
                                                   {"name": "Tardio"}]}]}
        os.environ["POWERBALL_PRIVATE_CONTACTS_EXTRA_3"] = json.dumps(
            {"Novato": "novato@example.invalid"})
        os.environ["POWERBALL_PRIVATE_CONTACTS_EXTRA_4"] = json.dumps(
            {"Tardio": "tardio@example.invalid", "Novato": "impostor@example.invalid",
             "Ana": "impostora@example.invalid"})
        try:
            segredo({SORTEIO_INEXISTENTE: {"Ana": {"email": ANA}}})
            r = {p["name"]: p["email"] for p in S.load_participants_from_private_env(SORTEIO_INEXISTENTE)}
            self.assertEqual(r, {"Ana": ANA, "Novato": "novato@example.invalid",
                                 "Tardio": "tardio@example.invalid"})
        finally:
            os.environ.pop("POWERBALL_PRIVATE_CONTACTS_EXTRA_3", None)
            os.environ.pop("POWERBALL_PRIVATE_CONTACTS_EXTRA_4", None)
            S.DRAWS = original

    def test_fixtures_nao_usam_dominio_real(self):
        """Gate de PII sobre este proprio arquivo: ja flagrei fixture com dominio real duas vezes."""
        src = open(__file__, encoding="utf-8").read()
        import re
        for dominio in set(re.findall(r"@([a-z0-9.\-]+)", src)):
            self.assertTrue(dominio.endswith(".invalid") or dominio.endswith("example.com"),
                            f"fixture usa dominio real: {dominio}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
