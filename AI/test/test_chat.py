import unittest
from unittest.mock import patch

from rag.chat import (
    RAGServiceError,
    generate_finance_answer,
    handle_budget_question,
    is_personal_finance_question,
)

with patch("rag.chat.initialize_rag", return_value=(None, None)):
    import app as ai_app


class BudgetQuestionTests(unittest.TestCase):
    def test_personal_finance_classifier(self):
        self.assertTrue(is_personal_finance_question("Ngày 19/11/2026 tôi đã chi những gì?"))
        self.assertTrue(is_personal_finance_question("Tháng này khoản chi lớn nhất của tôi là gì?"))
        self.assertTrue(is_personal_finance_question("Ngày 25 tháng 10 năm 2026 tôi đã tiêu bao nhiêu tiền?"))
        self.assertTrue(is_personal_finance_question("Tháng 10/2026 tôi đã tiêu tổng cộng bao nhiêu?"))
        self.assertTrue(is_personal_finance_question("Ngày nào tôi tiêu nhiều tiền nhất?"))
        self.assertTrue(is_personal_finance_question("Từ ngày 01/10 đến ngày 20/10 tôi đã tiêu bao nhiêu?"))
        self.assertFalse(is_personal_finance_question("Tính quy tắc 50/30/20 với thu nhập 10 triệu"))
        self.assertFalse(is_personal_finance_question("Quy tắc 50/30/20 là gì?"))

    def test_explanation_question_is_left_for_rag(self):
        answer = handle_budget_question("Quy tắc 50/30/20 là gì?")

        self.assertIsNone(answer)

    def test_income_question_uses_exact_503020_calculation(self):
        answer = handle_budget_question(
            "Tính quy tắc 50/30/20 với thu nhập 10 triệu"
        )

        self.assertIsNotNone(answer)
        self.assertIn("Thu nhập: 10.000.000 đồng", answer)
        self.assertIn("Nhu cầu thiết yếu: 5.000.000 đồng", answer)
        self.assertIn("Mong muốn cá nhân: 3.000.000 đồng", answer)
        self.assertIn("Tiết kiệm hoặc trả nợ: 2.000.000 đồng", answer)

    def test_calculation_without_income_still_requests_income(self):
        answer = handle_budget_question("Tính quy tắc 50/30/20")

        self.assertIsNotNone(answer)
        self.assertIn("Hãy cho biết thu nhập", answer)


class ChatRouteTests(unittest.TestCase):
    def setUp(self):
        with patch("app.initialize_rag", return_value=("model", "collection")):
            self.client = ai_app.create_app().test_client()

    def test_concept_question_uses_rag_route(self):
        question = "Quy tắc 50/30/20 là gì?"
        sources = [{"source": "finance.txt", "chunk": 0, "distance": 0.9}]
        with (
            patch("app.retrieve_documents", return_value=sources) as retrieve,
            patch(
                "app.generate_answer",
                return_value="Quy tắc phân bổ thu nhập.",
            ) as generate,
        ):
            response = self.client.post(
                "/api/chat",
                json={"question": question},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["type"], "rag")
        self.assertEqual(response.json["answer"], "Quy tắc phân bổ thu nhập.")
        retrieve.assert_called_once()
        generate.assert_called_once_with(
            question,
            sources,
            raise_on_error=True,
        )

    def test_income_calculation_does_not_use_rag(self):
        with (
            patch("app.retrieve_documents") as retrieve,
            patch("app.generate_answer") as generate,
        ):
            response = self.client.post(
                "/api/chat",
                json={
                    "question": "Tính quy tắc 50/30/20 với thu nhập 10 triệu"
                },
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["type"], "budget")
        self.assertIn("5.000.000 đồng", response.json["answer"])
        self.assertIn("3.000.000 đồng", response.json["answer"])
        self.assertIn("2.000.000 đồng", response.json["answer"])
        retrieve.assert_not_called()
        generate.assert_not_called()

    def test_personal_question_requires_internal_finance_service(self):
        with (
            patch("app.requests.post") as post,
            patch("app.retrieve_documents") as retrieve,
            patch("app.generate_answer") as generate,
        ):
            post.return_value.ok = False
            post.return_value.status_code = 503
            response = self.client.post(
                "/api/chat",
                json={
                    "question": "Ngày 19/11/2026 tôi đã chi những gì?",
                    "identity": "signed.identity",
                },
            )

        self.assertEqual(response.status_code, 503)
        self.assertIn("dữ liệu tài chính thực tế", response.json["error"])
        retrieve.assert_not_called()
        generate.assert_not_called()

    def test_personal_question_uses_backend_summary_and_ollama_narration(self):
        question = "Ngày 25 tháng 10 năm 2026 tôi đã tiêu bao nhiêu tiền?"
        summary = {
            "intent": "expense",
            "period": {"type": "day", "label": "ngày 2026-10-25"},
            "totals": [{"currency": "VND", "expense": "350000.00"}],
        }
        with (
            patch("app.requests.post") as post,
            patch(
                "app.generate_finance_answer",
                return_value="Ngày đó bạn đã chi 350.000 ₫.",
            ) as generate,
            patch("app.retrieve_documents") as retrieve,
        ):
            post.return_value.ok = True
            post.return_value.json.return_value = {
                "answer": "Tổng chi: 350.000 ₫.",
                "summary": summary,
                "sources": [{"source": "Dữ liệu MySQL"}],
            }
            response = self.client.post(
                "/api/chat",
                json={"question": question, "identity": "signed.identity"},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["type"], "finance")
        self.assertEqual(response.json["answer"], "Ngày đó bạn đã chi 350.000 ₫.")
        self.assertEqual(response.json["summary"], summary)
        post.assert_called_once()
        self.assertIn("/api/ai/internal/finance", post.call_args.args[0])
        generate.assert_called_once()
        retrieve.assert_not_called()

    def test_personal_question_without_signed_identity_never_falls_back_to_rag(self):
        with (
            patch("app.requests.post") as post,
            patch("app.retrieve_documents") as retrieve,
            patch("app.generate_answer") as generate,
        ):
            response = self.client.post(
                "/api/chat",
                json={"question": "Hôm qua tôi đã chi bao nhiêu?"},
            )

        self.assertEqual(response.status_code, 401)
        post.assert_not_called()
        retrieve.assert_not_called()
        generate.assert_not_called()


class FinanceNarrationTests(unittest.TestCase):
    def test_narration_rejects_numbers_not_present_in_verified_data(self):
        with patch("rag.chat.requests.post") as post:
            post.return_value.raise_for_status.return_value = None
            post.return_value.json.return_value = {
                "message": {"content": "Bạn đã chi 999.000 đồng."}
            }
            with self.assertRaisesRegex(RAGServiceError, "không nằm trong kết quả MySQL"):
                generate_finance_answer(
                    "Hôm qua tôi đã chi bao nhiêu?",
                    {
                        "answer": "Tổng chi: 350.000 ₫.",
                        "summary": {"totals": [{"expense": "350000.00"}]},
                    },
                )


if __name__ == "__main__":
    unittest.main()
