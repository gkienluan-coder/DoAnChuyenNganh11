from flask import Blueprint, g, jsonify, request

from ..errors import ApiError
from ..extensions import db
from ..models import TRANSACTION_TYPES, Category, RecurringTransaction, Transaction
from ..security import get_owned_or_404, login_required
from ..validation import get_json_body, parse_choice, parse_text

bp = Blueprint("categories", __name__, url_prefix="/api/categories")


def _in_use(category_id):
    return bool(
        db.session.query(Transaction.id).filter_by(category_id=category_id).first()
        or db.session.query(RecurringTransaction.id).filter_by(category_id=category_id).first()
    )


def _name_taken(name, type_, exclude_id=None):
    query = Category.query.filter_by(user_id=g.user.id, name=name, type=type_)
    if exclude_id:
        query = query.filter(Category.id != exclude_id)
    return query.first() is not None


@bp.get("")
@login_required
def list_categories():
    query = Category.query.filter_by(user_id=g.user.id)
    type_ = request.args.get("type")
    if type_ is not None:
        query = query.filter_by(type=parse_choice(type_, "type", "Loại", TRANSACTION_TYPES))
    categories = query.order_by(Category.type, Category.name).all()
    return jsonify({"items": [c.to_dict() for c in categories]})


@bp.post("")
@login_required
def create_category():
    data = get_json_body()
    name = parse_text(data.get("name"), "name", "Tên danh mục", 100)
    type_ = parse_choice(data.get("type"), "type", "Loại", TRANSACTION_TYPES)
    if _name_taken(name, type_):
        raise ApiError(409, "duplicate_name", "Danh mục này đã tồn tại.")
    category = Category(user_id=g.user.id, name=name, type=type_)
    db.session.add(category)
    db.session.commit()
    return jsonify(category.to_dict()), 201


@bp.get("/<int:category_id>")
@login_required
def get_category(category_id):
    return jsonify(get_owned_or_404(Category, category_id, "Không tìm thấy danh mục.").to_dict())


@bp.route("/<int:category_id>", methods=["PATCH", "PUT"])
@login_required
def update_category(category_id):
    category = get_owned_or_404(Category, category_id, "Không tìm thấy danh mục.")
    data = get_json_body()
    name = parse_text(data["name"], "name", "Tên danh mục", 100) if "name" in data else category.name
    type_ = (
        parse_choice(data["type"], "type", "Loại", TRANSACTION_TYPES) if "type" in data else category.type
    )
    if type_ != category.type and _in_use(category.id):
        raise ApiError(409, "category_in_use", "Danh mục đang được sử dụng nên không thể đổi loại thu/chi.")
    if _name_taken(name, type_, exclude_id=category.id):
        raise ApiError(409, "duplicate_name", "Danh mục này đã tồn tại.")
    category.name, category.type = name, type_
    db.session.commit()
    return jsonify(category.to_dict())


@bp.delete("/<int:category_id>")
@login_required
def delete_category(category_id):
    category = get_owned_or_404(Category, category_id, "Không tìm thấy danh mục.")
    if _in_use(category.id):
        raise ApiError(409, "category_in_use", "Danh mục đang được sử dụng nên không thể xóa.")
    db.session.delete(category)
    db.session.commit()
    return "", 204
