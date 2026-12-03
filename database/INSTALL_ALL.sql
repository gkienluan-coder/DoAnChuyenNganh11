-- Chạy toàn bộ file trong Workbench. Không xóa dữ liệu.
CREATE DATABASE IF NOT EXISTS quan_ly_thu_chi CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE quan_ly_thu_chi;
CREATE TABLE IF NOT EXISTS users (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 full_name VARCHAR(100) NOT NULL,
 email VARCHAR(190) NULL UNIQUE,
 phone VARCHAR(30) NULL,
 phone_normalized VARCHAR(20) NULL UNIQUE,
 password_hash VARCHAR(255) NOT NULL,
 avatar_url VARCHAR(500) NULL,
 currency CHAR(3) NOT NULL DEFAULT 'VND',
 language ENUM('vi','en') NOT NULL DEFAULT 'vi',
 onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
 onboarding_skipped BOOLEAN NOT NULL DEFAULT FALSE,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 CONSTRAINT chk_user_contact CHECK (email IS NOT NULL OR phone_normalized IS NOT NULL)
);
CREATE TABLE IF NOT EXISTS wallets (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,user_id BIGINT UNSIGNED NOT NULL,name VARCHAR(100) NOT NULL,type ENUM('cash','bank','ewallet','other') NOT NULL DEFAULT 'cash',initial_balance DECIMAL(18,2) NOT NULL DEFAULT 0,currency CHAR(3) NOT NULL DEFAULT 'VND',created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS categories (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,user_id BIGINT UNSIGNED NULL,name VARCHAR(80) NOT NULL,type ENUM('income','expense') NOT NULL,icon VARCHAR(40) NULL,is_default BOOLEAN NOT NULL DEFAULT FALSE,FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS transactions (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,user_id BIGINT UNSIGNED NOT NULL,wallet_id BIGINT UNSIGNED NOT NULL,category_id BIGINT UNSIGNED NULL,type ENUM('income','expense','transfer') NOT NULL,amount DECIMAL(18,2) NOT NULL,currency CHAR(3) NOT NULL DEFAULT 'VND',exchange_rate_to_base DECIMAL(20,8) NULL,base_currency CHAR(3) NULL,base_amount DECIMAL(18,2) NULL,note VARCHAR(255) NULL,transaction_date DATETIME NOT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,FOREIGN KEY(wallet_id) REFERENCES wallets(id),FOREIGN KEY(category_id) REFERENCES categories(id));
CREATE TABLE IF NOT EXISTS saving_goals (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,user_id BIGINT UNSIGNED NOT NULL,name VARCHAR(120) NOT NULL,target_amount DECIMAL(18,2) NOT NULL,deadline DATE NULL,currency CHAR(3) NOT NULL DEFAULT 'VND',created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS saving_goal_entries (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,goal_id BIGINT UNSIGNED NOT NULL,wallet_id BIGINT UNSIGNED NULL,amount DECIMAL(18,2) NOT NULL,entry_type ENUM('deposit','withdraw') NOT NULL,note VARCHAR(255) NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(goal_id) REFERENCES saving_goals(id) ON DELETE CASCADE,FOREIGN KEY(wallet_id) REFERENCES wallets(id));

-- SECURITY/AUTH V3:
-- Các phần session, nhật ký, view, chỉ mục và thủ tục được cài trong cùng file này.


USE quan_ly_thu_chi;

-- V2 migration for MySQL 8.0.46.
-- Safe to run on the V1 schema. This script checks metadata before adding columns/indexes.

-- Email or phone registration: email is optional.
ALTER TABLE users MODIFY email VARCHAR(190) NULL;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME='users' AND COLUMN_NAME='phone_normalized') = 0,
  'ALTER TABLE users ADD COLUMN phone_normalized VARCHAR(20) NULL AFTER phone',
  'SELECT ''users.phone_normalized already exists'''
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME='users' AND COLUMN_NAME='language') = 0,
  'ALTER TABLE users ADD COLUMN language ENUM(''vi'',''en'') NOT NULL DEFAULT ''vi'' AFTER currency',
  'SELECT ''users.language already exists'''
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME='users' AND COLUMN_NAME='onboarding_completed') = 0,
  'ALTER TABLE users ADD COLUMN onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE AFTER language',
  'SELECT ''users.onboarding_completed already exists'''
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME='users' AND COLUMN_NAME='onboarding_skipped') = 0,
  'ALTER TABLE users ADD COLUMN onboarding_skipped BOOLEAN NOT NULL DEFAULT FALSE AFTER onboarding_completed',
  'SELECT ''users.onboarding_skipped already exists'''
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME='users' AND INDEX_NAME='ux_users_phone_normalized') = 0,
  'CREATE UNIQUE INDEX ux_users_phone_normalized ON users(phone_normalized)',
  'SELECT ''ux_users_phone_normalized already exists'''
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME='transactions' AND COLUMN_NAME='currency') = 0,
  'ALTER TABLE transactions ADD COLUMN currency CHAR(3) NOT NULL DEFAULT ''VND'' AFTER amount',
  'SELECT ''transactions.currency already exists'''
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME='transactions' AND COLUMN_NAME='exchange_rate_to_base') = 0,
  'ALTER TABLE transactions ADD COLUMN exchange_rate_to_base DECIMAL(20,8) NULL AFTER currency',
  'SELECT ''transactions.exchange_rate_to_base already exists'''
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME='transactions' AND COLUMN_NAME='base_currency') = 0,
  'ALTER TABLE transactions ADD COLUMN base_currency CHAR(3) NULL AFTER exchange_rate_to_base',
  'SELECT ''transactions.base_currency already exists'''
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME='transactions' AND COLUMN_NAME='base_amount') = 0,
  'ALTER TABLE transactions ADD COLUMN base_amount DECIMAL(18,2) NULL AFTER base_currency',
  'SELECT ''transactions.base_amount already exists'''
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- Verification
SHOW COLUMNS FROM users;
SHOW COLUMNS FROM transactions;


