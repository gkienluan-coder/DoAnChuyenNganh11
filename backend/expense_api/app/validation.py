import re
from datetime import date
from decimal import Decimal, InvalidOperation

from flask import request

from .errors import ApiError
from .extensions import db
from .models import Category, Wallet

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
CENT = Decimal("0.01")
MAX_AMOUNT = Decimal("999999999999.99")
MIN_DATE = date(2000, 1, 1)
MAX_DATE = date(2100, 12, 31)


def invalid(field, message):
    return ApiError(422, "validation_error", message, {"field": field})


def get_json_body():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError(400, "invalid_json", "Nội dung gửi lên phải là một đối tượng JSON.")
    return data


def parse_text(value, field, label, max_len, required=True):
    if value is None or (isinstance(value, str) and not value.strip()):
        if required:
            raise invalid(field, f"{label} không được để trống.")
        return None
    if not isinstance(value, str):
        raise invalid(field, f"{label} phải là chuỗi.")
    value = value.strip()
    if len(value) > max_len:
        raise invalid(field, f"{label} tối đa {max_len} ký tự.")
    return value


def parse_amount(value, field, label="Số tiền", allow_zero=False):
    if isinstance(value, bool) or value is None or value == "":
        raise invalid(field, f"{label} không hợp lệ.")
    try:
        amount = Decimal(str(value).strip())
    except InvalidOperation:
        raise invalid(field, f"{label} phải là một số.")
    if not amount.is_finite():
        raise invalid(field, f"{label} phải là một số.")
    if abs(amount) > MAX_AMOUNT:  # phải kiểm tra trước quantize(), số như 1e400 sẽ làm quantize lỗi
        raise invalid(field, f"{label} quá lớn.")
    if amount != amount.quantize(CENT):
        raise invalid(field, f"{label} tối đa 2 chữ số thập phân.")
    amount = amount.quantize(CENT)
    if amount < 0 or (amount == 0 and not allow_zero):
        raise invalid(field, f"{label} không được âm." if allow_zero else f"{label} phải lớn hơn 0.")
    return amount


def parse_choice(value, field, label, choices):
    if value not in choices:
        raise invalid(field, f"{label} phải là một trong: {', '.join(choices)}.")
    return value


def parse_id(value, field, label):
    if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
        raise invalid(field, f"{label} không hợp lệ.")
    return value


def parse_date(value, field, label="Ngày"):
    if not isinstance(value, str):
        raise invalid(field, f"{label} phải có dạng YYYY-MM-DD.")
    try:
        d = date.fromisoformat(value)
    except ValueError:
        raise invalid(field, f"{label} phải có dạng YYYY-MM-DD.")
    if not (MIN_DATE <= d <= MAX_DATE):
        raise invalid(field, f"{label} phải nằm trong khoảng {MIN_DATE.year}–{MAX_DATE.year}.")
    return d


def parse_month(value, field="month"):
    """'YYYY-MM' -> (ngày đầu tháng, ngày đầu tháng sau)."""
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}", value):
        raise invalid(field, "Tháng phải có dạng YYYY-MM.")
    year, month = int(value[:4]), int(value[5:])
    if not (1 <= month <= 12 and MIN_DATE.year <= year <= MAX_DATE.year):
        raise invalid(field, "Tháng không hợp lệ.")
    start = date(year, month, 1)
    end = date(year + (month == 12), month % 12 + 1, 1)
    return start, end


def int_arg(name, default, minimum, maximum):
    raw = request.args.get(name)
    if raw is None:
        return default
    try:
        value = int(raw)
    except ValueError:
        raise invalid(name, f"Tham số {name} phải là số nguyên.")
    return max(minimum, min(maximum, value))


def load_wallet_and_category(user_id, wallet_id, category_id, type_):
    """Kiểm tra ví/danh mục thuộc người dùng và loại danh mục khớp loại giao dịch."""
    wallet = db.session.get(Wallet, wallet_id)
    if wallet is None or wallet.user_id != user_id:
        raise invalid("wallet_id", "Ví không tồn tại.")
    category = db.session.get(Category, category_id)
    if category is None or category.user_id != user_id:
        raise invalid("category_id", "Danh mục không tồn tại.")
    if category.type != type_:
        label = "thu" if type_ == "income" else "chi"
        raise invalid("category_id", f"Danh mục này không phải danh mục {label}.")
    return wallet, category
