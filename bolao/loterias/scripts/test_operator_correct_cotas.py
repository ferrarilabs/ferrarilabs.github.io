#!/usr/bin/env python3
"""
Testes da correcao auditada de cotas (`operator_correct_cotas.py`).

Nenhum teste alcanca o banco: o PostgREST e um duble em memoria que entende so as quatro leituras
e o PATCH que o script faz. O que estes casos protegem: que a correcao so grave no estado exato que
o arquivo declara, que mude SO `cotas` daquela participacao, e que reexecutar nao grave nada.

Uso: python3 bolao/loterias/scripts/test_operator_correct_cotas.py
"""

import contextlib
import copy
import io
import json
import os
import re
import sys
import unittest

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)

import operator_correct_cotas as cc  # noqa: E402
import powerball_payment_writer as W  # noqa: E402

ARQUIVO = os.path.join(AQUI, "..", "operations", "corrections", "2027-01-01-amanda-quaresma-cotas.json")
VIRADA = "d-virada"


def correcao():
    with open(ARQUIVO, encoding="utf-8") as f:
        return json.load(f)


def estado(cotas_amanda=1, txns_amanda=(30.0,)):
    """Banco sintetico do sorteio de 2027-01-01: 10 pessoas com 1 cota / US$10 e Amanda."""
    nomes = [f"Participante {i}" for i in range(1, 11)] + ["Amanda Quaresma"]
    participants = [{"participant_id": f"p-{i}", "display_name": n} for i, n in enumerate(nomes)]
    participations = [{"participation_id": f"pa-{i}", "participant_id": f"p-{i}", "draw_id": VIRADA,
                       "cotas": 1} for i in range(10)]
    participations.append({"participation_id": "pa-amanda", "participant_id": "p-10", "draw_id": VIRADA,
                           "cotas": cotas_amanda})
    # Outra participacao dela, de outro sorteio, que a correcao nao pode tocar.
    participations.append({"participation_id": "pa-amanda-0801", "participant_id": "p-10", "draw_id": "d-0801",
                           "cotas": 1})
    transactions = [{"participation_id": f"pa-{i}", "amount": 10.0} for i in range(10)]
    transactions += [{"participation_id": "pa-amanda", "amount": a} for a in txns_amanda]
    transactions.append({"participation_id": "pa-amanda-0801", "amount": 20.0})
    return {"draws": [{"draw_id": VIRADA, "draw_date": "2027-01-01"}], "participants": participants,
            "participations": participations, "transactions": transactions}


class Formato(unittest.TestCase):
    def test_arquivo_versionado_e_valido(self):
        c = cc.valida_correcao(correcao())
        self.assertEqual((c["draw_date"], c["name"], c["expected"], c["set_cotas"]),
                         ("2027-01-01", "Amanda Quaresma", {"cotas": 1, "net_amount": 30}, 3))

    def test_chave_a_mais_reprova(self):
        for extra in ({"external_reference": "SYNTH-1"}, {"participation_id": "pa-x"}):
            with self.assertRaises(cc.OperatorError):
                cc.valida_correcao({**correcao(), **extra})

    def test_chave_a_menos_reprova(self):
        c = correcao()
        del c["reason"]
        with self.assertRaises(cc.OperatorError):
            cc.valida_correcao(c)

    def test_cotas_invalidas(self):
        for n in (0, -1, 2.5, True, "3"):
            with self.assertRaises(cc.OperatorError, msg=repr(n)):
                cc.valida_correcao({**correcao(), "set_cotas": n})


class Guarda(unittest.TestCase):
    def plano(self, e, c=None):
        return cc.planeja_correcao(cc.valida_correcao(c or correcao()), e, 1000)

    def test_estado_esperado_aplica_de_1_para_3(self):
        p = self.plano(estado())
        self.assertEqual((p["acao"], p["participation_id"], p["de"], p["para"], p["liquido_cents"]),
                         ("APLICAR", "pa-amanda", 1, 3, 3000))

    def test_ja_corrigida_e_idempotente(self):
        self.assertEqual(self.plano(estado(cotas_amanda=3))["acao"], "JA_APLICADA")
        self.assertEqual(self.plano(estado(cotas_amanda=3.0))["acao"], "JA_APLICADA")

    def test_liquido_diferente_reprova(self):
        for txns in ((10.0,), (30.0, 10.0), (30.0, -30.0), (20.0,)):
            with self.assertRaisesRegex(cc.OperatorError, "liquido", msg=str(txns)):
                self.plano(estado(txns_amanda=txns))

    def test_liquido_em_varias_transacoes_que_somam_30_passa(self):
        self.assertEqual(self.plano(estado(txns_amanda=(10.0, 20.0)))["acao"], "APLICAR")

    def test_cotas_diferentes_do_esperado_reprova(self):
        with self.assertRaisesRegex(cc.OperatorError, "cotas 2"):
            self.plano(estado(cotas_amanda=2))

    def test_correcao_incoerente_com_o_preco_reprova(self):
        with self.assertRaisesRegex(cc.OperatorError, "incoerente"):
            self.plano(estado(), {**correcao(), "set_cotas": 2})

    def test_nome_ambiguo_ou_ausente_reprova(self):
        e = estado()
        e["participants"].append({"participant_id": "p-dup", "display_name": "amanda  QUARESMA"})
        with self.assertRaisesRegex(cc.OperatorError, "2 participante"):
            self.plano(e)
        with self.assertRaisesRegex(cc.OperatorError, "0 participante"):
            self.plano(estado(), {**correcao(), "name": "Amanda"})

    def test_participacao_ausente_ou_duplicada_reprova(self):
        e = estado()
        e["participations"] = [pa for pa in e["participations"] if pa["participation_id"] != "pa-amanda"]
        with self.assertRaisesRegex(cc.OperatorError, "0 participacao"):
            self.plano(e)
        e = estado()
        e["participations"].append({"participation_id": "pa-2", "participant_id": "p-10", "draw_id": VIRADA,
                                    "cotas": 1})
        with self.assertRaisesRegex(cc.OperatorError, "2 participacao"):
            self.plano(e)

    def test_sorteio_ausente_reprova(self):
        e = estado()
        e["draws"] = []
        with self.assertRaisesRegex(cc.OperatorError, "0 sorteio"):
            self.plano(e)


