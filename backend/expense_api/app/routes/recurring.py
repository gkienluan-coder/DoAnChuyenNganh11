from datetime import date

from flask import Blueprint, g, jsonify, request

from ..errors import ApiError
from ..extensions import db
from ..models import RecurringTransaction, Transaction, TRANSACTION_TYPES
from ..security import get_owned_or_404, login_required
from ..services.recurring import generate_for_rule, generate_due
from ..services.schedule import FREQUENCIES, next_run, skip_past
from ..validation import (
    get_json_body,
    invalid,
    load_wallet_and_category,
    parse_amount,
    parse_choice,
    parse_date,
    parse_id,
    parse_text,
)

bp = Blueprint("recurring", __name__, url_prefix="/api/recurring")

SCHEDULE_FIELDS = ("frequency", "interval", "start_date")


def _parse_interval(value):
    if isinstance(value, bool) or not isinstance(value, int) or not (1 <= value <= 365):
        raise invalid("interval", "Chu kỳ lặp phải là số nguyên từ 1 đến 365.")
    return value


def _check_dates(start_date, end_date):
    if end_date is not None and end_date < start_date:
        raise invalid("end_date", "Ngày kết thúc không được trước ngày bắt đầu.")


def _refresh_next_run(rule):
    rule.next_run_date = next_run(rule.start_date, rule.frequency, rule.interval, rule.run_count, rule.end_date)


@bp.get("")
@login_required
def list_rules():
    query = RecurringTransaction.query.filter_by(user_id=g.user.id)
    active = request.args.get("is_active")
    if active in ("true", "false"):
        query = query.filter_by(is_active=(active == "true"))
    rules = query.order_by(RecurringTransaction.next_run_date.is_(None), RecurringTransaction.next_run_date).all()
    return jsonify({"items": [r.to_dict() for r in rules]})


@bp.post("")
@login_required
def create_rule():
    data = get_json_body()
    type_ = parse_choice(data.get("type"), "type", "Loại", TRANSACTION_TYPES)
    wallet_id = parse_id(data.get("wallet_id"), "wallet_id", "Ví")
    category_id = parse_id(data.get("category_id"), "category_id", "Danh mục")
    amount = parse_amount(data.get("amount"), "amount")
    frequency = parse_choice(data.get("frequency"), "frequency", "Tần suất", FREQUENCIES)
    interval = _parse_interval(data.get("interval", 1))
    start_date = parse_date(data.get("start_date"), "start_date", "Ngày bắt đầu")
    end_date = parse_date(data["end_date"], "end_date", "Ngày kết thúc") if data.get("end_date") else None
    note = parse_text(data.get("note"), "note", "Ghi chú", 255, required=False)
    _check_dates(start_date, end_date)
    load_wallet_and_category(g.user.id, wallet_id, category_id, type_)

    rule = RecurringTransaction(
        user_id=g.user.id, wallet_id=wallet_id, category_id=category_id, type=type_, amount=amount,
        note=note, frequency=frequency, interval=interval, start_date=start_date, end_date=end_date,
        run_count=0, is_active=True,
    )
    _refresh_next_run(rule)
    db.session.add(rule)
    db.session.flush()  # cần rule.id để gắn vào giao dịch được sinh
    generated = generate_for_rule(rule, date.today())  # ngày bắt đầu <= hôm nay thì sinh ngay
    db.session.commit()
    return jsonify({**rule.to_dict(), "generated_count": generated}), 201


@bp.post("/run")
@login_required
def run_due():
    """Sinh các giao dịch đã đến hạn của người dùng hiện tại (idempotent)."""
    rules, created = generate_due(user_id=g.user.id)
    db.session.commit()
    return jsonify({"rules_processed": rules, "transactions_created": created})


@bp.get("/<int:rule_id>")
@login_required
def get_rule(rule_id):
    return jsonify(get_owned_or_404(RecurringTransaction, rule_id, "Không tìm thấy giao dịch định kỳ.").to_dict())


@bp.route("/<int:rule_id>", methods=["PATCH", "PUT"])
@login_required
def update_rule(rule_id):
    rule = get_owned_or_404(RecurringTransaction, rule_id, "Không tìm thấy giao dịch định kỳ.")
    data = get_json_body()

    # Đã sinh giao dịch thì không đổi lịch được, nếu không lịch sử sẽ không còn khớp quy tắc.
    if rule.run_count > 0 and any(f in data for f in SCHEDULE_FIELDS):
        raise ApiError(
            409, "schedule_locked",
            "Quy tắc đã sinh giao dịch nên không thể đổi tần suất, chu kỳ hoặc ngày bắt đầu. "
            "Hãy tạo quy tắc mới.",
        )

    type_ = parse_choice(data["type"], "type", "Loại", TRANSACTION_TYPES) if "type" in data else rule.type
    wallet_id = parse_id(data["wallet_id"], "wallet_id", "Ví") if "wallet_id" in data else rule.wallet_id
    category_id = (
        parse_id(data["category_id"], "category_id", "Danh mục") if "category_id" in data else rule.category_id
    )
    load_wallet_and_category(g.user.id, wallet_id, category_id, type_)

    frequency = (
        parse_choice(data["frequency"], "frequency", "Tần suất", FREQUENCIES) if "frequency" in data else rule.frequency
    )
    interval = _parse_interval(data["interval"]) if "interval" in data else rule.interval
    start_date = parse_date(data["start_date"], "start_date", "Ngày bắt đầu") if "start_date" in data else rule.start_date
    if "end_date" in data:
        end_date = parse_date(data["end_date"], "end_date", "Ngày kết thúc") if data["end_date"] else None
    else:
        end_date = rule.end_date
    _check_dates(start_date, end_date)

    if "amount" in data:
        rule.amount = parse_amount(data["amount"], "amount")
    if "note" in data:
        rule.note = parse_text(data["note"], "note", "Ghi chú", 255, required=False)
    rule.type, rule.wallet_id, rule.category_id = type_, wallet_id, category_id
    rule.frequency, rule.interval, rule.start_date, rule.end_date = frequency, interval, start_date, end_date

    if "is_active" in data:
        if not isinstance(data["is_active"], bool):
            raise invalid("is_active", "is_active phải là true hoặc false.")
        if data["is_active"] and not rule.is_active:
            # Tiếp tục sau khi tạm dừng: bỏ qua các kỳ đã lỡ, không sinh bù.
            rule.run_count = skip_past(
                rule.start_date, rule.frequency, rule.interval, rule.run_count, date.today()
            )
        rule.is_active = data["is_active"]

    _refresh_next_run(rule)
    db.session.commit()
    return jsonify(rule.to_dict())


@bp.delete("/<int:rule_id>")
@login_required
def delete_rule(rule_id):
    rule = get_owned_or_404(RecurringTransaction, rule_id, "Không tìm thấy giao dịch định kỳ.")
    # Giữ lại lịch sử: các giao dịch đã sinh vẫn còn, chỉ gỡ liên kết với quy tắc.
    Transaction.query.filter_by(recurring_id=rule.id).update({"recurring_id": None})
    db.session.delete(rule)
    db.session.commit()
    return "", 204
