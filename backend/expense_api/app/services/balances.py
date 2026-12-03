from decimal import Decimal

from sqlalchemy import func

from ..extensions import db
from ..models import EXPENSE, INCOME, Transaction

CENT = Decimal("0.01")


def to_decimal(value):
    if value is None:
        return Decimal("0.00")
    return Decimal(str(value)).quantize(CENT)


def wallet_totals(user_id):
    """{wallet_id: {"income": Decimal, "expense": Decimal}} cho mọi ví của người dùng."""
    rows = (
        db.session.query(Transaction.wallet_id, Transaction.type, func.sum(Transaction.amount))
        .filter(Transaction.user_id == user_id)
        .group_by(Transaction.wallet_id, Transaction.type)
        .all()
    )
    totals = {}
    for wallet_id, type_, total in rows:
        totals.setdefault(wallet_id, {INCOME: Decimal("0.00"), EXPENSE: Decimal("0.00")})
        totals[wallet_id][type_] = to_decimal(total)
    return totals


def wallet_balance(wallet, totals):
    """Số dư = số dư ban đầu + tổng thu - tổng chi (đúng công thức mục 3.4 của đề tài)."""
    t = totals.get(wallet.id, {})
    return to_decimal(wallet.initial_balance) + t.get(INCOME, Decimal("0")) - t.get(EXPENSE, Decimal("0"))
