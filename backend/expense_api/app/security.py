"""Đăng nhập bằng session + kiểm tra CSRF token cho các yêu cầu làm thay đổi dữ liệu."""
import hmac
import secrets
from functools import wraps

from flask import g, request, session

from .errors import ApiError
from .extensions import db
from .models import User

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
CSRF_EXEMPT_ENDPOINTS = {"auth.register", "auth.login"}


def issue_csrf_token():
    token = secrets.token_urlsafe(32)
    session["csrf_token"] = token
    return token


def register_csrf(app):
    @app.before_request
    def check_csrf():
        if request.method in SAFE_METHODS or not request.path.startswith("/api/"):
            return
        if request.endpoint in CSRF_EXEMPT_ENDPOINTS:
            return
        if "user_id" not in session:
            return  # chưa đăng nhập: để login_required trả 401
        expected = session.get("csrf_token", "")
        sent = request.headers.get("X-CSRF-Token", "")
        if not expected or not hmac.compare_digest(expected, sent):
            raise ApiError(403, "csrf_failed", "CSRF token thiếu hoặc không hợp lệ.")


def login_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        user_id = session.get("user_id")
        user = db.session.get(User, user_id) if user_id else None
        if user is None:
            session.clear()
            raise ApiError(401, "unauthorized", "Vui lòng đăng nhập.")
        g.user = user
        return fn(*args, **kwargs)

    return wrapper


def get_owned_or_404(model, object_id, message):
    """Trả 404 (không phải 403) khi bản ghi không thuộc người dùng, tránh lộ sự tồn tại."""
    obj = db.session.get(model, object_id)
    if obj is None or obj.user_id != g.user.id:
        raise ApiError(404, "not_found", message)
    return obj
