-- The default location groups the gates, reception and weighbridge. It is not reception.
-- Only change the original generated label; preserve explicitly named locations and all IDs.
UPDATE security_operations
SET data=json_set(data,'$.locations',json(
  (SELECT json_group_array(json(CASE
    WHEN json_extract(value,'$.id')='main' AND json_extract(value,'$.name')='Main reception'
    THEN json_set(value,'$.name','Facility') ELSE value END))
  FROM json_each(data,'$.locations'))
)),revision=revision+1
WHERE EXISTS (SELECT 1 FROM json_each(data,'$.locations')
  WHERE json_extract(value,'$.id')='main' AND json_extract(value,'$.name')='Main reception');
