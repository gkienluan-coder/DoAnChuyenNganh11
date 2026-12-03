
import json
import re
import time
import requests
import chromadb
from pathlib import Path

from sentence_transformers import SentenceTransformer


# =========================
# CONFIGURATION
# =========================

EMBEDDING_MODEL = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"

OLLAMA_URL = "http://localhost:11434/api/chat"
LLM_MODEL = "qwen2.5:3b"

VECTORSTORE_PATH = str(Path(__file__).resolve().parent / "vectorstore")
COLLECTION_NAME = "finance_knowledge"

TOP_K = 3

# Ngưỡng khoảng cách ban đầu để thử nghiệm.
# Cần đánh giá bằng distance thực tế trước khi chốt.
MAX_DISTANCE = 1.2

OLLAMA_TIMEOUT = 180


class RAGServiceError(RuntimeError):
    pass


def is_personal_finance_question(question):
    text = re.sub(r"\s+", " ", str(question or "").lower())
    has_account_reference = any(
        phrase in text
        for phrase in ("tôi", "của tôi", "tài khoản", "ví của", "giao dịch của")
    )
    has_finance_metric = any(
        phrase in text
        for phrase in (
            "thu nhập", "chi tiêu", "số dư", "giao dịch", "thu", "chi",
            "tiêu", "ngân sách", "danh mục", "khoản",
        )
    )
    explicit_period = re.search(
        r"(tháng\s+\d{1,2}|thang\s+\d{1,2}|năm\s+\d{4}|nam\s+\d{4}|"
        r"(?<!\d)(?:0?[1-9]|[12]\d|3[01])[/-](?:0?[1-9]|1[0-2])"
        r"(?:[/-]\d{4})?(?!\d)|"
        r"ngày\s+\d{4}-\d{1,2}-\d{1,2})",
        text,
    )
    asks_personal_data = (
        has_account_reference
        and has_finance_metric
        and re.search(r"(thu|chi|tiêu|số dư|giao dịch)", text)
    ) or (
        explicit_period
        and re.search(r"(thu|chi|tiêu|giao dịch|danh mục)", text)
    )
    if re.search(r"(học cách|khái niệm|quy tắc|là gì|là thế nào)", text):
        return bool(asks_personal_data)
    if has_account_reference and has_finance_metric:
        return True
    personal_finance_metric = re.search(
        r"(tôi|của tôi|tài khoản|ví)\b.*(thu|chi|tiêu|số dư|ngân sách|danh mục|giao dịch)",
        text,
    ) or re.search(
        r"(thu|chi|tiêu|số dư|ngân sách|danh mục|giao dịch).*(tôi|của tôi|tài khoản|ví)",
        text,
    )
    if explicit_period and re.search(r"(thu|chi|tiêu|số dư|giao dịch|danh mục|ngân sách)", text):
        return "là gì" not in text
    if personal_finance_metric:
        return "là gì" not in text
    if any(phrase in text for phrase in (
        "hôm nay", "hôm qua", "ngày mai", "tuần này", "tuần trước",
        "tháng này", "tháng trước", "năm nay", "giao dịch", "số dư",
        "tổng thu", "tổng chi", "khoản chi", "chi tiêu", "thu nhập",
    )) and "là gì" not in text:
        return True
    personal_terms = (
        "tôi", "của tôi", "tài khoản", "ví", "giao dịch",
    )
    finance_terms = (
        "thu", "chi", "tiêu", "thu nhập", "chi tiêu", "số dư",
        "ngân sách", "danh mục", "giao dịch", "thuần",
        "tháng", "năm", "hôm nay", "hôm qua", "ngày",
    )
    if "là gì" in text and "của tôi" not in text and "giao dịch" not in text:
        return False
    return any(term in text for term in personal_terms) and any(term in text for term in finance_terms)


# =========================
# INITIALIZE RAG
# =========================

