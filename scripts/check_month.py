"""Reject partial latest months before building any public monthly aggregates."""
import datetime as dt
import json
import sys
from pathlib import Path

TABLES = ("industry", "brand", "item", "shop")
PLATFORMS = ("tmall", "jd", "douyin")


def inspect_month(rows, target):
    """Check all three platforms against the previous month's rows and paths."""
    year, month = divmod(target, 100)
    previous = (year - 1) * 100 + 12 if month == 1 else target - 1
    counts = {(ym, plat): (n, paths) for ym, plat, n, paths in rows}
    problems = []
    for plat in PLATFORMS:
        current = counts.get((target, plat), (0, 0))
        baseline = counts.get((previous, plat), (0, 0))
        # This is an anomaly threshold for review, not a correction factor.
        if min(current) <= 0 or min(baseline) <= 0 or any(
            now < 0.6 * old for now, old in zip(current, baseline)
        ):
            problems.append(f"{plat} {previous} {baseline} -> {target} {current}")
    return problems


def check():
    from extract import connect, scalar
    from package_data import shift

    today = dt.datetime.now(dt.timezone(dt.timedelta(hours=8)))
    target = shift(today.year * 100 + today.month, -1)
    manifest = Path(__file__).resolve().parents[1] / 'data' / 'manifest.json'
    last = json.loads(manifest.read_bytes())['last'] if manifest.exists() else target
    if last > target:
        raise SystemExit("Refusing to roll back a published month")
    first = min(shift(last, 1), target)
    db = connect(json.load(sys.stdin))
    try:
        for table in TABLES:
            rows = scalar(db, f"""
                SELECT y_m, plat, COUNT(*), COUNT(DISTINCT jq_cate1,jq_cate2,jq_cate3)
                FROM jq_sale_{table}_m WHERE y_m BETWEEN {shift(first, -1)} AND {target}
                GROUP BY y_m, plat
            """)
            month = first
            while month <= target:
                problems = inspect_month(rows, month)
                if problems:
                    raise SystemExit(f"Incomplete {table} data: " + ", ".join(problems))
                month = shift(month, 1)
        print(target)
    finally:
        db.close()


if __name__ == "__main__":
    check()
