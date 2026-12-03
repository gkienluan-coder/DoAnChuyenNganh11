"""Tính lịch định kỳ. Module thuần Python (không phụ thuộc Flask/DB) nên dễ kiểm thử.

Ngày của lần thứ n luôn được tính từ start_date (không cộng dồn từ lần trước), nhờ đó
lịch hằng tháng không bị "trôi": 31/01 -> 28/02 -> 31/03 chứ không phải 31/01 -> 28/02 -> 28/03.
"""
import calendar
from datetime import date, timedelta

FREQUENCIES = ("daily", "weekly", "monthly", "yearly")
MAX_CATCHUP_PER_RUN = 366


def _add_months(start, months):
    total = start.month - 1 + months
    year = start.year + total // 12
    month = total % 12 + 1
    day = min(start.day, calendar.monthrange(year, month)[1])
    return date(year, month, day)


def occurrence(start, frequency, interval, n):
    """Ngày của lần thứ n (n = 0 là start_date). Trả None nếu vượt phạm vi ngày hợp lệ."""
    step = interval * n
    try:
        if frequency == "daily":
            return start + timedelta(days=step)
        if frequency == "weekly":
            return start + timedelta(weeks=step)
        if frequency == "monthly":
            return _add_months(start, step)
        if frequency == "yearly":
            return _add_months(start, 12 * step)
    except (OverflowError, ValueError):
        return None
    raise ValueError(f"Tần suất không hợp lệ: {frequency}")


def next_run(start, frequency, interval, run_count, end_date):
    """Ngày chạy kế tiếp, hoặc None nếu quy tắc đã kết thúc."""
    d = occurrence(start, frequency, interval, run_count)
    if d is None or (end_date is not None and d > end_date):
        return None
    return d


def due_occurrences(start, frequency, interval, run_count, end_date, today,
                    limit=MAX_CATCHUP_PER_RUN):
    """Các ngày đến hạn (<= today).

    Trả về (danh_sách_ngày, run_count_mới, next_run_date_mới hoặc None).
    Giới hạn `limit` ngày mỗi lần để tránh sinh quá nhiều giao dịch một lúc;
    phần còn lại sẽ được sinh ở lần chạy sau.
    """
    dates = []
    n = run_count
    while len(dates) < limit:
        d = next_run(start, frequency, interval, n, end_date)
        if d is None:
            return dates, n, None
        if d > today:
            return dates, n, d
        dates.append(d)
        n += 1
    return dates, n, next_run(start, frequency, interval, n, end_date)


def skip_past(start, frequency, interval, run_count, today, max_steps=100_000):
    """run_count mới sau khi bỏ qua mọi lần chạy trước `today` (dùng khi tiếp tục quy tắc tạm dừng)."""
    n = run_count
    for _ in range(max_steps):
        d = occurrence(start, frequency, interval, n)
        if d is None or d >= today:
            break
        n += 1
    return n