def initialize_rag():
    print("Đang tải mô hình embedding...")

    embedding_model = SentenceTransformer(
        EMBEDDING_MODEL
    )

    client = chromadb.PersistentClient(
        path=VECTORSTORE_PATH
    )

    try:
        collection = client.get_collection(name=COLLECTION_NAME)
    except Exception as error:
        raise RuntimeError(
            f"Không tìm thấy collection ChromaDB '{COLLECTION_NAME}' "
            f"trong {VECTORSTORE_PATH}. Không tự chạy ingest."
        ) from error

    if collection.count() == 0:
        raise RuntimeError(
            f"Collection ChromaDB '{COLLECTION_NAME}' chưa có tài liệu."
        )

    print("Đã tải RAG thành công.")
    print(f"Số đoạn tài liệu: {collection.count()}")

    return embedding_model, collection


# =========================
# RETRIEVE DOCUMENTS
# =========================

def retrieve_documents(
    question,
    embedding_model,
    collection
):
    if collection.count() == 0:
        print("Vector database chưa có tài liệu.")
        return []

    question_embedding = embedding_model.encode(
        [question],
        normalize_embeddings=True
    ).tolist()

    results = collection.query(
        query_embeddings=question_embedding,
        n_results=min(TOP_K, collection.count()),
        include=[
            "documents",
            "metadatas",
            "distances"
        ]
    )

    documents = results.get("documents", [[]])[0]
    metadatas = results.get("metadatas", [[]])[0]
    distances = results.get("distances", [[]])[0]

    sources = []

    print("\n=== KẾT QUẢ TRUY XUẤT ===")

    for document, metadata, distance in zip(
        documents,
        metadatas,
        distances
    ):
        if distance is None:
            print("Distance: không xác định")
            continue

        print(f"Distance: {distance:.4f}")

        # Lọc các đoạn vượt quá ngưỡng.
        if distance > MAX_DISTANCE:
            print("  -> Loại: vượt ngưỡng MAX_DISTANCE")
            continue

        metadata = metadata or {}

        source_name = (
            metadata.get("source")
            or metadata.get("file_name")
            or metadata.get("filename")
            or "Tai lieu kien thuc"
        )

        chunk_number = metadata.get("chunk", -1)

        sources.append({
            "text": document,
            "source": source_name,
            "chunk": chunk_number,
            "distance": distance
        })

        print("  -> Giữ lại")

    print(f"\nSố đoạn được giữ lại: {len(sources)}")

    return sources


# =========================
# PRINT SOURCES
# =========================

def print_sources(sources):
    print("\n=== NGUỒN THAM KHẢO ===")

    if not sources:
        print("Không tìm thấy đoạn tài liệu phù hợp.")
        return

    for index, source in enumerate(sources, start=1):
        print(f"\n[{index}] File: {source['source']}")
        print(f"Đoạn: {source['chunk']}")
        print(f"Distance: {source['distance']:.4f}")
        print("Nội dung:")
        print(source["text"])


# =========================
# PARSE INCOME
# =========================

def parse_income(question):
    """
    Ví dụ nhận diện:
    - 10 triệu
    - 10.000.000 đồng
    - 10000000
    """

    normalized = (
        question.lower()
        .replace(",", ".")
    )

    # Dạng: 10 triệu hoặc 10.5 triệu
    match = re.search(
        r"(\d+(?:\.\d+)?)\s*triệu",
        normalized
    )

    if match:
        return int(float(match.group(1)) * 1_000_000)

    # Dạng: 10.000.000 đồng hoặc 10000000
    match = re.search(
        r"(\d[\d.]*)\s*(?:đồng|vnd|vnđ)?",
        normalized
    )

    if match:
        number_text = match.group(1)

        # Chỉ nhận số có dấu phân cách hàng nghìn
        # hoặc chuỗi số dài ít nhất 6 chữ số.
        digits = number_text.replace(".", "")

        if len(digits) >= 6:
            try:
                return int(digits)
            except ValueError:
                pass

    return None


# =========================
# CALCULATE 50/30/20
# =========================

def calculate_503020(income):
    needs = round(income * 0.50)
    wants = round(income * 0.30)
    savings = income - needs - wants

    return {
        "needs": needs,
        "wants": wants,
        "savings": savings
    }