class PostgRESTFalso(W.SupabasePaymentWriter):
    """Duble do PostgREST: entende as leituras filtradas e o PATCH guardado, mais nada."""

    def __init__(self, e):
        super().__init__(key="chave-sintetica-de-teste")
        self.e = copy.deepcopy(e)
        self.patches = []

    def _request(self, method, path, body=None, prefer=None):
        tabela, _, q = path.partition("?")
        filtros = dict(re.findall(r"(\w+)=(eq\.[^&]*|in\.\([^)]*\))", q))
        if method == "GET":
            linhas = {"lottery_draws": self.e["draws"], "lottery_participants": self.e["participants"],
                      "lottery_participations": self.e["participations"],
                      "lottery_payment_transactions": self.e["transactions"]}[tabela]
            for campo, f in filtros.items():
                valores = f[4:-1].split(",") if f.startswith("in.") else [f[3:]]
                linhas = [x for x in linhas if str(x.get(campo)) in valores]
            return copy.deepcopy(linhas)
        if method == "PATCH":
            assert tabela == "lottery_participations", tabela
            self.patches.append((path, body))
            pid = filtros["participation_id"][3:]
            de = float(filtros["cotas"][3:])
            alvo = [pa for pa in self.e["participations"]
                    if pa["participation_id"] == pid and float(pa["cotas"]) == de]
            for pa in alvo:
                pa.update(body)
            return copy.deepcopy(alvo)
        raise AssertionError(f"{method} {path} nao e operacao da correcao")


class Escrita(unittest.TestCase):
    def roda(self, falso, *args):
        orig = W.SupabasePaymentWriter
        W.SupabasePaymentWriter = lambda: falso
        try:
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                rc = cc.main(["--correction", ARQUIVO, *args])
            return rc, buf.getvalue()
        finally:
            W.SupabasePaymentWriter = orig

    def test_dry_run_nao_grava(self):
        falso = PostgRESTFalso(estado())
        rc, out = self.roda(falso)
        self.assertEqual(rc, 0)
        self.assertIn("DRY RUN", out)
        self.assertEqual(falso.patches, [])

    def test_apply_muda_so_cotas_daquela_participacao_e_reexecucao_e_noop(self):
        antes = estado()
        falso = PostgRESTFalso(antes)
        rc, out = self.roda(falso, "--apply")
        self.assertEqual(rc, 0, out)
        self.assertIn("APPLIED", out)
        self.assertEqual(len(falso.patches), 1)
        path, body = falso.patches[0]
        self.assertEqual(body, {"cotas": 3}, "o PATCH so pode levar `cotas`")
        self.assertIn("participation_id=eq.pa-amanda&cotas=eq.1", path, "guarda otimista no PATCH")
        # Nada alem de uma celula mudou.
        depois = falso.e
        mudou = [(a, b) for a, b in zip(antes["participations"], depois["participations"]) if a != b]
        self.assertEqual(mudou, [({**mudou[0][0]}, {**mudou[0][0], "cotas": 3})])
        self.assertEqual(antes["transactions"], depois["transactions"])
        self.assertEqual(antes["participants"], depois["participants"])

        rc, out = self.roda(falso, "--apply")
        self.assertEqual(rc, 0)
        self.assertIn("JA_APLICADA", out)
        self.assertEqual(len(falso.patches), 1, "reexecucao nao pode gravar")

    def test_estado_inesperado_nao_grava(self):
        falso = PostgRESTFalso(estado(txns_amanda=(30.0, 10.0)))
        rc, out = self.roda(falso, "--apply")
        self.assertEqual(rc, 2)
        self.assertIn("REJECTED", out)
        self.assertEqual(falso.patches, [])

    def test_alguem_mudou_no_meio_e_erro(self):
        falso = PostgRESTFalso(estado())
        with self.assertRaises(W.OperatorError):
            falso.atualiza_cotas("pa-amanda", 2, 3)  # guarda: lido 2, banco tem 1 -> 0 linhas
        self.assertEqual([pa["cotas"] for pa in falso.e["participations"] if pa["participation_id"] == "pa-amanda"],
                         [1])


class Workflow(unittest.TestCase):
    def test_correct_cotas_no_workflow_de_operador_com_dry_run_por_padrao(self):
        with open(os.path.join(AQUI, "..", "..", "..", ".github", "workflows", "powerball_record_payment.yml"),
                  encoding="utf-8") as f:
            wf = f.read()
        self.assertIn("correct_cotas", wf)
        self.assertIn("operator_correct_cotas.py", wf)
        self.assertRegex(wf, r"apply:\n\s+description: [^\n]*\n\s+type: boolean\n\s+default: false")
        self.assertIn("bolao/loterias/operations/corrections/*.json", wf)


if __name__ == "__main__":
    unittest.main(verbosity=1)
