START TRANSACTION;

UPDATE rooms r
JOIN buildings citd ON citd.id = r.building_id AND citd.code = 'CITD'
JOIN buildings cea ON cea.code = 'CEA-II'
SET r.building_id = cea.id,
    r.floor = '1st Floor'
WHERE r.room_number IN (
    'CITD-NA-COOK',
    'CITD-NA-FAB',
    'CITD-NA-LATHE',
    'CITD-NA-LATHE-2'
);

UPDATE buildings
SET status = 'inactive'
WHERE code = 'CITD'
    AND NOT EXISTS (
        SELECT 1
        FROM rooms
        WHERE rooms.building_id = buildings.id
    );

UPDATE rooms r
JOIN buildings cea ON cea.id = r.building_id AND cea.code = 'CEA-II'
SET r.image = NULL,
    r.status = 'unavailable',
    r.description = 'Unmatched Drive image CITD/lathe2; retained because existing records reference this facility.'
WHERE r.room_number = 'CITD-NA-LATHE-2'
    AND r.description LIKE 'Google Drive source: CITD/lathe2.%'
    AND (
        EXISTS (SELECT 1 FROM equipment e WHERE e.room_id = r.id)
        OR EXISTS (SELECT 1 FROM issue_reports i WHERE i.room_id = r.id)
        OR EXISTS (SELECT 1 FROM maintenance m WHERE m.room_id = r.id)
        OR EXISTS (SELECT 1 FROM reservations res WHERE res.room_id = r.id)
    );

DELETE FROM rooms
WHERE room_number = 'CITD-NA-LATHE-2'
    AND description LIKE 'Google Drive source: CITD/lathe2.%'
    AND NOT EXISTS (SELECT 1 FROM equipment e WHERE e.room_id = rooms.id)
    AND NOT EXISTS (SELECT 1 FROM issue_reports i WHERE i.room_id = rooms.id)
    AND NOT EXISTS (SELECT 1 FROM maintenance m WHERE m.room_id = rooms.id)
    AND NOT EXISTS (SELECT 1 FROM reservations res WHERE res.room_id = rooms.id);

COMMIT;
