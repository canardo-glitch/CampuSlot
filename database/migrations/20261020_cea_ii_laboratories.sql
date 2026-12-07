START TRANSACTION;

INSERT INTO buildings (name, code, description, location, status)
SELECT
    'College of Engineering & Architecture - II',
    'CEA-II',
    'Separate CEA laboratory building represented by the LSB folder in the supplied Drive.',
    'LSB',
    'active'
WHERE NOT EXISTS (
    SELECT 1 FROM buildings WHERE code = 'CEA-II'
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
        'Chemistry Laboratory' AS name,
        'CEA-II-1F-CHEM' AS room_number,
        '1st Floor' AS floor,
        'Google Drive source: LSB/1st/chemistrylab. Plaque: Chemistry Laboratory.' AS description,
        '/assets/uploads/CEA-II-1st-chemistry.jpg' AS image
    UNION ALL SELECT
        'Hydraulic Laboratory Room',
        'CEA-II-1F-HYD',
        '1st Floor',
        'Google Drive source: LSB/1st/hydrauliclab. Plaque: Hydraulic Laboratory Room.',
        '/assets/uploads/CEA-II-1st-hydraulic.jpg'
    UNION ALL SELECT
        'Physics Laboratory',
        'CEA-II-1F-PHY',
        '1st Floor',
        'Google Drive source: LSB/1st/physicslab. Plaque: Physics Laboratory.',
        '/assets/uploads/CEA-II-1st-physics.jpg'
    UNION ALL SELECT
        'EE Laboratory Room',
        'CEA-II-2F-EE',
        '2nd Floor',
        'Google Drive source: LSB/2nd/IMG_5318.HEIC. Plaque: EE Laboratory Room.',
        '/assets/uploads/CEA-II-2nd-ee.jpg'
    UNION ALL SELECT
        'Mechatronics Laboratory Room',
        'CEA-II-2F-MECH',
        '2nd Floor',
        'Google Drive source: LSB/2nd/IMG_5319.HEIC. Plaque: Mechatronics Laboratory Room.',
        '/assets/uploads/CEA-II-2nd-mechatronics.jpg'
    UNION ALL SELECT
        'ME Laboratory Room',
        'CEA-II-2F-ME',
        '2nd Floor',
        'Google Drive source: LSB/2nd/IMG_5320.HEIC. Plaque: ME Laboratory Room.',
        '/assets/uploads/CEA-II-2nd-me.jpg'
    UNION ALL SELECT
        'ECIW Laboratory Room',
        'CEA-II-2F-ECIW',
        '2nd Floor',
        'Google Drive source: LSB/2nd/IMG_5321.HEIC. Plaque: ECIW Laboratory Room.',
        '/assets/uploads/CEA-II-2nd-eciw.jpg'
) f
LEFT JOIN rooms existing
    ON existing.building_id = b.id
    AND existing.room_number = f.room_number
WHERE b.code = 'CEA-II'
    AND existing.id IS NULL;

COMMIT;
