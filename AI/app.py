
import json
import requests
import os
import sys
from pathlib import Path
from flask import Flask, jsonify, request

from rag.chat import (
    COLLECTION_NAME,
    LLM_MODEL,
    OLLAMA_URL,
    RAGServiceError,
    VECTORSTORE_PATH,
    generate_answer,
    generate_finance_answer,
    handle_budget_question,
    initialize_rag,
    is_personal_finance_question,
    retrieve_documents,
)


if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")


def load_internal_env():
    ai_dir = Path(__file__).resolve().parent
    for env_path in (
        ai_dir / ".env",
        ai_dir.parent / "backend" / ".env",
    ):
        if not env_path.exists():
            continue
        for line in env_path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            os.environ.setdefault(key.strip(), value.strip())


load_internal_env()


def create_app():
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = 32 * 1024

    embedding_model, collection = initialize_rag()
    app.extensions["rag"] = (embedding_model, collection)

    @app.get("/api/health")
    def health():
        try:
            response = requests.get(
                OLLAMA_URL.rsplit("/", 1)[0] + "/tags",
                timeout=3,
            )
            response.raise_for_status()
            models = response.json().get("models", [])
            installed_models = {
                model.get("name")
                for model in models
                if isinstance(model, dict)
            }
        except (requests.exceptions.RequestException, ValueError, AttributeError):
            app.logger.exception("Không kiểm tra được trạng thái Ollama")
            return jsonify({
                "status": "degraded",
                "rag": "ready",
                "ollama": "unavailable",
                "model": LLM_MODEL,
                "documents": collection.count(),
            }), 503

        model_available = LLM_MODEL in installed_models
        if not model_available:
            app.logger.error(
                "Ollama chưa có model cần thiết: %s; models=%s",
                LLM_MODEL,
                sorted(model for model in installed_models if model),
            )
        return jsonify({
            "status": "ok" if model_available else "degraded",
            "rag": "ready",
            "ollama": "ready" if model_available else "model_missing",
            "model": LLM_MODEL,
            "documents": collection.count(),
        }), 200 if model_available else 503

    @app.post("/api/chat")
    def chat():
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify({"error": "Nội dung gửi lên phải là JSON hợp lệ."}), 400

        question = data.get("question")
        if not isinstance(question, str) or not question.strip():
            return jsonify({"error": "Vui lòng nhập câu hỏi."}), 400

        question = question.strip()
        if len(question) > 5000:
            return jsonify({"error": "Câu hỏi tối đa 5000 ký tự."}), 400

        try:
            identity = data.get("identity")
            if is_personal_finance_question(question):
                if not isinstance(identity, str) or not identity:
                    return jsonify({
                        "error": "Đăng nhập để truy vấn dữ liệu tài chính cá nhân.",
                        "type": "finance",
                        "sources": [],
                    }), 401
                finance_response = requests.post(
                    f"{os.getenv('NODE_API_URL', 'http://127.0.0.1:5000').rstrip('/')}/api/ai/internal/finance",
                    headers={
                        "Content-Type": "application/json",
                        "X-AI-Internal-Secret": os.getenv("AI_INTERNAL_SECRET", ""),
                    },
                    json={"question": question, "identity": identity},
                    timeout=15,
                )
                if not finance_response.ok:
                    app.logger.error(
                        "Dịch vụ tài chính nội bộ từ chối truy vấn: HTTP %s",
                        finance_response.status_code,
                    )
                    return jsonify({
                        "error": "Không thể truy xuất dữ liệu tài chính thực tế. Vui lòng thử lại.",
                        "type": "finance",
                        "sources": [],
                    }), 503
                finance_data = finance_response.json()
                summary = finance_data.get("summary") or {}
                if summary.get("intent") == "clarify":
                    return jsonify({
                        "answer": "Bạn muốn xem số dư, thu nhập, chi tiêu, giao dịch hay ngân sách trong khoảng thời gian nào?",
                        "type": "finance",
                        "sources": [],
                    })

                normalized_question = (
                    question.lower()
                    .replace("đ", "d")
                )
                combined_needed = any(
                    word in normalized_question
                    for word in (
                        "hop ly",
                        "nên",
                        "nen",
                        "khuyên",
                        "khuyen",
                        "quy tắc",
                        "quy tac",
                        "50/30/20",
                        "quỹ dự phòng",
                        "quy du phong",
                    )
                )
                sources = (
                    retrieve_documents(question, embedding_model, collection)
                    if combined_needed
                    else []
                )
                if combined_needed and sources:
                    verified_context = json.dumps(
                        {
                            "verified_answer": finance_data.get("answer"),
                            "mysql_summary": summary,
                        },
                        ensure_ascii=False,
                        separators=(",", ":"),
                    )
                    answer = generate_answer(
                        question,
                        sources,
                        raise_on_error=True,
                        finance_context=(
                            "Kết quả MySQL đã xác minh; số liệu chỉ được lấy từ đây: "
                            + verified_context
                        ),
                    )
                    answer_type = "combined"
                else:
                    answer = generate_finance_answer(question, finance_data)
                    answer_type = "finance"
                    sources = finance_data.get("sources", [])

                return jsonify({
                    "answer": answer,
                    "type": answer_type,
                    "summary": summary,
                    "finance": summary,
                    "sources": [
                        {
                            "source": item["source"],
                            "chunk": item.get("chunk"),
                            "distance": item.get("distance"),
                        }
                        for item in sources
                    ],
                })

            answer = handle_budget_question(question)
            sources = []
            answer_type = "budget"

            if answer is None:
                sources = retrieve_documents(
                    question,
                    embedding_model,
                    collection,
                )
                answer = generate_answer(
                    question,
                    sources,
                    raise_on_error=True,
                )
                answer_type = "rag"

            return jsonify({
                "answer": answer,
                "type": answer_type,
                "sources": [
                    {
                        "source": item["source"],
                        "chunk": item["chunk"],
                        "distance": item["distance"],
                    }
                    for item in sources
                ],
            })
        except RAGServiceError as error:
            app.logger.exception("Lỗi dịch vụ RAG/Ollama khi xử lý câu hỏi")
            return jsonify({"error": str(error)}), 503
        except Exception:
            app.logger.exception("Lỗi xử lý câu hỏi RAG")
            return jsonify({
                "error": "AI gặp lỗi khi truy xuất tài liệu hoặc tạo câu trả lời. Vui lòng thử lại."
            }), 500

    return app


app = create_app()


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=8000, debug=False)