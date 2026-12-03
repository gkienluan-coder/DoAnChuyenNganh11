from datetime import date

import pytest

from app import create_app
from app.config import TestConfig
from app.extensions import db
from app.services.recurring import generate_due


class Api:
    """Client có sẵn CSRF token sau khi đăng ký/đăng nhập."""

    def __init__(self, app):
        self.client = app.test_client()
        self.csrf = None

    def call(self, method, url, json=None):
        headers = {"X-CSRF-Token": self.csrf} if self.csrf else {}
        return self.client.open(url, method=method, json=json, headers=headers)

    def register(self, email="a@example.com"):
        r = self.call("POST", "/api/auth/register",
                      {"full_name": "An", "email": email, "password": "matkhau123"})
        assert r.status_code == 201, r.get_json()
        self.csrf = r.get_json()["csrf_token"]


@pytest.fixture
def app():
    return create_app(TestConfig)


@pytest.fixture
def api(app):
    a = Api(app)
    a.register()
    return a


def make_wallet(api, name="Tiền mặt", initial="500000"):
    return api.call("POST", "/api/wallets", {"name": name, "initial_balance": initial}).get_json()


def make_category(api, name, type_):
    return api.call("POST", "/api/categories", {"name": name, "type": type_}).get_json()


def add_tx(api, wallet, category, type_, amount, **extra):
    return api.call("POST", "/api/transactions", {
        "wallet_id": wallet["id"], "category_id": category["id"], "type": type_, "amount": amount, **extra})


def test_requires_login(app):
    assert Api(app).call("GET", "/api/wallets").status_code == 401


def test_csrf_required_for_writes(api):
    api.csrf = "sai-token"
    r = api.call("POST", "/api/wallets", {"name": "X"})
    assert r.status_code == 403 and r.get_json()["error"]["code"] == "csrf_failed"


def test_balance_matches_formula_in_proposal(api):
    # 500.000 + thu 1.000.000 - chi (200.000 + 150.000) = 1.150.000
    w = make_wallet(api)
    income = make_category(api, "Tiền làm thêm", "income")
    food = make_category(api, "Ăn uống", "expense")
    assert add_tx(api, w, income, "income", "1000000").status_code == 201
    add_tx(api, w, food, "expense", 200000)
    add_tx(api, w, food, "expense", "150000")
    wallet = api.call("GET", f"/api/wallets/{w['id']}").get_json()
    assert wallet["balance"] == "1150000.00"
    assert api.call("GET", "/api/wallets").get_json()["total_balance"] == "1150000.00"


def test_balance_recalculated_after_edit_and_delete(api):
    w = make_wallet(api, initial="0")
    food = make_category(api, "Ăn uống", "expense")
    tx = add_tx(api, w, food, "expense", 100000).get_json()
    api.call("PATCH", f"/api/transactions/{tx['id']}", {"amount": 40000})
    assert api.call("GET", f"/api/wallets/{w['id']}").get_json()["balance"] == "-40000.00"
    api.call("DELETE", f"/api/transactions/{tx['id']}")
    assert api.call("GET", f"/api/wallets/{w['id']}").get_json()["balance"] == "0.00"


def test_category_type_must_match_transaction_type(api):
    w = make_wallet(api)
    income = make_category(api, "Lương", "income")
    r = add_tx(api, w, income, "expense", 1000)
    assert r.status_code == 422 and r.get_json()["error"]["details"]["field"] == "category_id"


def test_cannot_use_another_users_wallet(app, api):
    w = make_wallet(api)
    food = make_category(api, "Ăn uống", "expense")
    other = Api(app)
    other.register("b@example.com")
    cat_b = make_category(other, "Ăn uống", "expense")
    assert other.call("GET", f"/api/wallets/{w['id']}").status_code == 404
    assert add_tx(other, w, cat_b, "expense", 1000).status_code == 422
    assert other.call("GET", "/api/wallets").get_json()["items"] == []
    assert add_tx(api, w, food, "expense", 1000).status_code == 201


@pytest.mark.parametrize("bad", [0, -5, "abc", "10.999", None, True, "1e400"])
def test_amount_validation(api, bad):
    w = make_wallet(api)
    food = make_category(api, "Ăn uống", "expense")
    assert add_tx(api, w, food, "expense", bad).status_code == 422


