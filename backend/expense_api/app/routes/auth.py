"""Đăng ký/đăng nhập tối thiểu để API chạy độc lập. Có thể thay bằng phần của thành viên phụ trách tài khoản."""
from flask import Blueprint, g, jsonify, session

from ..extensions import db
from ..models import User
from ..errors import ApiError
from ..security import issue_csrf_token, login_required
from ..validation import EMAIL_RE, get_json_body, invalid, parse_text

bp = Blueprint("auth", __name__, url_prefix="/api/auth")


@bp.post("/register")
def register():
    data = get_json_body()
    full_name = parse_text(data.get("full_name"), "full_name", "Họ tên", 100)
    email = parse_text(data.get("email"), "email", "Email", 255).lower()
    password = data.get("password")
    if not EMAIL_RE.match(email):
        raise invalid("email", "Email không hợp lệ.")
    if not isinstance(password, str) or len(password) < 8:
        raise invalid("password", "Mật khẩu tối thiểu 8 ký tự.")
    if User.query.filter_by(email=email).first():
        raise ApiError(409, "email_taken", "Email này đã được đăng ký.")

    user = User(full_name=full_name, email=email)
    user.set_password(password)
    db.session.add(user)
    db.session.commit()

    session.clear()
    session["user_id"] = user.id
    return jsonify({"user": user.to_dict(), "csrf_token": issue_csrf_token()}), 201


@bp.post("/login")
def login():
    data = get_json_body()
    email = str(data.get("email") or "").strip().lower()
    password = data.get("password")
    user = User.query.filter_by(email=email).first()
    if user is None or not isinstance(password, str) or not user.check_password(password):
        raise ApiError(401, "invalid_credentials", "Email hoặc mật khẩu không đúng.")
    session.clear()  # chống session fixation
    session["user_id"] = user.id
    return jsonify({"user": user.to_dict(), "csrf_token": issue_csrf_token()})


@bp.post("/logout")
@login_required
def logout():
    session.clear()
    return jsonify({"ok": True})


@bp.get("/me")
@login_required
def me():
    return jsonify({"user": g.user.to_dict(), "csrf_token": issue_csrf_token()})
