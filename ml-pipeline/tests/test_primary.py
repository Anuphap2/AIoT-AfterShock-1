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
    assert model['model'] == 'LogReg-55 + Spatial ETAS + b-positive'
    assert model['minutes'] == [1, 3, 5, 15, 30, 60, 360, 720, 1440]
    assert len(model['low']) == 9 and len(model['high']) == 9
    assert len(model['weights']) == 9 and all(len(w) == 55 for w in model['weights'])
    assert len(model['bias']) == 9


def test_dashboard_uses_held_out_10y_rf_metrics_within_5pct_miss():
    current = json.loads((WORKER / 'primary_report.json').read_text())
    assert current['n'] == 1120
    assert current['trainingYears'] == 10
    assert current['minutes'] == [1, 3, 5, 15, 30, 60, 360, 720, 1440]
    walk_primary = current['walk']['rf']
    assert walk_primary['delays']['0']['confusion'] == dict(tn=142, tp=233, fp=740, fn=5)
    # Passes <=5% miss rate at 0, 1, and 5 min delivery delay and ECE < 5% on every round.
    for delay in ('0', '1', '5'):
        d = walk_primary['delays'][delay]
        cm = d['confusion']
        assert cm['fn'] / (cm['tp'] + cm['fn']) <= 0.05
        assert d['missed'] / d['events'] <= 0.05
    # Elevated tier is a high-precision actionable alert tier distinct from WATCH.
    elev = walk_primary['elevated']
    assert elev['confusion']['fp'] < walk_primary['delays']['0']['confusion']['fp'] * 0.20
    assert all(hi > lo for hi, lo in zip(current['high'], current['low'], strict=True))
    avg_elev_prec = sum(
        r['elevated']['tp'] / (r['elevated']['tp'] + r['elevated']['fp'])
        for r in walk_primary['rounds']
        if (r['elevated']['tp'] + r['elevated']['fp']) > 0
    ) / len(walk_primary['rounds'])
    assert avg_elev_prec >= 0.70
    assert all(r['ece'] < 0.05 for r in walk_primary['rounds'])


def test_elevated_latch_report_matches_primary_and_improves_coverage():
    primary = json.loads((WORKER / 'primary_report.json').read_text(encoding='utf-8'))
    latch = json.loads((OUT / 'elevated_latch_report.json').read_text(encoding='utf-8'))
    assert latch['latchWindowSemantics'] == 'origin_plus_48h'
    assert latch['n'] == 1120
    assert latch['high'] == primary['high']

    for mode in ('walk', 'fixed'):
        u0 = latch[mode]['unlatched']['0']
        l0 = latch[mode]['latched']['0']
        assert u0['confusion'] == primary[mode]['rf']['elevated']['confusion']
        assert l0['confusion']['fp'] == u0['confusion']['fp']
        assert l0['confusion']['tp'] > u0['confusion']['tp']
        assert l0['missed'] < u0['missed']

    assert latch['walk']['latched']['0']['confusion'] == dict(tn=834, tp=126, fp=48, fn=112)
    assert latch['walk']['latched']['0']['missed'] == 162
    assert latch['fixed']['latched']['0']['confusion']['tp'] == 126
    assert latch['fixed']['latched']['0']['missed'] == 163