USE quan_ly_thu_chi;

-- =========================================================
-- V3 - USER / AUTHENTICATION / SECURITY
-- Dùng chung cho Web App và môn Hệ quản trị CSDL (MySQL 8+)
-- =========================================================

SET @ddl=IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='users' AND COLUMN_NAME='status')=0, 'ALTER TABLE `users` ADD COLUMN `status` ENUM(''active'',''locked'',''disabled'') NOT NULL DEFAULT ''active''', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl=IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='users' AND COLUMN_NAME='failed_login_count')=0, 'ALTER TABLE `users` ADD COLUMN `failed_login_count` INT UNSIGNED NOT NULL DEFAULT 0', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl=IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='users' AND COLUMN_NAME='locked_until')=0, 'ALTER TABLE `users` ADD COLUMN `locked_until` DATETIME NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl=IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='users' AND COLUMN_NAME='last_login_at')=0, 'ALTER TABLE `users` ADD COLUMN `last_login_at` DATETIME NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl=IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='users' AND COLUMN_NAME='password_changed_at')=0, 'ALTER TABLE `users` ADD COLUMN `password_changed_at` DATETIME NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
CREATE TABLE IF NOT EXISTS user_sessions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  token_jti CHAR(36) NOT NULL,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT ux_user_sessions_jti UNIQUE (token_jti),
  CONSTRAINT fk_user_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX ix_user_sessions_user_active (user_id, revoked_at, expires_at),
  INDEX ix_user_sessions_expires (expires_at)
);

CREATE TABLE IF NOT EXISTS auth_audit_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NULL,
  identifier VARCHAR(190) NULL,
  event_type ENUM('register','login_success','login_failed','logout','password_changed','profile_updated','account_locked') NOT NULL,
  ip_address VARCHAR(45) NULL,
  user_agent VARCHAR(500) NULL,
  detail VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_auth_audit_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX ix_auth_audit_user_time (user_id, created_at),
  INDEX ix_auth_audit_event_time (event_type, created_at),
  INDEX ix_auth_audit_identifier_time (identifier, created_at)
);

