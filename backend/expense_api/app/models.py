from datetime import datetime, timezone
from decimal import Decimal

from werkzeug.security import check_password_hash, generate_password_hash

from .extensions import db

INCOME = "income"
EXPENSE = "expense"
TRANSACTION_TYPES = (INCOME, EXPENSE)


def utc_now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def money(value):
    return format(Decimal(str(value or 0)).quantize(Decimal("0.01")), ".2f")


class User(db.Model):
    __tablename__ = "users"

    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(50), unique=True, nullable=True)
    email = db.Column(db.String(255), unique=True, nullable=False)
    password_hash = db.Column(db.String(255), nullable=False)
    full_name = db.Column(db.String(100), nullable=False)
    created_at = db.Column(db.DateTime, default=utc_now, nullable=False)

    wallets = db.relationship("Wallet", back_populates="owner", cascade="all, delete-orphan")
    categories = db.relationship("Category", back_populates="owner", cascade="all, delete-orphan")
    transactions = db.relationship("Transaction", back_populates="user", cascade="all, delete-orphan")
    recurring_transactions = db.relationship(
        "RecurringTransaction", back_populates="user", cascade="all, delete-orphan"
    )

    def set_password(self, password):
        self.password_hash = generate_password_hash(password)

    def check_password(self, password):
        return check_password_hash(self.password_hash, password)

    def to_dict(self):
        return {"id": self.id, "full_name": self.full_name, "email": self.email}


class Wallet(db.Model):
    __tablename__ = "wallets"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False, index=True)
    name = db.Column(db.String(100), nullable=False)
    initial_balance = db.Column(db.Numeric(15, 2), default=Decimal("0.00"), nullable=False)
    currency = db.Column(db.String(10), default="VND", nullable=False)
    icon = db.Column(db.String(50), nullable=True)
    created_at = db.Column(db.DateTime, default=utc_now, nullable=False)

    owner = db.relationship("User", back_populates="wallets")
    transactions = db.relationship("Transaction", back_populates="wallet")


class Category(db.Model):
    __tablename__ = "categories"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=True, index=True)
    name = db.Column(db.String(100), nullable=False)
    type = db.Column(db.String(20), nullable=False)
    icon = db.Column(db.String(50), nullable=True)

    owner = db.relationship("User", back_populates="categories")
    transactions = db.relationship("Transaction", back_populates="category")

    def to_dict(self):
        return {"id": self.id, "name": self.name, "type": self.type}


class Transaction(db.Model):
    __tablename__ = "transactions"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False, index=True)
    wallet_id = db.Column(db.Integer, db.ForeignKey("wallets.id"), nullable=False, index=True)
    category_id = db.Column(db.Integer, db.ForeignKey("categories.id"), nullable=False, index=True)
    recurring_id = db.Column(
        db.Integer, db.ForeignKey("recurring_transactions.id", ondelete="SET NULL"), nullable=True
    )
    amount = db.Column(db.Numeric(15, 2), nullable=False)
    type = db.Column(db.String(20), nullable=False)
    note = db.Column(db.Text, nullable=True)
    occurred_on = db.Column(db.Date, nullable=False)
    created_at = db.Column(db.DateTime, default=utc_now, nullable=False)

    user = db.relationship("User", back_populates="transactions")
    wallet = db.relationship("Wallet", back_populates="transactions")
    category = db.relationship("Category", back_populates="transactions")
    recurring = db.relationship("RecurringTransaction", back_populates="transactions")

    def to_dict(self):
        return {
            "id": self.id,
            "wallet_id": self.wallet_id,
            "wallet_name": self.wallet.name,
            "category_id": self.category_id,
            "category_name": self.category.name,
            "type": self.type,
            "amount": money(self.amount),
            "occurred_on": self.occurred_on.isoformat(),
            "note": self.note,
            "recurring_id": self.recurring_id,
        }


class RecurringTransaction(db.Model):
    __tablename__ = "recurring_transactions"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False, index=True)
    wallet_id = db.Column(db.Integer, db.ForeignKey("wallets.id"), nullable=False)
    category_id = db.Column(db.Integer, db.ForeignKey("categories.id"), nullable=False)
    amount = db.Column(db.Numeric(15, 2), nullable=False)
    type = db.Column(db.String(20), nullable=False)
    frequency = db.Column(db.String(20), nullable=False)
    interval = db.Column(db.Integer, default=1, nullable=False)
    start_date = db.Column(db.Date, nullable=False)
    end_date = db.Column(db.Date, nullable=True)
    run_count = db.Column(db.Integer, default=0, nullable=False)
    next_run_date = db.Column(db.Date, nullable=True)
    is_active = db.Column(db.Boolean, default=True, nullable=False)
    note = db.Column(db.String(255), nullable=True)

    user = db.relationship("User", back_populates="recurring_transactions")
    transactions = db.relationship("Transaction", back_populates="recurring")

    def to_dict(self):
        return {
            "id": self.id,
            "wallet_id": self.wallet_id,
            "category_id": self.category_id,
            "type": self.type,
            "amount": money(self.amount),
            "frequency": self.frequency,
            "interval": self.interval,
            "start_date": self.start_date.isoformat(),
            "end_date": self.end_date.isoformat() if self.end_date else None,
            "run_count": self.run_count,
            "next_run_date": self.next_run_date.isoformat() if self.next_run_date else None,
            "is_active": self.is_active,
            "note": self.note,
        }
