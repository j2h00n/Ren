"""진단검사 확률 실험실의 계산 전용 백엔드.

pywebview가 이 클래스의 공개 메서드를 JavaScript Promise API로 노출한다.
HTTP 서버나 소켓을 사용하지 않는다.
"""

from __future__ import annotations

import math


KNCSP = {
    "2020": {"RR": 11.17, "PPV": 2.77, "CDR": 3.10, "ICR": 1.57, "se": 68.93, "sp": 89.09},
    "2009": {"RR": 17.18, "PPV": 0.84, "CDR": 1.45, "ICR": 0.85, "se": 67.30, "sp": 82.93},
}


def phi(z: float) -> float:
    return 0.5 * (1.0 + math.erf(z / math.sqrt(2.0)))


class DiagnosticApi:
    def bayes(self, prevalence: float, sensitivity: float, specificity: float) -> dict:
        n = 1000.0
        diseased = n * prevalence
        tp = diseased * sensitivity
        fn = diseased - tp
        tn = (n - diseased) * specificity
        fp = n - diseased - tn
        ppv = tp / (tp + fp)
        npv = tn / (tn + fn)
        curve = []
        for i in range(181):
            log_p = -4.0 + i * (3.7 / 180.0)
            p = 10**log_p
            value = sensitivity * p / (sensitivity * p + (1 - specificity) * (1 - p))
            curve.append([log_p, value])
        return {
            "N": n, "D": diseased, "TP": tp, "FN": fn, "TN": tn, "FP": fp,
            "ppv": ppv, "npv": npv, "curve": curve,
        }

    def retest(self, prevalence, sensitivity, specificity, sensitivity2, specificity2):
        """Conditional independence; disease status stays fixed between tests."""
        if any(not math.isfinite(v) or not 0 <= v <= 1 for v in
               (prevalence, sensitivity, specificity, sensitivity2, specificity2)):
            raise ValueError("확률 범위 오류")
        branches = []
        for first in (True, False):
            d1 = prevalence * (sensitivity if first else 1 - sensitivity)
            h1 = (1 - prevalence) * (1 - specificity if first else specificity)
            for second in (True, False):
                d2 = d1 * (sensitivity2 if second else 1 - sensitivity2)
                h2 = h1 * (1 - specificity2 if second else specificity2)
                total = d2 + h2
                branches.append(dict(first=first, second=second,
                    firstPosterior=d1 / (d1 + h1) if d1 + h1 else None,
                    posterior=d2 / total if total else None,
                    probability=total, count=1000 * total, diseased=1000 * d2))
        return dict(prevalence=prevalence, branches=branches)

    def reconstruct(self, year: str) -> dict:
        d = KNCSP[str(year)]
        n = 1000.0
        pos = n * d["RR"] / 100
        neg = n - pos
        tp = d["CDR"]
        fp = pos - tp
        fn = d["ICR"] * neg / 1000
        tn = neg - fn
        return {
            "published": d, "N": n, "pos": pos, "neg": neg, "TP": tp, "FP": fp,
            "FN": fn, "TN": tn, "se": tp / (tp + fn) * 100,
            "sp": tn / (tn + fp) * 100, "ppv": tp / (tp + fp) * 100,
            "prev": (tp + fn) / n * 100,
            "naiveSe": d["CDR"] / (d["CDR"] + d["ICR"]) * 100,
        }

    def roc(self, separation: float, cutoff: float, prevalence: float, fn_weight: float) -> dict:
        sensitivity = 1 - phi(cutoff - separation)
        specificity = phi(cutoff)
        auc = phi(separation / math.sqrt(2))
        cost = 1000 * (prevalence * (1 - sensitivity) * fn_weight + (1 - prevalence) * (1 - specificity))
        best = {"cost": float("inf"), "x": 0.0, "se": 0.0, "sp": 0.0}
        curve = []
        i = 0
        x = -3.0
        while x <= 5.00001:
            se = 1 - phi(x - separation)
            sp = phi(x)
            if i % 4 == 0:
                curve.append([1 - sp, se])
            relative_cost = prevalence * (1 - se) * fn_weight + (1 - prevalence) * (1 - sp)
            if relative_cost < best["cost"]:
                best = {"cost": relative_cost, "x": x, "se": se, "sp": sp}
            x += 0.005
            i += 1
        return {"se": sensitivity, "sp": specificity, "auc": auc, "cost": cost, "best": best, "curve": curve}

    def bias(self, lead: float, slow: float, nonprogressive: float, effect: float,
             prevalence: float = 0.0044946, sensitivity: float = 0.6893, specificity: float = 0.8909,
             sensitivity2: float = 0.6893, specificity2: float = 0.8909, population: float = 100000) -> dict:
        # 진짜 양성: 실제 암이면서 1차·2차 검사가 모두 양성인 사람. 이들만 진단돼 치료받는다.
        # 생존율·사망률의 분모는 검진 표본이 아니라 실제 암 환자(실제 양성)다.
        both = next(b for b in self.retest(prevalence, sensitivity, specificity, sensitivity2, specificity2)["branches"]
                    if b["first"] and b["second"])
        diagnosed = both["diseased"] * population / 1000
        positive_both = both["count"] * population / 1000
        actual_positive = max(population * prevalence, 1e-9)  # 실제 암 환자 수
        true_positive_rate = diagnosed / actual_positive
        interval, soj_fast, soj_slow = 2, 0.5, 3.0
        p_fast, p_slow = min(1, soj_fast / interval), min(1, soj_slow / interval)
        # 5년 생존율 = 진짜 양성 비율 x 암사망 위험 감소. 위험 감소가 0이면 생존율도 0이다.
        survival = true_positive_rate * effect
        # 느린:빠른 종양 생존율 비를 80:30으로 나누되, 전체 평균은 survival이 되도록 보정한다.
        ratio = 0.80 / 0.30
        fast_survival = survival / (slow * ratio + (1 - slow))
        slow_survival = fast_survival * ratio
        types = [(slow, p_slow, slow_survival), (1 - slow, p_fast, fast_survival)]
        base_mix = sum(w * s for w, _, s in types)  # 편향 없는 진행암 전체 생존율

        detected = sum(w * p for w, p, _ in types)
        slow_share = slow * p_slow / max(detected, 1e-9)
        # 길이 편향: 검진 발견 진행암의 구성만 느린 종양 쪽으로 쏠린다.
        screen_mix = sum(w * p * s for w, p, s in types) / max(detected, 1e-9)

        def with_lead(s):
            return math.exp(math.log(s) / 5 * max(5 - lead, 0)) if s > 0 else 0.0
        # 선행시간: 진단 시점만 lead년 앞당기고 사망 시점은 그대로 둔다.
        lead_survival = sum(w * with_lead(s) for w, _, s in types)

        progressive = diagnosed * (1 - nonprogressive)
        detected_nonprogressive = diagnosed * nonprogressive
        screen_diagnoses = progressive + detected_nonprogressive
        # 과잉진단: 비진행성 병변(전원 생존)이 분모와 생존자에 함께 더해진다.
        over_survival = (progressive * base_mix + detected_nonprogressive) / max(screen_diagnoses, 1)
        # 합산: 모든 진행암 인원에 선행시간을 적용한 뒤 비진행성 병변을 추가한다.
        screen_progressive = sum(w * with_lead(s) for w, _, s in types)
        combined = (progressive * screen_progressive + detected_nonprogressive) / max(screen_diagnoses, 1)
        return {
            "combinedSurvival": combined,
            "diagnosed": diagnosed, "positiveBoth": positive_both, "population": population,
            "s5Effect": base_mix, "leadSurvival": lead_survival,
            "slowShare": slow_share, "baseMix": base_mix, "screenMix": screen_mix,
            "overSurvival": over_survival,
            "actualPositive": actual_positive,
            "pairs": [[base_mix * 100, lead_survival * 100], [base_mix * 100, screen_mix * 100], [base_mix * 100, over_survival * 100], [base_mix * 100, combined * 100]],
        }
