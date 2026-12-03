// Dữ liệu phát triển độc lập; không xóa hoặc sửa dữ liệu có sẵn.
import bcrypt from "bcryptjs";
import { pool } from "../src/config/db.js";
export async function seedDemo() {
  const conn = await pool.getConnection();
  const accounts = [
    ["demo.hien@example.test", "Tài khoản mẫu chung"],
    ["demo.khac@example.test", "Tài khoản kiểm tra phân quyền"],
  ];
  const password = "Demo@2026";
  try {
    await conn.beginTransaction();
    const hash = await bcrypt.hash(password, 12);
    const results = [];
    for (const [email, name] of accounts) {
      const [existing] = await conn.query(
        "SELECT id FROM users WHERE email=? FOR UPDATE",
        [email],
      );
      if (existing.length) {
        results.push({ email, id: existing[0].id, created: false });
        continue;
      }
      const [user] = await conn.query(
        "INSERT INTO users(full_name,email,password_hash,onboarding_completed) VALUES(?,?,?,TRUE)",
        [name, email, hash],
      );
      const uid = user.insertId;
      const add = async (sql, values) => {
        const [r] = await conn.query(sql, values);
        return r.insertId;
      };
      const cash = await add(
        "INSERT INTO wallets(user_id,name,type,initial_balance,currency) VALUES(?,'Tiền mặt','cash',2000000,'VND')",
        [uid],
      );
      const bank = await add(
        "INSERT INTO wallets(user_id,name,type,initial_balance,currency) VALUES(?,'Ngân hàng','bank',5000000,'VND')",
        [uid],
      );
      const cat = async (name, type) =>
        add("INSERT INTO categories(user_id,name,type) VALUES(?,?,?)", [
          uid,
          name,
          type,
        ]);
      const salary = await cat("Lương", "income");
      const food = await cat("Ăn uống", "expense");
      const travel = await cat("Di chuyển", "expense");
      const rent = await cat("Nhà ở", "expense");
      const savings = await cat("Trích tiết kiệm", "expense");
      // 3 tháng lịch; ngày cố định để mọi máy nhận cùng bộ dữ liệu.
      for (const month of ["2026-08", "2026-09", "2026-10"]) {
        await add(
          "INSERT INTO transactions(user_id,wallet_id,category_id,type,amount,currency,note,transaction_date) VALUES(?,?,?,'income',12000000,'VND','Lương mẫu',?)",
          [uid, bank, salary, month + "-01 08:00:00"],
        );
        for (let day = 1; day <= 28; day++) {
          const date = month + "-" + String(day).padStart(2, "0") + " 12:00:00";
          await add(
            "INSERT INTO transactions(user_id,wallet_id,category_id,type,amount,currency,note,transaction_date) VALUES(?,?,?,'expense',?,'VND','Ăn uống mẫu',?)",
            [uid, cash, food, 50000 + (day % 5) * 10000, date],
          );
          if (day % 3 === 0)
            await add(
              "INSERT INTO transactions(user_id,wallet_id,category_id,type,amount,currency,note,transaction_date) VALUES(?,?,?,'expense',30000,'VND','Di chuyển mẫu',?)",
              [uid, cash, travel, date],
            );
        }
        const rentTx = await add(
          "INSERT INTO transactions(user_id,wallet_id,category_id,type,amount,currency,note,transaction_date) VALUES(?,?,?,'expense',2500000,'VND','Tiền nhà mẫu',?)",
          [uid, bank, rent, month + "-05 09:00:00"],
        );
        const recur = await add(
          "INSERT INTO recurring_transactions(user_id,wallet_id,category_id,type,amount,currency,frequency,next_run_date,note) VALUES(?,?,?,'expense',2500000,'VND','monthly',?,'Tiền nhà mẫu')",
          [uid, bank, rent, month + "-05"],
        );
        await conn.query(
          "UPDATE recurring_transactions SET is_active=FALSE WHERE id=?",
          [recur],
        );
        await add(
          "INSERT INTO recurring_executions(recurring_id,due_date,transaction_id) VALUES(?,?,?)",
          [recur, month + "-05", rentTx],
        );
        await add(
          "INSERT INTO wallet_transfers(user_id,from_wallet_id,to_wallet_id,from_amount,to_amount,exchange_rate,note,transferred_at) VALUES(?,?,?,3000000,3000000,1,'Rút tiền mặt mẫu',?)",
          [uid, bank, cash, month + "-02 10:00:00"],
        );
        const budget = await add(
          "INSERT INTO budgets(user_id,category_id,month,limit_amount,currency) VALUES(?,?,?,2500000,'VND')",
          [uid, food, month + "-01"],
        );
        if (month === "2026-10")
          await add(
            "INSERT INTO alerts(user_id,budget_id,type,message) VALUES(?,?,'system','Thông báo mẫu để kiểm tra giao diện; không phải cảnh báo tự tính')",
            [uid, budget],
          );
      }
      const goal = await add(
        "INSERT INTO saving_goals(user_id,name,target_amount,deadline,currency) VALUES(?,'Quỹ dự phòng',10000000,'2026-12-31','VND')",
        [uid],
      );
      await add(
        "INSERT INTO transactions(user_id,wallet_id,category_id,type,amount,currency,note,transaction_date) VALUES(?,?,?,'expense',1000000,'VND','Trích quỹ dự phòng mẫu','2026-10-06 10:00:00')",
        [uid, bank, savings],
      );
      await add(
        "INSERT INTO saving_goal_entries(goal_id,wallet_id,amount,entry_type,note,created_at) VALUES(?,?,1000000,'deposit','Nguồn: khoản chi Trích quỹ dự phòng mẫu','2026-10-06 10:00:00')",
        [goal, bank],
      );
      const chat = await add(
        "INSERT INTO ai_conversations(user_id,title) VALUES(?,'Cuộc trò chuyện mẫu')",
        [uid],
      );
      await add(
        "INSERT INTO ai_messages(conversation_id,role,content) VALUES(?,'user','Làm thế nào theo dõi chi tiêu?')",
        [chat],
      );
      await add(
        "INSERT INTO ai_messages(conversation_id,role,content) VALUES(?,'assistant','Nội dung mẫu nhập sẵn để dựng giao diện: ghi thu chi theo ví và danh mục. Đây không phải phản hồi từ mô hình AI.')",
        [chat],
      );
      const document = await add(
        "INSERT INTO rag_documents(user_id,title,source,content,status) VALUES(?,'Hướng dẫn mẫu','seed-demo','Ngân sách là hạn mức chi theo danh mục và tháng. Dữ liệu riêng cần lọc đúng người dùng.','pending')",
        [uid],
      );
      await add(
        "INSERT INTO rag_chunks(document_id,chunk_index,content) VALUES(?,0,'Ngân sách là hạn mức chi theo danh mục và tháng. Dữ liệu riêng cần lọc đúng người dùng.')",
        [document],
      );
      results.push({ email, id: uid, created: true });
    }
    await conn.commit();
    return results;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}
if (process.argv[1]?.endsWith("seed-demo.js")) {
  try {
    const r = await seedDemo();
    for (const u of r)
      console.log(
        `${u.created ? "Đã tạo" : "Đã có, giữ nguyên"}: ${u.email} (user_id=${u.id})`,
      );
    console.log(
      "Mật khẩu khởi tạo cho tài khoản mới: Demo@2026. Chỉ dùng phát triển; email .test không nhận OTP.",
    );
  } catch (e) {
    console.error(
      "Không tạo được dữ liệu mẫu. Kiểm tra .env, MySQL và INSTALL_ALL.sql. Mã lỗi:",
      e.code || e.name,
    );
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
