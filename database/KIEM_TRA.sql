USE quan_ly_thu_chi;
SELECT TABLE_NAME, TABLE_TYPE FROM information_schema.TABLES
WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_TYPE,TABLE_NAME;
SHOW COLUMNS FROM password_reset_otps LIKE 'delivery_channel';
SELECT u.id,u.email,COUNT(t.id) AS so_giao_dich,
SUM(CASE WHEN t.type='income' THEN t.amount ELSE 0 END) AS tong_thu,
SUM(CASE WHEN t.type='expense' THEN t.amount ELSE 0 END) AS tong_chi
FROM users u LEFT JOIN transactions t ON t.user_id=u.id
WHERE u.email IN ('demo.hien@example.test','demo.khac@example.test')
GROUP BY u.id,u.email;