-- View phục vụ quản trị/kiểm tra môn CSDL; không trả password_hash.
CREATE OR REPLACE VIEW vw_user_security_summary AS
SELECT
  u.id,
  u.full_name,
  u.email,
  u.phone_normalized,
  u.status,
  u.failed_login_count,
  u.locked_until,
  u.last_login_at,
  u.password_changed_at,
  u.created_at,
  SUM(CASE WHEN s.revoked_at IS NULL AND s.expires_at > NOW() THEN 1 ELSE 0 END) AS active_sessions
FROM users u
LEFT JOIN user_sessions s ON s.user_id = u.id
GROUP BY u.id, u.full_name, u.email, u.phone_normalized, u.status,
         u.failed_login_count, u.locked_until, u.last_login_at,
         u.password_changed_at, u.created_at;

DROP PROCEDURE IF EXISTS sp_record_login_failure;
DELIMITER $$
CREATE PROCEDURE sp_record_login_failure(IN p_user_id BIGINT UNSIGNED)
BEGIN
  DECLARE v_count INT DEFAULT 0;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
  START TRANSACTION;
    SELECT failed_login_count INTO v_count
    FROM users WHERE id = p_user_id FOR UPDATE;

    SET v_count = v_count + 1;
    IF v_count >= 5 THEN
      UPDATE users
      SET failed_login_count = 0,
          status = 'locked',
          locked_until = DATE_ADD(NOW(), INTERVAL 15 MINUTE)
      WHERE id = p_user_id;
    ELSE
      UPDATE users SET failed_login_count = v_count WHERE id = p_user_id;
    END IF;
  COMMIT;
END$$
DELIMITER ;

DROP PROCEDURE IF EXISTS sp_record_login_success;
DELIMITER $$
CREATE PROCEDURE sp_record_login_success(IN p_user_id BIGINT UNSIGNED)
BEGIN
  UPDATE users
  SET failed_login_count = 0,
      status = 'active',
      locked_until = NULL,
      last_login_at = NOW()
  WHERE id = p_user_id;
END$$
DELIMITER ;

DROP PROCEDURE IF EXISTS sp_revoke_all_user_sessions;
DELIMITER $$
CREATE PROCEDURE sp_revoke_all_user_sessions(IN p_user_id BIGINT UNSIGNED)
BEGIN
  UPDATE user_sessions
  SET revoked_at = COALESCE(revoked_at, NOW())
  WHERE user_id = p_user_id AND revoked_at IS NULL;
END$$
DELIMITER ;

-- Một số truy vấn minh chứng cho môn Hệ quản trị CSDL:
-- SELECT * FROM vw_user_security_summary ORDER BY created_at DESC;
-- SELECT event_type, COUNT(*) AS total FROM auth_audit_logs GROUP BY event_type;
-- SELECT user_id, COUNT(*) failed_count FROM auth_audit_logs
--   WHERE event_type='login_failed' GROUP BY user_id ORDER BY failed_count DESC;
-- EXPLAIN SELECT * FROM auth_audit_logs WHERE user_id=1 ORDER BY created_at DESC LIMIT 20;


USE quan_ly_thu_chi;

-- =========================================================
-- V4 - KHOI B HOAN CHINH
-- User / Authentication / Security
-- =========================================================

SET @ddl=IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='user_sessions' AND COLUMN_NAME='ip_address')=0, 'ALTER TABLE `user_sessions` ADD COLUMN `ip_address` VARCHAR(45) NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl=IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='user_sessions' AND COLUMN_NAME='user_agent')=0, 'ALTER TABLE `user_sessions` ADD COLUMN `user_agent` VARCHAR(500) NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl=IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='user_sessions' AND COLUMN_NAME='last_seen_at')=0, 'ALTER TABLE `user_sessions` ADD COLUMN `last_seen_at` DATETIME NULL', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT ux_password_reset_hash UNIQUE(token_hash),

  CONSTRAINT fk_password_reset_user
    FOREIGN KEY(user_id)
    REFERENCES users(id)
    ON DELETE CASCADE,

  INDEX ix_password_reset_user_active(user_id, used_at, expires_at),
  INDEX ix_password_reset_expires(expires_at)
);

