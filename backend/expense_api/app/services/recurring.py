from datetime import date

from ..extensions import db
from ..models import RecurringTransaction, Transaction
from .schedule import due_occurrences


def generate_for_rule(rule, today):
    """Sinh các giao dịch đến hạn của một quy tắc. Trả về số giao dịch đã tạo (chưa commit)."""
    if not rule.is_active or rule.next_run_date is None or rule.next_run_date > today:
        return 0
    dates, run_count, next_date = due_occurrences(
        rule.start_date, rule.frequency, rule.interval, rule.run_count, rule.end_date, today
    )
    for d in dates:
        db.session.add(
            Transaction(
                user_id=rule.user_id,
                wallet_id=rule.wallet_id,
                category_id=rule.category_id,
                recurring_id=rule.id,
                type=rule.type,
                amount=rule.amount,
                occurred_on=d,
                note=rule.note,
            )
        )
    rule.run_count = run_count
    rule.next_run_date = next_date
    return len(dates)


def generate_due(user_id=None, today=None):
    """Sinh giao dịch cho mọi quy tắc đến hạn (của một người dùng hoặc toàn hệ thống).

    Idempotent: chạy lại nhiều lần trong cùng ngày không sinh trùng.
    Trả về (số quy tắc đã chạy, số giao dịch đã tạo). Người gọi chịu trách nhiệm commit.
    """
    today = today or date.today()
    query = RecurringTransaction.query.filter(
        RecurringTransaction.is_active.is_(True),
        RecurringTransaction.next_run_date.isnot(None),
        RecurringTransaction.next_run_date <= today,
    )
    if user_id is not None:
        query = query.filter(RecurringTransaction.user_id == user_id)
    rules = query.with_for_update().all()  # khóa dòng trên MySQL để tránh chạy song song

    created = 0
    touched = 0
    for rule in rules:
        n = generate_for_rule(rule, today)
        if n:
            touched += 1
            created += n
    return touched, created
