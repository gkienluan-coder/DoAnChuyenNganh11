-- Chạy sau INSTALL_ALL.sql và npm run seed-demo. Không thay đổi dữ liệu.
USE quan_ly_thu_chi;
SET @uid=(SELECT id FROM users WHERE email='demo.hien@example.test');
SET @begin='2026-10-01';
SET @end='2026-11-01';
-- B / Hiền: tài khoản và phiên (không đọc hash hoặc JWT).
SELECT id,full_name,email,currency,status FROM users WHERE id=@uid;
SELECT id,ip_address,user_agent,created_at,last_seen_at,expires_at
FROM user_sessions WHERE user_id=@uid AND revoked_at IS NULL AND expires_at>NOW();
-- C / An: trang giao dịch và số dư ví. Chuyển tiền không được tính hai lần.
SELECT t.id,t.transaction_date,w.name AS wallet,c.name AS category,t.type,t.amount,t.currency
FROM transactions t JOIN wallets w ON w.id=t.wallet_id
LEFT JOIN categories c ON c.id=t.category_id
WHERE t.user_id=@uid AND t.transaction_date>=@begin AND t.transaction_date<@end
ORDER BY t.transaction_date DESC,t.id DESC LIMIT 20;
SELECT w.id,w.name,w.currency,
 w.initial_balance+COALESCE(x.net,0)+COALESCE(ti.amount,0)-COALESCE(tof.amount,0) AS balance
FROM wallets w
LEFT JOIN (SELECT wallet_id,SUM(CASE WHEN type='income' THEN amount WHEN type='expense' THEN -amount ELSE 0 END) net FROM transactions WHERE user_id=@uid GROUP BY wallet_id) x ON x.wallet_id=w.id
LEFT JOIN (SELECT to_wallet_id,SUM(to_amount) amount FROM wallet_transfers WHERE user_id=@uid GROUP BY to_wallet_id) ti ON ti.to_wallet_id=w.id
LEFT JOIN (SELECT from_wallet_id,SUM(from_amount) amount FROM wallet_transfers WHERE user_id=@uid GROUP BY from_wallet_id) tof ON tof.from_wallet_id=w.id
WHERE w.user_id=@uid;
-- D / Huy: mức sử dụng ngân sách theo tháng và tiến độ mục tiêu.
SELECT b.id,c.name,b.month,b.limit_amount,b.currency,COALESCE(SUM(t.amount),0) AS spent
FROM budgets b JOIN categories c ON c.id=b.category_id
LEFT JOIN transactions t ON t.user_id=b.user_id AND t.category_id=b.category_id
 AND t.type='expense' AND t.currency=b.currency AND t.transaction_date>=b.month
 AND t.transaction_date<DATE_ADD(b.month,INTERVAL 1 MONTH)
WHERE b.user_id=@uid AND b.month=@begin
GROUP BY b.id,c.name,b.month,b.limit_amount,b.currency;
SELECT g.id,g.name,g.currency,g.target_amount,
 COALESCE(SUM(CASE WHEN e.entry_type='deposit' THEN e.amount ELSE -e.amount END),0) AS saved
FROM saving_goals g LEFT JOIN saving_goal_entries e ON e.goal_id=g.id
WHERE g.user_id=@uid GROUP BY g.id,g.name,g.currency,g.target_amount;
-- E / Phát: thu/chi theo tháng, tiền tệ; chi theo danh mục.
SELECT currency,type,SUM(amount) AS total FROM transactions
WHERE user_id=@uid AND transaction_date>=@begin AND transaction_date<@end AND type IN ('income','expense')
GROUP BY currency,type;
SELECT c.name,t.currency,SUM(t.amount) AS spent FROM transactions t
LEFT JOIN categories c ON c.id=t.category_id
WHERE t.user_id=@uid AND t.type='expense' AND t.transaction_date>=@begin AND t.transaction_date<@end
GROUP BY c.name,t.currency ORDER BY spent DESC;
-- A / Luân: chat riêng và đoạn tài liệu RAG có quyền truy cập. Embedding do A tạo.
SELECT m.id,m.role,m.content FROM ai_messages m JOIN ai_conversations c ON c.id=m.conversation_id
WHERE c.user_id=@uid ORDER BY m.id;
SELECT d.id,d.title,d.status,k.chunk_index,k.content FROM rag_documents d
JOIN rag_chunks k ON k.document_id=d.id
WHERE d.user_id=@uid OR d.user_id IS NULL ORDER BY d.id,k.chunk_index;
-- Ví dụ đo kế hoạch; đây không phải kết luận hiệu năng trên dữ liệu lớn.
EXPLAIN ANALYZE SELECT id,amount,type FROM transactions
WHERE user_id=@uid AND transaction_date>=@begin AND transaction_date<@end
ORDER BY transaction_date DESC,id DESC LIMIT 20;
