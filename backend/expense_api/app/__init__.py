import warnings

import click
from flask import Flask

from .config import Config
from .errors import register_error_handlers
from .extensions import db
from .security import register_csrf

# SQLite không hỗ trợ Decimal gốc (chỉ cảnh báo, MySQL không gặp). Tắt cảnh báo cho gọn log.
warnings.filterwarnings("ignore", message=r".*does \*not\* support Decimal objects natively.*")


def create_app(config_object=Config):
    app = Flask(__name__)
    app.config.from_object(config_object)

    db.init_app(app)
    register_csrf(app)
    register_error_handlers(app)

    from .routes import auth, categories, recurring, transactions, wallets

    for module in (auth, wallets, categories, transactions, recurring):
        app.register_blueprint(module.bp)

    with app.app_context():
        db.create_all()

    @app.cli.command("run-recurring")
    def run_recurring_command():
        """Sinh giao dịch định kỳ đến hạn cho mọi người dùng. Dùng với cron/Task Scheduler mỗi ngày."""
        from .services.recurring import generate_due

        rules, created = generate_due()
        db.session.commit()
        click.echo(f"Đã xử lý {rules} quy tắc, tạo {created} giao dịch.")

    return app
