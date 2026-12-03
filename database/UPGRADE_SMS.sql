-- Nâng cấp từ bản đã chạy: thêm kênh gửi OTP, giữ nguyên dữ liệu.
USE quan_ly_thu_chi;
SET @ddl=IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='password_reset_otps' AND COLUMN_NAME='delivery_channel')=0,'ALTER TABLE password_reset_otps ADD COLUMN delivery_channel ENUM(''email'',''sms'') NOT NULL DEFAULT ''email'' AFTER delivery_status','SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
