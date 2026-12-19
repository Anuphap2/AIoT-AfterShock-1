import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import export_primary as exporter  # noqa: E402

OUT = ROOT / 'output'
WORKER = ROOT.parent / 'backend-api' / 'src' / 'model'


def test_worker_assets_are_current_and_under_budget():
    for name in ('primary_model.json', 'primary_report.json'):
        assert (WORKER / name).read_bytes() == (OUT / name).read_bytes()
    assert (OUT / 'primary_model.json').stat().st_size < 150_000
    model = json.loads((OUT / 'primary_model.json').read_text())
    assert model['model'] == 'Random Forest + Spatial ETAS'
    assert model['minutes'] == [1, 3, 5, 15, 30, 60, 360, 720, 1440]
    assert len(model['low']) == 9 and len(model['high']) == 9
    assert isinstance(model['rfBlob'], str) and len(model['rfBlob']) > 10_000


def test_dashboard_uses_held_out_10y_rf_metrics_within_5pct_miss():
    current = json.loads((WORKER / 'primary_report.json').read_text())
    assert current['n'] == 1120
    assert current['trainingYears'] == 10
    assert current['minutes'] == [1, 3, 5, 15, 30, 60, 360, 720, 1440]
    walk_rf = current['walk']['rf']
    assert walk_rf['delays']['0']['confusion'] == dict(tn=170, tp=230, fp=712, fn=8)
    # Passes <=5% miss rate at 0, 1, and 5 min delivery delay and ECE < 5% on every round.
    for delay in ('0', '1', '5'):
        d = walk_rf['delays'][delay]
        cm = d['confusion']
        assert cm['fn'] / (cm['tp'] + cm['fn']) <= 0.05
        assert d['missed'] / d['events'] <= 0.05
    # Elevated tier is a high-precision actionable alert tier distinct from WATCH.
    elev = walk_rf['elevated']
    assert elev['confusion']['fp'] < walk_rf['delays']['0']['confusion']['fp'] * 0.20
    assert all(hi > lo for hi, lo in zip(current['high'], current['low'], strict=True))
    avg_elev_prec = sum(
        r['elevated']['tp'] / (r['elevated']['tp'] + r['elevated']['fp'])
        for r in walk_rf['rounds']
        if (r['elevated']['tp'] + r['elevated']['fp']) > 0
    ) / len(walk_rf['rounds'])
    assert avg_elev_prec >= 0.70
    assert all(r['ece'] < 0.05 for r in walk_rf['rounds'])
