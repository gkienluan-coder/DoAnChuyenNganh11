from flask import jsonify, request
from sqlalchemy.exc import IntegrityError
from werkzeug.exceptions import HTTPException

from .extensions import db


class ApiError(Exception):
    """Lỗi nghiệp vụ/validate, được trả về dưới dạng JSON thống nhất."""

    def __init__(self, status, code, message, details=None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.details = details or {}


def _payload(code, message, details=None):
    return jsonify({"error": {"code": code, "message": message, "details": details or {}}})


def register_error_handlers(app):
    @app.errorhandler(ApiError)
    def handle_api_error(err):
        return _payload(err.code, err.message, err.details), err.status

    @app.errorhandler(IntegrityError)
    def handle_integrity_error(_err):
        del _err
        db.session.rollback()
        return _payload("conflict", "Dữ liệu bị trùng hoặc vi phạm ràng buộc."), 409

    @app.errorhandler(HTTPException)
    def handle_http_error(err):
        if request.path.startswith("/api/"):
            return _payload(err.name.lower().replace(" ", "_"), err.description), err.code
        return err
