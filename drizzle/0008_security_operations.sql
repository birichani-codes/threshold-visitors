CREATE TABLE security_operations (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, data TEXT NOT NULL);
CREATE TABLE security_photos (id TEXT PRIMARY KEY, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, location_id TEXT NOT NULL, caption TEXT NOT NULL, payload_enc TEXT NOT NULL, actor TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX security_photos_entity ON security_photos(entity_type,entity_id);
CREATE TABLE gate_decisions (id TEXT PRIMARY KEY, location_id TEXT NOT NULL, subject TEXT NOT NULL, action TEXT NOT NULL, actor TEXT NOT NULL, details TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX gate_decisions_location ON gate_decisions(location_id,created_at);
