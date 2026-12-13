CREATE TABLE staff_users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', department TEXT NOT NULL DEFAULT '', job_title TEXT NOT NULL DEFAULT '', role TEXT NOT NULL, host_id TEXT, status TEXT NOT NULL, salt TEXT NOT NULL, password_hash TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE staff_sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, scope TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE staff_limits (key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, until_at INTEGER NOT NULL);
CREATE TABLE staff_resets (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE staff_recovery_requests (email TEXT PRIMARY KEY, requested_at TEXT NOT NULL);
