import sys
from pathlib import Path
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from check_month import inspect_month, PLATFORMS


class Coverage(unittest.TestCase):
    def test_partial_and_complete(self):
        prev = [(202610, p, 1000, 100) for p in PLATFORMS]
        self.assertEqual(len(inspect_month(prev + [(202611, 'douyin', 20, 19)], 202611)), 3)
        full = prev + [(202611, p, 950, 98) for p in PLATFORMS]
        self.assertFalse(inspect_month(full, 202611))
        self.assertEqual(len(inspect_month(full + [(202611, 'jd', 940, 5)], 202611)), 1)

    def test_new_year(self):
        complete = [(month, p, 100, 95) for p in PLATFORMS for month in (202612, 202701)]
        self.assertFalse(inspect_month(complete, 202701))
