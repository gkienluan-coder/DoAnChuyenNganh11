from datetime import date
from decimal import Decimal

from flask import Blueprint, g, jsonify, request
from sqlalchemy import func

from ..extensions import db
from ..models import EXPENSE, INCOME, TRANSACTION_TYPES, Transaction
from ..security import get_owned_or_404, login_required
from ..validation import (
    get_json_body,
    invalid,
    load_wallet_and_category,
    parse_amount,
    parse_choice,
    parse_date,
    parse_id,
    parse_month,
    parse_text,
)

bp = Blueprint("transactions", __name__, url_prefix="/api/transactions")


def _filters(user_id):
    query = Transaction.query.filter_by(user_id=user_id)
    type_ = request.args.get("type")
    if type_ is not None:
        query = query.filter_by(type=parse_choice(type_, "type", "Loại", TRANSACTION_TYPES))
    for field in ("category_id", "wallet_id"):
        raw_id = request.args.get(field)
        if raw_id is not None:
            value = _query_integer(field, default=1, minimum=1)
            query = query.filter(getattr(Transaction, field) == value)
    month = request.args.get("month")
    if month is not None:
        start, end = parse_month(month)
        query = query.filter(Transaction.occurred_on >= start, Transaction.occurred_on < end)
    search = request.args.get("q")
    if search:
        escaped = search.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        query = query.filter(Transaction.note.ilike(f"%{escaped}%", escape="\\"))
    return query


@bp.get("")
@login_required
def list_transactions():
    query = _filters(g.user.id)
    page = _query_integer("page", default=1, minimum=1)
    per_page = _query_integer("per_page", default=20, minimum=1, maximum=100)
    total = query.count()
    income, expense = (
        query.with_entities(
            func.coalesce(
                func.sum(db.case((Transaction.type == INCOME, Transaction.amount), else_=0)), 0
            ),
            func.coalesce(
                func.sum(db.case((Transaction.type == EXPENSE, Transaction.amount), else_=0)), 0
            ),
        )
        .one()
    )
    items = (
        query.order_by(Transaction.occurred_on.desc(), Transaction.id.desc())
        .offset((page - 1) * per_page)
        .limit(per_page)
        .all()
    )
    income, expense = Decimal(str(income)), Decimal(str(expense))
    pages = (total + per_page - 1) // per_page
    return jsonify(
        {
            "items": [item.to_dict() for item in items],
            "total": total,
            "page": page,
            "per_page": per_page,
            "pages": pages,
            "summary": {
                "income": f"{income:.2f}",
                "expense": f"{expense:.2f}",
                "net": f"{income - expense:.2f}",
            },
        }
    )


def _query_integer(name, default, minimum, maximum=None):
    raw = request.args.get(name)
    if raw is None:
        return default
    try:
        value = int(raw)
    except ValueError:
        raise invalid(name, f"Tham số {name} phải là số nguyên.")
    if value < minimum or (maximum is not None and value > maximum):
        bounds = f"{minimum}–{maximum}" if maximum is not None else f"từ {minimum}"
        raise invalid(name, f"Tham số {name} phải nằm trong khoảng {bounds}.")
    return value


@bp.post("")
@login_required
def create_transaction():
    data = get_json_body()
    type_ = parse_choice(data.get("type"), "type", "Loại", TRANSACTION_TYPES)
    wallet_id = parse_id(data.get("wallet_id"), "wallet_id", "Ví")
    category_id = parse_id(data.get("category_id"), "category_id", "Danh mục")
    amount = parse_amount(data.get("amount"), "amount")
    occurred_on = parse_date(data.get("occurred_on", date.today().isoformat()), "occurred_on")
    note = parse_text(data.get("note"), "note", "Ghi chú", 1000, required=False)
    load_wallet_and_category(g.user.id, wallet_id, category_id, type_)

    transaction = Transaction(
        user_id=g.user.id,
        wallet_id=wallet_id,
        category_id=category_id,
        type=type_,
        amount=amount,
        occurred_on=occurred_on,
        note=note,
    )
    db.session.add(transaction)
    db.session.commit()
    return jsonify(transaction.to_dict()), 201


@bp.get("/<int:transaction_id>")
@login_required
def get_transaction(transaction_id):
    transaction = get_owned_or_404(Transaction, transaction_id, "Không tìm thấy giao dịch.")
    return jsonify(transaction.to_dict())


@bp.route("/<int:transaction_id>", methods=["PATCH", "PUT"])
@login_required
def update_transaction(transaction_id):
    transaction = get_owned_or_404(Transaction, transaction_id, "Không tìm thấy giao dịch.")
    data = get_json_body()
    type_ = (
        parse_choice(data["type"], "type", "Loại", TRANSACTION_TYPES)
        if "type" in data
        else transaction.type
    )
    wallet_id = (
        parse_id(data["wallet_id"], "wallet_id", "Ví")
        if "wallet_id" in data
        else transaction.wallet_id
    )
    category_id = (
        parse_id(data["category_id"], "category_id", "Danh mục")
        if "category_id" in data
        else transaction.category_id
    )
    load_wallet_and_category(g.user.id, wallet_id, category_id, type_)

    if "amount" in data:
        transaction.amount = parse_amount(data["amount"], "amount")
    if "occurred_on" in data:
        transaction.occurred_on = parse_date(data["occurred_on"], "occurred_on")
    if "note" in data:
        transaction.note = parse_text(data["note"], "note", "Ghi chú", 1000, required=False)
    transaction.type = type_
    transaction.wallet_id = wallet_id
    transaction.category_id = category_id
    db.session.commit()
    return jsonify(transaction.to_dict())


@bp.delete("/<int:transaction_id>")
@login_required
def delete_transaction(transaction_id):
    transaction = get_owned_or_404(Transaction, transaction_id, "Không tìm thấy giao dịch.")
    db.session.delete(transaction)
    db.session.commit()
    return "", 204
