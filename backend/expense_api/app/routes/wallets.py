from decimal import Decimal

from flask import Blueprint, g, jsonify

from ..errors import ApiError
from ..extensions import db
from ..models import RecurringTransaction, Transaction, Wallet, money
from ..security import get_owned_or_404, login_required
from ..services.balances import wallet_balance, wallet_totals
from ..validation import get_json_body, parse_amount, parse_text

bp = Blueprint("wallets", __name__, url_prefix="/api/wallets")


def wallet_dict(wallet, totals):
    t = totals.get(wallet.id, {})
    return {
        "id": wallet.id,
        "name": wallet.name,
        "initial_balance": money(wallet.initial_balance),
        "total_income": money(t.get("income", Decimal("0"))),
        "total_expense": money(t.get("expense", Decimal("0"))),
        "balance": money(wallet_balance(wallet, totals)),
    }


def _name_taken(name, exclude_id=None):
    query = Wallet.query.filter_by(user_id=g.user.id, name=name)
    if exclude_id:
        query = query.filter(Wallet.id != exclude_id)
    return query.first() is not None


@bp.get("")
@login_required
def list_wallets():
    wallets = Wallet.query.filter_by(user_id=g.user.id).order_by(Wallet.name).all()
    totals = wallet_totals(g.user.id)
    total_balance = sum((wallet_balance(w, totals) for w in wallets), Decimal("0.00"))
    return jsonify(
        {"items": [wallet_dict(w, totals) for w in wallets], "total_balance": money(total_balance)}
    )


@bp.post("")
@login_required
def create_wallet():
    data = get_json_body()
    name = parse_text(data.get("name"), "name", "Tên ví", 100)
    initial = parse_amount(data.get("initial_balance", 0), "initial_balance", "Số dư ban đầu", allow_zero=True)
    if _name_taken(name):
        raise ApiError(409, "duplicate_name", "Bạn đã có ví với tên này.")
    wallet = Wallet(user_id=g.user.id, name=name, initial_balance=initial)
    db.session.add(wallet)
    db.session.commit()
    return jsonify(wallet_dict(wallet, wallet_totals(g.user.id))), 201


@bp.get("/<int:wallet_id>")
@login_required
def get_wallet(wallet_id):
    wallet = get_owned_or_404(Wallet, wallet_id, "Không tìm thấy ví.")
    return jsonify(wallet_dict(wallet, wallet_totals(g.user.id)))


@bp.route("/<int:wallet_id>", methods=["PATCH", "PUT"])
@login_required
def update_wallet(wallet_id):
    wallet = get_owned_or_404(Wallet, wallet_id, "Không tìm thấy ví.")
    data = get_json_body()
    if "name" in data:
        name = parse_text(data["name"], "name", "Tên ví", 100)
        if _name_taken(name, exclude_id=wallet.id):
            raise ApiError(409, "duplicate_name", "Bạn đã có ví với tên này.")
        wallet.name = name
    if "initial_balance" in data:
        wallet.initial_balance = parse_amount(
            data["initial_balance"], "initial_balance", "Số dư ban đầu", allow_zero=True
        )
    db.session.commit()
    return jsonify(wallet_dict(wallet, wallet_totals(g.user.id)))


@bp.delete("/<int:wallet_id>")
@login_required
def delete_wallet(wallet_id):
    wallet = get_owned_or_404(Wallet, wallet_id, "Không tìm thấy ví.")
    in_use = (
        db.session.query(Transaction.id).filter_by(wallet_id=wallet.id).first()
        or db.session.query(RecurringTransaction.id).filter_by(wallet_id=wallet.id).first()
    )
    if in_use:
        raise ApiError(409, "wallet_in_use", "Ví đang có giao dịch hoặc giao dịch định kỳ nên không thể xóa.")
    db.session.delete(wallet)
    db.session.commit()
    return "", 204
