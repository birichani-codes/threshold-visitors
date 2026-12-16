-- Keep the original gate id so historical visits, duty and shift links remain valid.
UPDATE security_operations
SET data=json_set(data,'$.gates',json((SELECT json_group_array(json(CASE WHEN json_extract(value,'$.id')='main-gate' AND json_extract(value,'$.name')='Main gate' THEN json_set(value,'$.name','GATE A') ELSE value END)) FROM json_each(data,'$.gates')))),revision=revision+1
WHERE EXISTS(SELECT 1 FROM json_each(data,'$.gates') WHERE json_extract(value,'$.id')='main-gate' AND json_extract(value,'$.name')='Main gate');
UPDATE security_operations SET data=json_insert(data,'$.gates[#]',json('{"id":"gate-b","locationId":"main","name":"GATE B","active":true}')),revision=revision+1
WHERE NOT EXISTS(SELECT 1 FROM json_each(data,'$.gates') WHERE json_extract(value,'$.id')='gate-b' OR (json_extract(value,'$.locationId')='main' AND upper(json_extract(value,'$.name'))='GATE B'));
UPDATE security_operations SET data=json_insert(data,'$.gates[#]',json('{"id":"gate-c","locationId":"main","name":"GATE C","active":true}')),revision=revision+1
WHERE NOT EXISTS(SELECT 1 FROM json_each(data,'$.gates') WHERE json_extract(value,'$.id')='gate-c' OR (json_extract(value,'$.locationId')='main' AND upper(json_extract(value,'$.name'))='GATE C'));
