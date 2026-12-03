import unittest
from datetime import date

from app.services.schedule import due_occurrences, next_run, occurrence, skip_past


class OccurrenceTests(unittest.TestCase):
    def test_monthly_clamps_to_month_end_without_drifting(self):
        start = date(2026, 1, 31)
        got = [occurrence(start, "monthly", 1, n) for n in range(4)]
        self.assertEqual(got, [date(2026, 1, 31), date(2026, 2, 28), date(2026, 3, 31), date(2026, 4, 30)])

    def test_monthly_leap_year(self):
        self.assertEqual(occurrence(date(2024, 1, 31), "monthly", 1, 1), date(2024, 2, 29))

    def test_monthly_interval_and_year_rollover(self):
        self.assertEqual(occurrence(date(2026, 11, 15), "monthly", 3, 1), date(2027, 2, 15))

    def test_weekly_and_daily(self):
        self.assertEqual(occurrence(date(2026, 1, 1), "weekly", 2, 1), date(2026, 1, 15))
        self.assertEqual(occurrence(date(2026, 1, 1), "daily", 10, 3), date(2026, 1, 31))

    def test_yearly_feb_29(self):
        start = date(2024, 2, 29)
        self.assertEqual(occurrence(start, "yearly", 1, 1), date(2025, 2, 28))
        self.assertEqual(occurrence(start, "yearly", 1, 4), date(2028, 2, 29))

    def test_out_of_range_returns_none(self):
        self.assertIsNone(occurrence(date(9999, 12, 31), "daily", 1, 1))

    def test_invalid_frequency(self):
        with self.assertRaises(ValueError):
            occurrence(date(2026, 1, 1), "hourly", 1, 1)


class DueTests(unittest.TestCase):
    def test_nothing_due_before_start(self):
        dates, count, nxt = due_occurrences(date(2026, 6, 1), "monthly", 1, 0, None, date(2026, 5, 31))
        self.assertEqual((dates, count, nxt), ([], 0, date(2026, 6, 1)))

    def test_catches_up_all_missed_runs(self):
        dates, count, nxt = due_occurrences(date(2026, 1, 31), "monthly", 1, 0, None, date(2026, 4, 30))
        self.assertEqual(dates, [date(2026, 1, 31), date(2026, 2, 28), date(2026, 3, 31), date(2026, 4, 30)])
        self.assertEqual(count, 4)
        self.assertEqual(nxt, date(2026, 5, 31))

    def test_second_run_same_day_is_empty(self):
        _, count, _ = due_occurrences(date(2026, 1, 1), "daily", 1, 0, None, date(2026, 1, 5))
        dates, count2, _ = due_occurrences(date(2026, 1, 1), "daily", 1, count, None, date(2026, 1, 5))
        self.assertEqual((dates, count2), ([], count))

    def test_stops_at_end_date(self):
        dates, _, nxt = due_occurrences(
            date(2026, 1, 1), "weekly", 1, 0, date(2026, 1, 15), date(2026, 3, 1)
        )
        self.assertEqual(dates, [date(2026, 1, 1), date(2026, 1, 8), date(2026, 1, 15)])
        self.assertIsNone(nxt)

    def test_catchup_limit_leaves_remainder_for_next_run(self):
        dates, _, nxt = due_occurrences(date(2020, 1, 1), "daily", 1, 0, None, date(2026, 1, 1), limit=10)
        self.assertEqual(len(dates), 10)
        self.assertEqual(nxt, date(2020, 1, 11))


class SkipTests(unittest.TestCase):
    def test_skip_past_ignores_missed_runs(self):
        n = skip_past(date(2026, 1, 1), "monthly", 1, 2, date(2026, 6, 10))
        self.assertEqual(occurrence(date(2026, 1, 1), "monthly", 1, n), date(2026, 7, 1))

    def test_skip_past_keeps_run_due_today(self):
        n = skip_past(date(2026, 1, 1), "monthly", 1, 0, date(2026, 6, 1))
        self.assertEqual(occurrence(date(2026, 1, 1), "monthly", 1, n), date(2026, 6, 1))

    def test_next_run_respects_end_date(self):
        self.assertIsNone(next_run(date(2026, 1, 1), "monthly", 1, 3, date(2026, 3, 31)))


if __name__ == "__main__":
    unittest.main()
