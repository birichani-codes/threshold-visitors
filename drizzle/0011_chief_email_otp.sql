ALTER TABLE auth_challenges ADD COLUMN method TEXT NOT NULL DEFAULT 'totp';
ALTER TABLE auth_challenges ADD COLUMN email_code_hash TEXT;
ALTER TABLE auth_session_details ADD COLUMN mfa_method TEXT NOT NULL DEFAULT 'totp';
CREATE UNIQUE INDEX auth_email_challenge_user ON auth_challenges(user_id) WHERE method='email';