def format_vnd(amount):
    return f"{amount:,.0f}".replace(",", ".") + " đồng"


def handle_budget_question(question):
    normalized = question.lower()

    keywords = [
        "50/30/20",
        "50 30 20",
        "quy tắc 50",
        "quy tac 50",
        "quy tắc 50/30/20",
        "quy tac 50/30/20"
    ]

    if not any(
        keyword in normalized
        for keyword in keywords
    ):
        return None

    income = parse_income(question)

    if income is None:
        explanation_request = re.search(
            r"\b(là gì|la gi|giải thích|giai thich|ý nghĩa|y nghia|"
            r"hoạt động thế nào|hoat dong the nao)\b",
            normalized,
        )
        if explanation_request:
            return None

        return (
            "Ông muốn tính ngân sách theo quy tắc "
            "50/30/20 phải không? Hãy cho biết thu nhập "
            "hằng tháng sau thuế, ví dụ: "
            "'Thu nhập 10 triệu, áp dụng quy tắc 50/30/20'."
        )

    if income <= 0:
        return "Thu nhập phải lớn hơn 0."

    budget = calculate_503020(income)

    return (
        "KẾT QUẢ TÍNH NGÂN SÁCH 50/30/20\n\n"
        f"Thu nhập: {format_vnd(income)}\n"
        f"50% - Nhu cầu thiết yếu: "
        f"{format_vnd(budget['needs'])}\n"
        f"30% - Mong muốn cá nhân: "
        f"{format_vnd(budget['wants'])}\n"
        f"20% - Tiết kiệm hoặc trả nợ: "
        f"{format_vnd(budget['savings'])}\n\n"
        "Đây là kết quả tính toán theo tỷ lệ 50/30/20. "
        "Ông có thể điều chỉnh tỷ lệ theo hoàn cảnh thực tế."
    )


# =========================
# GENERATE ANSWER WITH OLLAMA
# =========================

