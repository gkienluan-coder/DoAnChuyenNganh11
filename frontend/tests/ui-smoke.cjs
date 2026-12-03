const { chromium } = require("playwright");

async function run() {
  const browser = await chromium.launch({ headless: true });
  const results = [];
  const check = (name, ok, detail = "") =>
    results.push({ name, status: ok ? "PASS" : "FAIL", detail });

  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto("http://127.0.0.1:5173", { waitUntil: "networkidle" });

    await page.getByLabel("Email hoặc số điện thoại").fill("demo.hien@example.test");
    await page.locator('input[type="password"]').fill("Demo@2026");
    await page.locator("form button.primary").click();
    await page.waitForLoadState("networkidle");
    check(
      "Đăng nhập tài khoản demo",
      (await page.getByText("Tài khoản mẫu chung").count()) > 0,
      "Sau đăng nhập mong đợi tên tài khoản demo.",
    );

    const transactionNav = page.getByText("Giao dịch", { exact: true }).first();
    if ((await transactionNav.count()) > 0) {
      await transactionNav.click();
      await page.waitForLoadState("networkidle");
      check(
        "Danh sách giao dịch",
        (await page.getByText(/ăn uống|di chuyển|lương|nhà ở/i).count()) > 0,
        "Kiểm tra giao diện có danh mục giao dịch mẫu.",
      );
    } else {
      check("Danh sách giao dịch", false, "Không tìm thấy nút điều hướng Giao dịch.");
    }

    const aiLauncher = page.locator(".chatLauncher");
    if ((await aiLauncher.count()) > 0) {
      await aiLauncher.click();
      const composer = page.locator(".chatComposer textarea");
      await composer.fill("Tháng này tôi đã chi bao nhiêu?");
      await composer.press("Enter");
      await page.waitForTimeout(3000);
      check(
        "Chatbot AI",
        (await page.locator(".chatAnswer").count()) > 0,
        "Câu hỏi đã được gửi và chatbot có phần trả lời.",
      );
      check(
        "Hiển thị thống kê chatbot",
        (await page.locator(".chatVisualization").count()) > 0,
        "Phản hồi tài chính cấu trúc có bảng/biểu đồ.",
      );
    } else {
      check("Chatbot AI", false, "Không tìm thấy nút mở chatbot.");
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    check(
      "Responsive mobile",
      await page.locator(".chatWidget").isVisible(),
      "Chat widget vẫn hiển thị ở viewport 390x844.",
    );

    const logoutButton = page.getByRole("button", { name: "Đăng xuất", exact: true }).first();
    if ((await logoutButton.count()) > 0) {
      await logoutButton.click();
      await page.waitForLoadState("networkidle");
      check(
        "Đăng xuất",
        (await page.getByRole("heading", { name: "Chào mừng bạn trở lại" }).count()) > 0 ||
          (await page.getByRole("button", { name: "Đăng nhập", exact: true }).count()) > 0,
        "Sau đăng xuất mong đợi quay về màn hình đăng nhập.",
      );
    } else {
      check("Đăng xuất", false, "Không tìm thấy nút đăng xuất.");
    }
  } catch (error) {
    results.push({ name: "Khởi chạy Playwright", status: "FAIL", detail: error.message });
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify(results, null, 2));
  if (results.some((item) => item.status === "FAIL")) process.exitCode = 1;
}

run();
