START TRANSACTION;

UPDATE rooms legacy
JOIN buildings legacy_building
    ON legacy_building.id = legacy.building_id
    AND legacy_building.code = 'CAS-A3'
JOIN buildings cas
    ON cas.id = (
        SELECT id
        FROM buildings
        WHERE code = 'CAS'
            OR LOWER(name) LIKE '%college of arts%science%'
        ORDER BY (code = 'CAS') DESC, id
        LIMIT 1
    )
LEFT JOIN rooms existing
    ON existing.building_id = cas.id
    AND existing.room_number = legacy.room_number
SET legacy.room_number = CONCAT('CAS-A3-', legacy.room_number)
WHERE existing.id IS NOT NULL;

UPDATE rooms legacy
JOIN buildings legacy_building
    ON legacy_building.id = legacy.building_id
    AND legacy_building.code = 'CAS-A3'
JOIN buildings cas
    ON cas.id = (
        SELECT id
        FROM buildings
        WHERE code = 'CAS'
            OR LOWER(name) LIKE '%college of arts%science%'
        ORDER BY (code = 'CAS') DESC, id
        LIMIT 1
    )
SET legacy.building_id = cas.id;

DELETE FROM buildings
WHERE code = 'CAS-A3'
    AND NOT EXISTS (
        SELECT 1
        FROM rooms
        WHERE rooms.building_id = buildings.id
    );

UPDATE rooms r
JOIN buildings b
    ON b.id = r.building_id
JOIN (
    SELECT
        'Food Laboratory' AS name,
        'CAS-A3-2F-FOOD' AS room_number,
        '2nd Floor' AS floor,
        '/assets/uploads/CAS-A3-2nd-food.jpg' AS image
    UNION ALL SELECT
        'BTVTED Laboratory',
        'AB3-L003',
        '2nd Floor',
        '/assets/uploads/CAS-A3-2nd-btvted.jpg'
    UNION ALL SELECT
        'CTDE Computer Laboratory',
        'AB3-L004',
        '2nd Floor',
        '/assets/uploads/CAS-A3-2nd-ctde-computer.jpg'
    UNION ALL SELECT
        'Development Communication Laboratory',
        '303',
        '3rd Floor',
        '/assets/uploads/CAS-A3-3rd-development-communication.jpg'
    UNION ALL SELECT
        'Speech and Language Laboratory',
        '306',
        '3rd Floor',
        '/assets/uploads/CAS-A3-3rd-speech-language.jpg'
    UNION ALL SELECT
        'Computer Laboratory',
        '307',
        '3rd Floor',
        '/assets/uploads/CAS-A3-3rd-computer-307.jpg'
) f
    ON r.room_number = f.room_number
    OR r.image = f.image
SET r.name = f.name,
    r.floor = f.floor,
    r.room_type = 'Laboratory',
    r.image = f.image
WHERE b.id = (
    SELECT id
    FROM buildings
    WHERE code = 'CAS'
        OR LOWER(name) LIKE '%college of arts%science%'
    ORDER BY (code = 'CAS') DESC, id
    LIMIT 1
);

INSERT INTO rooms (
    building_id,
    name,
    room_number,
    floor,
    room_type,
    capacity,
    description,
    status,
    operating_start,
    operating_end,
    image
)
SELECT
    b.id,
    f.name,
    f.room_number,
    f.floor,
    'Laboratory',
    30,
    f.description,
    'available',
    '07:00:00',
    '21:00:00',
    f.image
