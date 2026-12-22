import math
import unittest

from backend import DiagnosticApi, phi

api = DiagnosticApi()


class BayesTest(unittest.TestCase):
    def test_counts_and_predictive_values(self):
        p, se, sp = 0.0045, 0.689, 0.891
        r = api.bayes(p, se, sp)
        self.assertAlmostEqual(r["TP"] + r["FN"], r["D"])
        self.assertAlmostEqual(r["TP"] + r["FN"] + r["TN"] + r["FP"], r["N"])
        self.assertAlmostEqual(r["ppv"], se * p / (se * p + (1 - sp) * (1 - p)))
        self.assertAlmostEqual(r["npv"], sp * (1 - p) / (sp * (1 - p) + (1 - se) * p))

    def test_ppv_rises_with_prevalence(self):
        values = [v for _, v in api.bayes(0.01, 0.7, 0.9)["curve"]]
        self.assertEqual(values, sorted(values))


class RetestTest(unittest.TestCase):
    def setUp(self):
        self.r = api.retest(0.0045, 0.689, 0.891, 0.8, 0.95)
        self.b = {(x["first"], x["second"]): x for x in self.r["branches"]}

    def test_probabilities_sum_to_one(self):
        self.assertAlmostEqual(sum(x["probability"] for x in self.r["branches"]), 1.0)

    def test_second_posterior_is_sequential_bayes(self):
        p1 = self.b[(True, True)]["firstPosterior"]
        se2, sp2 = 0.8, 0.95
        self.assertAlmostEqual(self.b[(True, True)]["posterior"],
                               p1 * se2 / (p1 * se2 + (1 - p1) * (1 - sp2)))

    def test_rejects_out_of_range(self):
        with self.assertRaises(ValueError):
            api.retest(1.5, 0.7, 0.9, 0.7, 0.9)


class RocTest(unittest.TestCase):
    def test_sensitivity_specificity_formulas(self):
        r = api.roc(1.73, 0.9, 0.0045, 30)
        self.assertAlmostEqual(r["se"], 1 - phi(0.9 - 1.73))
        self.assertAlmostEqual(r["sp"], phi(0.9))
        self.assertAlmostEqual(r["auc"], phi(1.73 / math.sqrt(2)))

    def test_cost_minimum_not_worse_than_current(self):
        r = api.roc(1.73, 0.9, 0.0045, 30)
        current = 0.0045 * (1 - r["se"]) * 30 + (1 - 0.0045) * (1 - r["sp"])
        self.assertLessEqual(r["best"]["cost"], current + 1e-9)


class BiasTest(unittest.TestCase):
    def test_survival_is_true_positive_rate_times_effect(self):
        for slow in (0.0, 0.3, 0.55, 0.9):
            r = api.bias(3, slow, 0.2, 0.45, 0.01, 0.8, 0.9, 0.7, 0.95, 100000)
            self.assertAlmostEqual(r["baseMix"], 0.8 * 0.7 * 0.45)
            self.assertAlmostEqual(r["s5Effect"], r["baseMix"])

    def test_no_effect_means_zero_survival_and_no_error(self):
        r = api.bias(3, 0.55, 0.2, 0.0)
        self.assertEqual(r["baseMix"], 0.0)
        self.assertEqual(r["leadSurvival"], 0.0)

    def test_no_bias_means_no_change(self):
        r = api.bias(0, 0, 0, 0)
        for base, biased in r["pairs"]:
            self.assertAlmostEqual(base, biased)

    def test_biases_raise_apparent_survival(self):
        r = api.bias(3, 0.55, 0.2, 0.45)
        for base, biased in r["pairs"]:
            self.assertGreater(biased, base)
        self.assertGreater(r["combinedSurvival"], max(r["leadSurvival"], r["overSurvival"]))

    def test_diagnosed_comes_from_both_tests(self):
        r = api.bias(3, 0.55, 0.2, 0.0, 0.01, 0.8, 0.9, 0.7, 0.95, 100000)
        self.assertAlmostEqual(r["diagnosed"], 100000 * 0.01 * 0.8 * 0.7)
        self.assertAlmostEqual(r["positiveBoth"], 100000 * (0.01 * 0.8 * 0.7 + 0.99 * 0.1 * 0.05))
        self.assertGreater(r["positiveBoth"], r["diagnosed"])

    def test_diagnosed_scales_with_population(self):
        a = api.bias(3, 0.55, 0.2, 0.0, population=1000)["diagnosed"]
        b = api.bias(3, 0.55, 0.2, 0.0, population=10000)["diagnosed"]
        self.assertAlmostEqual(b, a * 10)


if __name__ == "__main__":
    unittest.main()