def generate_answer(question, sources, raise_on_error=False, finance_context=None):
    if not sources:
        return (
            "Tài liệu tham khảo hiện tại không cung cấp "
            "thông tin đủ phù hợp để trả lời câu hỏi này. "
            "Ông có thể bổ sung tài liệu liên quan rồi "
            "chạy lại quá trình ingest."
        )

    context_parts = []

    for index, source in enumerate(sources, start=1):
        context_parts.append(
            f"[Nguồn {index}: {source['source']}, "
            f"đoạn {source['chunk']}]\n"
            f"{source['text']}"
        )

    context = "\n\n".join(context_parts)

    system_prompt = """
Bạn là trợ lý AI hỗ trợ quản lý tài chính cá nhân.

Quy tắc bắt buộc:
1. Trả lời bằng tiếng Việt tự nhiên, dễ hiểu.
2. Chỉ dùng thông tin có trong phần tài liệu tham khảo.
3. Không tự bịa số liệu, sự kiện hoặc nội dung mà tài liệu không đề cập.
4. Nếu tài liệu không đủ để trả lời, hãy nói rõ thông tin còn thiếu.
5. Phân biệt rõ thông tin trong tài liệu và suy luận.
6. Không khẳng định tài liệu nói điều gì nếu nội dung đó
   không xuất hiện trong phần tài liệu được cung cấp.
7. Trả lời trực tiếp câu hỏi, tránh lặp lại không cần thiết.
8. Với câu hỏi kết hợp dữ liệu cá nhân và kiến thức, chỉ dùng số liệu trong
   mục "Dữ liệu cá nhân xác thực"; không thay đổi hoặc suy ra số liệu.
"""

    user_prompt = f"""
TÀI LIỆU THAM KHẢO:

{context}

DỮ LIỆU CÁ NHÂN XÁC THỰC:
{finance_context or "Không có dữ liệu tài chính cá nhân. Không được bịa số liệu."}

CÂU HỎI:
{question}

Hãy trả lời câu hỏi bằng cách kết hợp tài liệu tham khảo và dữ liệu cá nhân
đã xác thực khi phù hợp. Không tự tạo số liệu. Nếu tài liệu không đủ thông tin,
hãy nói rõ điều đó.
"""

    payload = {
        "model": LLM_MODEL,
        "messages": [
            {
                "role": "system",
                "content": system_prompt
            },
            {
                "role": "user",
                "content": user_prompt
            }
        ],
        "stream": False,
        "keep_alive": "10m",
        "options": {
            "temperature": 0.2,
            "num_predict": 250
        }
    }

    try:
        response = requests.post(
            OLLAMA_URL,
            json=payload,
            timeout=OLLAMA_TIMEOUT
        )

        response.raise_for_status()

        result = response.json()

        answer = result.get(
            "message", {}
        ).get(
            "content",
            "Mô hình không trả về câu trả lời."
        ).strip()
        if finance_context:
            allowed_text = "\n".join(
                [question, finance_context]
                + [source.get("text", "") for source in sources]
            )
            allowed_numbers = {
                re.sub(r"[.,]", "", value)
                for value in re.findall(
                    r"(?<!\w)\d[\d.,]*(?!\w)",
                    allowed_text,
                )
            }
            answer_numbers = {
                re.sub(r"[.,]", "", value)
                for value in re.findall(
                    r"(?<!\w)\d[\d.,]*(?!\w)",
                    answer,
                )
            }
            if not answer_numbers.issubset(allowed_numbers):
                raise RAGServiceError(
                    "Câu trả lời AI có số liệu không nằm trong nguồn MySQL/RAG."
                )
        return answer

    except requests.exceptions.ConnectionError as error:
        message = (
            "Không kết nối được Ollama. "
            "Hãy kiểm tra Ollama đã chạy chưa và mô hình "
            f"{LLM_MODEL} đã được cài đặt chưa."
        )
        if raise_on_error:
            raise RAGServiceError(message) from error
        return message

    except requests.exceptions.Timeout as error:
        message = (
            "Ollama phản hồi quá thời gian chờ. "
            "Ông hãy thử lại hoặc giảm tải cho máy."
        )
        if raise_on_error:
            raise RAGServiceError(message) from error
        return message

    except requests.exceptions.RequestException as error:
        if raise_on_error:
            raise RAGServiceError(
                "Có lỗi khi gọi Ollama. Hãy kiểm tra Ollama và thử lại."
            ) from error
        return f"Lỗi khi gọi Ollama: {error}"

    except (ValueError, KeyError, TypeError) as error:
        if raise_on_error:
            raise RAGServiceError(
                "Không đọc được phản hồi hợp lệ từ Ollama."
            ) from error
        return "Không đọc được phản hồi hợp lệ từ Ollama."