FROM buildings b
CROSS JOIN (
    SELECT
        'Food Laboratory' AS name,
        'CAS-A3-2F-FOOD' AS room_number,
        '2nd Floor' AS floor,
        'Google Drive source: CAS acad 3/2nd/btvded-fsm foodlab. Plaque: Food Laboratory.' AS description,
        '/assets/uploads/CAS-A3-2nd-food.jpg' AS image
    UNION ALL SELECT
        'BTVTED Laboratory',
        'AB3-L003',
        '2nd Floor',
        'Google Drive source: CAS acad 3/2nd/btvtedlab. The image shows the AB3-L003 door label.',
        '/assets/uploads/CAS-A3-2nd-btvted.jpg'
    UNION ALL SELECT
        'CTDE Computer Laboratory',
        'AB3-L004',
        '2nd Floor',
        'Google Drive source: CAS acad 3/2nd/ctde-comlab. Plaque: CTDE Computer Laboratory; door label: AB3-L004.',
        '/assets/uploads/CAS-A3-2nd-ctde-computer.jpg'
    UNION ALL SELECT
        'Development Communication Laboratory',
        '303',
        '3rd Floor',
        'Google Drive source: CAS acad 3/3rd/developmentlab. Plaque: Development Communication Laboratory, Room 303.',
        '/assets/uploads/CAS-A3-3rd-development-communication.jpg'
    UNION ALL SELECT
        'Speech and Language Laboratory',
        '306',
        '3rd Floor',
        'Google Drive source: CAS acad 3/3rd/speech&language. Plaque: Speech and Language Laboratory, Room 306.',
        '/assets/uploads/CAS-A3-3rd-speech-language.jpg'
    UNION ALL SELECT
        'Computer Laboratory',
        '307',
        '3rd Floor',
        'Google Drive source: CAS acad 3/3rd/comlab307. Door label: Room 307; sign: Computer Laboratory.',
        '/assets/uploads/CAS-A3-3rd-computer-307.jpg'
) f
LEFT JOIN rooms existing
    ON existing.building_id = b.id
    AND (
        existing.room_number = f.room_number
        OR existing.image = f.image
    )
WHERE b.id = (
        SELECT id
        FROM buildings
        WHERE code = 'CAS'
            OR LOWER(name) LIKE '%college of arts%science%'
        ORDER BY (code = 'CAS') DESC, id
        LIMIT 1
    )
    AND existing.id IS NULL;

DELETE r
FROM rooms r
JOIN buildings b ON b.id = r.building_id
WHERE b.id = (
        SELECT id
        FROM buildings
        WHERE code = 'CAS'
            OR LOWER(name) LIKE '%college of arts%science%'
        ORDER BY (code = 'CAS') DESC, id
        LIMIT 1
    )
    AND LOWER(TRIM(r.floor)) IN ('2nd floor', '3rd floor')
    AND LOWER(COALESCE(r.room_type, '')) LIKE '%laboratory%'
    AND (r.image IS NULL OR TRIM(r.image) = '');

INSERT INTO rooms (
    building_id,
    name,
    room_number,
    floor,
    room_type,
    capacity,
    description,
    status,
    operating_start,
    operating_end,
    image
)
SELECT
    b.id,
    f.name,
    f.room_number,
    f.floor,
    'Laboratory',
    30,
    f.description,
    'available',
    '07:00:00',
    '21:00:00',
    f.image
FROM buildings b
CROSS JOIN (
    SELECT
        'Cookery Laboratory' AS name,
        'CITD-NA-COOK' AS room_number,
        '1st Floor' AS floor,
        'Google Drive source: CITD/cookerylab. User confirmed CITD is part of CEA-II on the 1st Floor; the Drive has no floor subfolder.' AS description,
        '/assets/uploads/CITD-cookery.jpg' AS image
    UNION ALL SELECT
        'Fabrication Laboratory',
        'CITD-NA-FAB',
        '1st Floor',
        'Google Drive source: CITD/fabricationlab. Plaque: Fabrication Laboratory. User confirmed CITD is part of CEA-II on the 1st Floor.',
        '/assets/uploads/CITD-fabrication.jpg'
    UNION ALL SELECT
        'Lathe Laboratory',
        'CITD-NA-LATHE',
        '1st Floor',
        'Google Drive source: CITD/lathe. User confirmed CITD is part of CEA-II on the 1st Floor.',
        '/assets/uploads/CITD-lathe.jpg'
) f
LEFT JOIN rooms existing
    ON existing.building_id = b.id
    AND existing.room_number = f.room_number
WHERE b.code = 'CEA-II'
    AND existing.id IS NULL;

UPDATE rooms r
SET r.description = NULL
WHERE r.description LIKE 'Google Drive source:%';

COMMIT;
