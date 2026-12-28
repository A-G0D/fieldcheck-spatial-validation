"""Independent dense-solve check of all outer GP predictions and uncertainties."""
import json
import sys
import numpy as np

report = json.load(open(sys.argv[1]))
for method in ("blocked", "random"):
    rows = report[method]["rows"]
    for fold in report[method]["folds"]:
        train = [r for r in rows if r["id"] in fold["train"]]
        held = [r for r in rows if r["id"] in fold["test"]]
        p = fold["params"]
        coords = np.array([[r["x"], r["y"]] for r in train + held])
        t = np.sqrt(3) * np.linalg.norm(coords[:, None] - coords, axis=-1) / p["range"]
        K = (1+t) * np.exp(-t) + np.eye(len(t)) * p["noise"]
        n = len(train)
        cross = K[:n, n:]
        solve = lambda b: np.linalg.solve(K[:n, :n], b)
        ones = np.ones(n)
        y = np.array([r["value"] for r in train])
        mu = ones @ solve(y) / (ones @ solve(ones))
        var = (y-mu) @ solve(y-mu) / n
        pred = mu + cross.T @ solve(y-mu)
        v = K[n:, n:] - cross.T @ solve(cross)
        vdiag = np.diag(v) + (1 - cross.T @ solve(ones))**2/(ones @ solve(ones))
        np.testing.assert_allclose(pred, [r["predictions"]["gp"] for r in held], atol=1e-8, rtol=0)
        np.testing.assert_allclose(np.sqrt(var*vdiag), [r["sd"] for r in held], atol=1e-8, rtol=0)
    print(method, len(rows), "GP means and standard deviations match NumPy")