def test_cannot_delete_wallet_or_category_in_use(api):
    w = make_wallet(api)
    food = make_category(api, "Ăn uống", "expense")
    add_tx(api, w, food, "expense", 1000)
    assert api.call("DELETE", f"/api/wallets/{w['id']}").status_code == 409
    assert api.call("DELETE", f"/api/categories/{food['id']}").status_code == 409
    assert api.call("PATCH", f"/api/categories/{food['id']}", {"type": "income"}).status_code == 409


def test_duplicate_names_rejected(api):
    make_wallet(api, "Ví A")
    assert api.call("POST", "/api/wallets", {"name": "Ví A"}).status_code == 409
    make_category(api, "Ăn uống", "expense")
    assert api.call("POST", "/api/categories", {"name": "Ăn uống", "type": "expense"}).status_code == 409


def test_filters_search_and_summary(api):
    w = make_wallet(api, initial="0")
    food = make_category(api, "Ăn uống", "expense")
    pay = make_category(api, "Lương", "income")
    add_tx(api, w, food, "expense", 30000, occurred_on="2026-03-05", note="Cà phê 100%")
    add_tx(api, w, food, "expense", 50000, occurred_on="2026-04-01", note="Cơm")
    add_tx(api, w, pay, "income", 900000, occurred_on="2026-03-10")

    march = api.call("GET", "/api/transactions?month=2026-03").get_json()
    assert march["total"] == 2
    assert march["summary"] == {"income": "900000.00", "expense": "30000.00", "net": "870000.00"}

    assert api.call("GET", "/api/transactions?q=100%25").get_json()["total"] == 1  # '%' là ký tự thường
    assert api.call("GET", f"/api/transactions?category_id={food['id']}&type=expense").get_json()["total"] == 2
    assert api.call("GET", "/api/transactions?month=2026-13").status_code == 422
    assert api.call("GET", "/api/transactions?per_page=1").get_json()["pages"] == 3


def test_recurring_monthly_generates_once_and_keeps_month_end(app, api):
    w = make_wallet(api, initial="0")
    rent = make_category(api, "Thuê nhà", "expense")
    r = api.call("POST", "/api/recurring", {
        "wallet_id": w["id"], "category_id": rent["id"], "type": "expense", "amount": 1500000,
        "frequency": "monthly", "start_date": "2099-01-31"})
    assert r.status_code == 201 and r.get_json()["generated_count"] == 0

    with app.app_context():
        assert generate_due(today=date(2099, 4, 30)) == (1, 4)
        db.session.commit()
        assert generate_due(today=date(2099, 4, 30)) == (0, 0)  # chạy lại không sinh trùng
        db.session.commit()

    items = api.call("GET", "/api/transactions?type=expense&per_page=10").get_json()["items"]
    assert sorted(t["occurred_on"] for t in items) == ["2099-01-31", "2099-02-28", "2099-03-31", "2099-04-30"]
    assert all(t["recurring_id"] for t in items)
    assert api.call("GET", f"/api/wallets/{w['id']}").get_json()["balance"] == "-6000000.00"


def test_recurring_schedule_locked_after_first_run_but_amount_editable(api):
    w = make_wallet(api)
    sub = make_category(api, "Đăng ký", "expense")
    rule = api.call("POST", "/api/recurring", {
        "wallet_id": w["id"], "category_id": sub["id"], "type": "expense", "amount": 50000,
        "frequency": "daily", "start_date": "2000-01-01", "end_date": "2000-01-03"}).get_json()
    assert rule["generated_count"] == 3 and rule["next_run_date"] is None
    assert api.call("PATCH", f"/api/recurring/{rule['id']}", {"frequency": "weekly"}).status_code == 409
    assert api.call("PATCH", f"/api/recurring/{rule['id']}", {"amount": 60000}).status_code == 200


def test_deleting_rule_keeps_generated_transactions(api):
    w = make_wallet(api)
    sub = make_category(api, "Đăng ký", "expense")
    rule = api.call("POST", "/api/recurring", {
        "wallet_id": w["id"], "category_id": sub["id"], "type": "expense", "amount": 50000,
        "frequency": "daily", "start_date": "2000-01-01", "end_date": "2000-01-02"}).get_json()
    assert api.call("DELETE", f"/api/recurring/{rule['id']}").status_code == 204
    items = api.call("GET", "/api/transactions").get_json()
    assert items["total"] == 2 and all(t["recurring_id"] is None for t in items["items"])