ALTER TABLE auth_audit_logs
MODIFY event_type ENUM(
  'register',
  'login_success',
  'login_failed',
  'logout',
  'password_changed',
  'profile_updated',
  'account_locked',
  'password_reset_requested',
  'password_reset_completed',
  'session_revoked',
  'all_sessions_revoked'
) NOT NULL;

CREATE OR REPLACE VIEW vw_active_user_sessions AS
SELECT
  s.id,
  s.user_id,
  u.full_name,
  u.email,
  s.token_jti,
  s.ip_address,
  s.user_agent,
  s.created_at,
  s.last_seen_at,
  s.expires_at
FROM user_sessions s
JOIN users u ON u.id = s.user_id
WHERE s.revoked_at IS NULL
  AND s.expires_at > NOW();


DROP PROCEDURE IF EXISTS sp_revoke_other_user_sessions;

DELIMITER $$

CREATE PROCEDURE sp_revoke_other_user_sessions(
  IN p_user_id BIGINT UNSIGNED,
  IN p_current_jti CHAR(36)
)
BEGIN
  START TRANSACTION;

    UPDATE user_sessions
    SET revoked_at = COALESCE(revoked_at, NOW())
    WHERE user_id = p_user_id
      AND token_jti <> p_current_jti
      AND revoked_at IS NULL;

  COMMIT;
END$$

DELIMITER ;


DROP PROCEDURE IF EXISTS sp_complete_password_reset;

DELIMITER $$

CREATE PROCEDURE sp_complete_password_reset(
  IN p_user_id BIGINT UNSIGNED,
  IN p_token_hash CHAR(64),
  IN p_new_password_hash VARCHAR(255)
)
BEGIN

  DECLARE v_token_id BIGINT UNSIGNED DEFAULT NULL;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;

  START TRANSACTION;

    SELECT id
    INTO v_token_id
    FROM password_reset_tokens
    WHERE user_id = p_user_id
      AND token_hash = p_token_hash
      AND used_at IS NULL
      AND expires_at > NOW()
    ORDER BY id DESC
    LIMIT 1
    FOR UPDATE;

    IF v_token_id IS NULL THEN
      SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'RESET_TOKEN_INVALID';
    END IF;

    UPDATE users
    SET
      password_hash = p_new_password_hash,
      password_changed_at = NOW(),
      failed_login_count = 0,
      status = 'active',
      locked_until = NULL
    WHERE id = p_user_id;

    UPDATE password_reset_tokens
    SET used_at = NOW()
    WHERE id = v_token_id;

    UPDATE password_reset_tokens
    SET used_at = COALESCE(used_at, NOW())
    WHERE user_id = p_user_id
      AND id <> v_token_id
      AND used_at IS NULL;

    UPDATE user_sessions
    SET revoked_at = COALESCE(revoked_at, NOW())
    WHERE user_id = p_user_id
      AND revoked_at IS NULL;

  COMMIT;

END$$

DELIMITER ;

-- V5: OTP email thật và CSDL chung. Không xóa bảng hoặc dữ liệu cũ.
-- Yêu cầu MySQL Server 8.0.16 trở lên. Chạy V1, V2, V3, V4 trước V5.
USE quan_ly_thu_chi;