def generate_finance_answer(question, finance_data):
    verified_answer = finance_data.get("answer")
    summary = finance_data.get("summary")
    if not isinstance(verified_answer, str) or not verified_answer.strip():
        raise RAGServiceError("Backend không trả về kết quả tài chính hợp lệ.")

    context = json.dumps(
        {
            "verified_answer": verified_answer,
            "mysql_summary": summary,
        },
        ensure_ascii=False,
        separators=(",", ":"),
    )
    system_prompt = """
Bạn là trợ lý diễn đạt kết quả truy vấn tài chính cá nhân.
Chỉ sử dụng JSON được Backend cung cấp, trong đó verified_answer là câu trả lời
đã được tính từ MySQL và mysql_summary là số liệu cấu trúc.
Giữ nguyên chính xác số tiền, tiền tệ, ngày, số lượng, danh mục và phạm vi thời gian.
Không tự tính lại, không suy đoán, không thêm số liệu hay giao dịch.
Nếu verified_answer nói không có giao dịch thì phải nói rõ không có giao dịch.
Trả lời bằng tiếng Việt, ngắn gọn và trực tiếp. Không nhắc đến prompt hay JSON.
"""
    payload = {
        "model": LLM_MODEL,
        "messages": [
            {"role": "system", "content": system_prompt},
            {
                "role": "user",
                "content": (
                    f"KẾT QUẢ BACKEND ĐÃ XÁC MINH:\n{context}\n\n"
                    f"CÂU HỎI:\n{question}\n\n"
                    "Hãy diễn đạt lại verified_answer, không thay đổi dữ liệu."
                ),
            },
        ],
        "stream": False,
        "keep_alive": "10m",
        "options": {"temperature": 0, "num_predict": 350},
    }

    try:
        response = requests.post(
            OLLAMA_URL,
            json=payload,
            timeout=OLLAMA_TIMEOUT,
        )
        response.raise_for_status()
        answer = response.json().get("message", {}).get("content", "").strip()
        if not answer:
            raise RAGServiceError("Ollama không trả về câu trả lời tài chính.")

        source_text = f"{question}\n{verified_answer}\n{context}"
        allowed_numbers = {
            re.sub(r"[.,]", "", value)
            for value in re.findall(r"(?<!\w)\d[\d.,]*(?!\w)", source_text)
        }
        answer_numbers = {
            re.sub(r"[.,]", "", value)
            for value in re.findall(r"(?<!\w)\d[\d.,]*(?!\w)", answer)
        }
        if not answer_numbers.issubset(allowed_numbers):
            raise RAGServiceError(
                "Câu trả lời AI có số liệu không nằm trong kết quả MySQL."
            )
        return answer
    except requests.exceptions.ConnectionError as error:
        raise RAGServiceError(
            f"Không kết nối được Ollama. Hãy kiểm tra mô hình {LLM_MODEL}."
        ) from error
    except requests.exceptions.Timeout as error:
        raise RAGServiceError("Ollama phản hồi quá thời gian chờ.") from error
    except requests.exceptions.RequestException as error:
        raise RAGServiceError("Có lỗi khi gọi Ollama.") from error
    except (ValueError, KeyError, TypeError) as error:
        if isinstance(error, RAGServiceError):
            raise
        raise RAGServiceError(
            "Không đọc được phản hồi hợp lệ từ Ollama."
        ) from error


# =========================
# MAIN
# =========================

def main():
    print("=" * 50)
    print("RAG - TRỢ LÝ QUẢN LÝ TÀI CHÍNH CÁ NHÂN")
    print("=" * 50)

    try:
        embedding_model, collection = initialize_rag()
    except Exception as error:
        print(f"Không khởi tạo được RAG: {error}")
        return

    print("\nNhập 'exit' để thoát.")

    while True:
        try:
            question = input("\nÔng hỏi: ").strip()
        except (EOFError, KeyboardInterrupt):
            print("\nĐã thoát chương trình.")
            break

        if question.lower() in ["exit", "quit", "thoat"]:
            print("Tạm biệt ông!")
            break

        if not question:
            print("Ông hãy nhập câu hỏi.")
            continue

        start_time = time.time()

        print("\nĐang tìm tài liệu và tạo câu trả lời...")

        # Xử lý phép tính bằng Python, không cần LLM.
        budget_answer = handle_budget_question(question)

        if budget_answer is not None:
            print("\n=== CÂU TRẢ LỜI ===")
            print(budget_answer)
            print(
                f"\nThời gian xử lý: "
                f"{time.time() - start_time:.2f} giây"
            )
            continue

        # RAG retrieval
        retrieval_start = time.time()

        sources = retrieve_documents(
            question,
            embedding_model,
            collection
        )

        retrieval_time = time.time() - retrieval_start

        # LLM generation
        generation_start = time.time()

        answer = generate_answer(
            question,
            sources
        )

        generation_time = time.time() - generation_start

        print("\n=== CÂU TRẢ LỜI ===")
        print(answer)

        print_sources(sources)

        print("\n=== THỐNG KÊ ===")
        print(f"Thời gian truy xuất: {retrieval_time:.2f} giây")
        print(f"Thời gian tạo câu trả lời: {generation_time:.2f} giây")
        print(f"Tổng thời gian: {time.time() - start_time:.2f} giây")


if __name__ == "__main__":
    main()
    main()