CREATE TABLE IF NOT EXISTS password_reset_otps (
 id CHAR(36) PRIMARY KEY,
 user_id BIGINT UNSIGNED NOT NULL,
 otp_hash CHAR(64) NOT NULL,
 attempts INT UNSIGNED NOT NULL DEFAULT 0,
 delivery_status ENUM('pending','sent','failed') NOT NULL DEFAULT 'pending',
 expires_at DATETIME NOT NULL,
 used_at DATETIME NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
 INDEX ix_otp_user_created(user_id,created_at),
 INDEX ix_otp_expiry(expires_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS budgets (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 user_id BIGINT UNSIGNED NOT NULL,
 category_id BIGINT UNSIGNED NOT NULL,
 month DATE NOT NULL COMMENT 'Ngày đầu tháng ngân sách',
 limit_amount DECIMAL(18,2) NOT NULL,
 currency CHAR(3) NOT NULL DEFAULT 'VND',
 warning_percent TINYINT UNSIGNED NOT NULL DEFAULT 80,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
 FOREIGN KEY(category_id) REFERENCES categories(id),
 UNIQUE KEY ux_budget_period(user_id,category_id,month,currency),
 CHECK(limit_amount>0), CHECK(DAY(month)=1), CHECK(warning_percent BETWEEN 1 AND 100), CHECK(currency IN ('VND','USD'))
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS recurring_transactions (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 user_id BIGINT UNSIGNED NOT NULL,
 wallet_id BIGINT UNSIGNED NOT NULL,
 category_id BIGINT UNSIGNED NULL,
 type ENUM('income','expense') NOT NULL,
 amount DECIMAL(18,2) NOT NULL,
 currency CHAR(3) NOT NULL DEFAULT 'VND',
 frequency ENUM('daily','weekly','monthly','yearly') NOT NULL,
 next_run_date DATE NOT NULL,
 end_date DATE NULL,
 is_active BOOLEAN NOT NULL DEFAULT TRUE,
 note VARCHAR(255) NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
 FOREIGN KEY(wallet_id) REFERENCES wallets(id),
 FOREIGN KEY(category_id) REFERENCES categories(id),
 INDEX ix_recurring_due(is_active,next_run_date),
 INDEX ix_recurring_user(user_id,next_run_date),
 CHECK(amount>0), CHECK(currency IN ('VND','USD')), CHECK(end_date IS NULL OR end_date>=next_run_date)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS recurring_executions (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 recurring_id BIGINT UNSIGNED NOT NULL,
 due_date DATE NOT NULL,
 transaction_id BIGINT UNSIGNED NOT NULL,
 FOREIGN KEY(recurring_id) REFERENCES recurring_transactions(id) ON DELETE CASCADE,
 FOREIGN KEY(transaction_id) REFERENCES transactions(id),
 UNIQUE KEY ux_recurring_once(recurring_id,due_date)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS wallet_transfers (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 user_id BIGINT UNSIGNED NOT NULL,
 from_wallet_id BIGINT UNSIGNED NOT NULL,
 to_wallet_id BIGINT UNSIGNED NOT NULL,
 from_amount DECIMAL(18,2) NOT NULL,
 to_amount DECIMAL(18,2) NOT NULL,
 exchange_rate DECIMAL(20,8) NOT NULL DEFAULT 1,
 note VARCHAR(255) NULL,
 transferred_at DATETIME NOT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
 FOREIGN KEY(from_wallet_id) REFERENCES wallets(id),
 FOREIGN KEY(to_wallet_id) REFERENCES wallets(id),
 INDEX ix_transfer_user_time(user_id,transferred_at),
 CHECK(from_wallet_id<>to_wallet_id), CHECK(from_amount>0), CHECK(to_amount>0), CHECK(exchange_rate>0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS alerts (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 user_id BIGINT UNSIGNED NOT NULL,
 budget_id BIGINT UNSIGNED NULL,
 goal_id BIGINT UNSIGNED NULL,
 type ENUM('budget_near','budget_exceeded','saving_due','system') NOT NULL,
 message VARCHAR(500) NOT NULL,
 is_read BOOLEAN NOT NULL DEFAULT FALSE,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
 FOREIGN KEY(budget_id) REFERENCES budgets(id) ON DELETE SET NULL,
 FOREIGN KEY(goal_id) REFERENCES saving_goals(id) ON DELETE SET NULL,
 INDEX ix_alert_user_read_time(user_id,is_read,created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS audit_logs (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 user_id BIGINT UNSIGNED NULL,
 action VARCHAR(80) NOT NULL,
 entity_type VARCHAR(80) NOT NULL,
 entity_id BIGINT UNSIGNED NULL,
 detail JSON NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL,
 INDEX ix_audit_user_time(user_id,created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS ai_conversations (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 user_id BIGINT UNSIGNED NOT NULL,
 title VARCHAR(190) NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
 UNIQUE KEY ux_ai_owner(id,user_id),
 INDEX ix_ai_user_time(user_id,updated_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS ai_messages (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 conversation_id BIGINT UNSIGNED NOT NULL,
 role ENUM('user','assistant','tool') NOT NULL,
 content MEDIUMTEXT NOT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(conversation_id) REFERENCES ai_conversations(id) ON DELETE CASCADE,
 INDEX ix_ai_messages_page(conversation_id,id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS rag_documents (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 user_id BIGINT UNSIGNED NULL COMMENT 'NULL là tài liệu kiến thức dùng chung',
 title VARCHAR(255) NOT NULL,
 source VARCHAR(500) NULL,
 content LONGTEXT NOT NULL,
 status ENUM('pending','ready','failed') NOT NULL DEFAULT 'pending',
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
 INDEX ix_rag_owner_status(user_id,status),
 FULLTEXT KEY ft_rag_documents(title,content)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS rag_chunks (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 document_id BIGINT UNSIGNED NOT NULL,
 chunk_index INT UNSIGNED NOT NULL,
 content TEXT NOT NULL,
 embedding JSON NULL COMMENT 'Vector tùy mô hình; tìm kiếm ngữ nghĩa do khối A xử lý',
 embedding_model VARCHAR(120) NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(document_id) REFERENCES rag_documents(id) ON DELETE CASCADE,
 UNIQUE KEY ux_rag_chunk(document_id,chunk_index),
 FULLTEXT KEY ft_rag_chunks(content)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS ai_agent_logs (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 user_id BIGINT UNSIGNED NOT NULL,
 conversation_id BIGINT UNSIGNED NULL,
 tool_name VARCHAR(120) NOT NULL,
 status ENUM('success','error') NOT NULL,
 request_data JSON NULL,
 result_data JSON NULL,
 duration_ms INT UNSIGNED NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
 FOREIGN KEY(conversation_id,user_id) REFERENCES ai_conversations(id,user_id),
 INDEX ix_agent_user_time(user_id,created_at),
 INDEX ix_agent_status_time(status,created_at)
) ENGINE=InnoDB;

SET @ddl=IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='transactions' AND INDEX_NAME='ix_tx_user_date')=0,'ALTER TABLE `transactions` ADD INDEX `ix_tx_user_date` (user_id,transaction_date,id)','SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl=IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='transactions' AND INDEX_NAME='ix_tx_wallet_date')=0,'ALTER TABLE `transactions` ADD INDEX `ix_tx_wallet_date` (wallet_id,transaction_date)','SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl=IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='transactions' AND INDEX_NAME='ix_tx_user_category_date')=0,'ALTER TABLE `transactions` ADD INDEX `ix_tx_user_category_date` (user_id,category_id,transaction_date)','SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl=IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='saving_goals' AND INDEX_NAME='ix_goal_user_deadline')=0,'ALTER TABLE `saving_goals` ADD INDEX `ix_goal_user_deadline` (user_id,deadline)','SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl=IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='saving_goal_entries' AND INDEX_NAME='ix_goal_entry_page')=0,'ALTER TABLE `saving_goal_entries` ADD INDEX `ix_goal_entry_page` (goal_id,id)','SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- Nâng cấp từ bản đã chạy: thêm kênh gửi OTP, giữ nguyên dữ liệu.
USE quan_ly_thu_chi;
SET @ddl=IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='password_reset_otps' AND COLUMN_NAME='delivery_channel')=0,'ALTER TABLE password_reset_otps ADD COLUMN delivery_channel ENUM(''email'',''sms'') NOT NULL DEFAULT ''email'' AFTER delivery_status','SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
