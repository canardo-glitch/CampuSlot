CREATE DATABASE IF NOT EXISTS room_lab_reservation CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE room_lab_reservation;

CREATE TABLE IF NOT EXISTS buildings (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    code VARCHAR(30) NOT NULL UNIQUE,
    description TEXT,
    location VARCHAR(255),
    status ENUM('active','inactive') NOT NULL DEFAULT 'active',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS rooms (
    id INT AUTO_INCREMENT PRIMARY KEY,
    building_id INT NOT NULL,
    name VARCHAR(150) NOT NULL,
    room_number VARCHAR(50) NOT NULL,
    floor VARCHAR(50),
    room_type VARCHAR(100) DEFAULT 'Laboratory',
    capacity INT NOT NULL DEFAULT 1,
    description TEXT,
    image VARCHAR(255),
    status ENUM('available','maintenance','unavailable') NOT NULL DEFAULT 'available',
    operating_start TIME NOT NULL DEFAULT '07:00:00',
    operating_end TIME NOT NULL DEFAULT '21:00:00',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_rooms_building FOREIGN KEY (building_id) REFERENCES buildings(id) ON DELETE RESTRICT,
    UNIQUE KEY uq_room_building_number (building_id, room_number)
);

CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    user_code VARCHAR(80),
    email VARCHAR(150) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('student','faculty','staff','admin') NOT NULL DEFAULT 'student',
    department VARCHAR(150),
    year_section VARCHAR(100),
    contact_number VARCHAR(50),
    status ENUM('active','inactive') NOT NULL DEFAULT 'active',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS system_settings (
    setting_key VARCHAR(64) NOT NULL PRIMARY KEY,
    setting_value VARCHAR(255) NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS maintenance (
    id INT AUTO_INCREMENT PRIMARY KEY,
    room_id INT NOT NULL,
    assigned_to VARCHAR(100) NULL,
    priority ENUM('low','normal','high','urgent') NOT NULL DEFAULT 'normal',
    reason VARCHAR(255) NOT NULL,
    description TEXT,
    start_datetime DATETIME NOT NULL,
    end_datetime DATETIME NOT NULL,
    status ENUM('scheduled','ongoing','completed','cancelled') NOT NULL DEFAULT 'scheduled',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_maintenance_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS reservations (
    id INT AUTO_INCREMENT PRIMARY KEY,
    reservation_no VARCHAR(40) NOT NULL UNIQUE,
    user_id INT NOT NULL,
    room_id INT NOT NULL,
    reservation_date DATE NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    purpose VARCHAR(255) NOT NULL,
    activity TEXT,
    people_count INT NULL DEFAULT NULL,
    subject_course VARCHAR(150),
    instructor VARCHAR(150),
    department VARCHAR(150),
    special_requirements TEXT,
    status ENUM('pending','approved','rejected','cancelled','completed') NOT NULL DEFAULT 'pending',
    rejection_reason TEXT,
    check_in_at DATETIME NULL,
    check_out_at DATETIME NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_res_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
    CONSTRAINT fk_res_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS reservation_waitlist (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    room_id INT NOT NULL,
    reservation_date DATE NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    status ENUM('waiting','notified','fulfilled','cancelled') NOT NULL DEFAULT 'waiting',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    notified_at TIMESTAMP NULL,
    UNIQUE KEY uq_waitlist_user_slot (user_id, room_id, reservation_date, start_time, end_time),
    KEY idx_waitlist_slot_status (room_id, reservation_date, status),
    CONSTRAINT fk_waitlist_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_waitlist_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS notifications (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    title VARCHAR(200) NOT NULL,
    message TEXT NOT NULL,
    notification_type ENUM('Reservation','Maintenance','System','Reminder','Announcement') NOT NULL DEFAULT 'System',
    priority ENUM('low','normal','high') NOT NULL DEFAULT 'normal',
    is_read TINYINT(1) NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_notif_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS announcements (
    id INT AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(200) NOT NULL,
    content TEXT NOT NULL,
    audience VARCHAR(50) NOT NULL DEFAULT 'all_users',
    priority ENUM('low','normal','high') NOT NULL DEFAULT 'normal',
    publish_date DATE NULL,
    expiration_date DATE NULL,
    status ENUM('published','draft') NOT NULL DEFAULT 'published',
    created_by INT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_announcement_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS feedback (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    reservation_id INT NULL,
    rating INT NOT NULL,
    cleanliness_rating INT NULL,
    comfort_environment_rating INT NULL,
    reservation_process_rating INT NULL,
    comment TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_feedback_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_feedback_res FOREIGN KEY (reservation_id) REFERENCES reservations(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS issue_reports (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    reservation_id INT NULL,
    room_id INT NULL,
    title VARCHAR(200) NOT NULL,
    description TEXT NOT NULL,
    priority ENUM('low','normal','high','urgent') NOT NULL DEFAULT 'normal',
    status ENUM('open','in_progress','resolved','closed') NOT NULL DEFAULT 'open',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_issue_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_issue_reservation FOREIGN KEY (reservation_id) REFERENCES reservations(id) ON DELETE SET NULL,
    CONSTRAINT fk_issue_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS activity_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NULL,
    action VARCHAR(100) NOT NULL,
    details TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_log_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

INSERT IGNORE INTO buildings (name, code, description, location) VALUES
('Main Academic Building','MAB','Main academic rooms and classrooms','Campus'),
('Information Technology Building','ITB','Information technology laboratories','Campus'),
('Engineering Building','ENG','Engineering laboratories and rooms','Campus'),
('Science Building','SCI','Science laboratories and rooms','Campus'),
('Business & Administration Building','BAB','Business and administration rooms','Campus'),
('Innovation & Research Building','IRB','Innovation, research and specialized laboratories','Campus');

INSERT IGNORE INTO rooms (building_id,name,room_number,floor,room_type,capacity,description)
SELECT id,'General Room 101','101','1st Floor','Classroom',40,'General-purpose academic room' FROM buildings WHERE code='MAB';
INSERT IGNORE INTO rooms (building_id,name,room_number,floor,room_type,capacity,description)
SELECT id,'General Room 102','102','1st Floor','Classroom',40,'General-purpose academic room' FROM buildings WHERE code='MAB';
INSERT IGNORE INTO rooms (building_id,name,room_number,floor,room_type,capacity,description)
SELECT id,'General Room 103','103','1st Floor','Classroom',40,'General-purpose academic room' FROM buildings WHERE code='MAB';
INSERT IGNORE INTO rooms (building_id,name,room_number,floor,room_type,capacity,description)
SELECT id,'General Room 104','104','1st Floor','Classroom',40,'General-purpose academic room' FROM buildings WHERE code='MAB';

INSERT IGNORE INTO rooms (building_id,name,room_number,floor,room_type,capacity,description)
SELECT id,'Computer Laboratory 201','201','2nd Floor','Computer Laboratory',40,'Computer laboratory with internet' FROM buildings WHERE code='ITB';
INSERT IGNORE INTO rooms (building_id,name,room_number,floor,room_type,capacity,description)
SELECT id,'Computer Laboratory 202','202','2nd Floor','Computer Laboratory',40,'Computer laboratory' FROM buildings WHERE code='ITB';
INSERT IGNORE INTO rooms (building_id,name,room_number,floor,room_type,capacity,description)
SELECT id,'Networking Laboratory 203','203','2nd Floor','Networking Laboratory',35,'Networking laboratory' FROM buildings WHERE code='ITB';
INSERT IGNORE INTO rooms (building_id,name,room_number,floor,room_type,capacity,description)
SELECT id,'Software Laboratory 204','204','2nd Floor','Computer Laboratory',35,'Software development laboratory' FROM buildings WHERE code='ITB';

INSERT IGNORE INTO rooms (building_id,name,room_number,floor,room_type,capacity,description)
SELECT id,'Engineering Lab 301','301','3rd Floor','Engineering Laboratory',35,'Engineering laboratory' FROM buildings WHERE code='ENG';
INSERT IGNORE INTO rooms (building_id,name,room_number,floor,room_type,capacity,description)
SELECT id,'Engineering Room 302','302','3rd Floor','Laboratory',40,'Engineering activity room' FROM buildings WHERE code='ENG';
INSERT IGNORE INTO rooms (building_id,name,room_number,floor,room_type,capacity,description)
SELECT id,'Engineering Lab 303','303','3rd Floor','Engineering Laboratory',35,'Specialized laboratory' FROM buildings WHERE code='ENG';
INSERT IGNORE INTO rooms (building_id,name,room_number,floor,room_type,capacity,description)
SELECT id,'Engineering Room 304','304','3rd Floor','Classroom',40,'Engineering classroom' FROM buildings WHERE code='ENG';

INSERT IGNORE INTO rooms (building_id,name,room_number,floor,room_type,capacity,description)
SELECT id,'Science Laboratory 401','401','4th Floor','Science Laboratory',30,'Science laboratory' FROM buildings WHERE code='SCI';
INSERT IGNORE INTO rooms (building_id,name,room_number,floor,room_type,capacity,description)
SELECT id,'Science Laboratory 402','402','4th Floor','Science Laboratory',30,'Science laboratory' FROM buildings WHERE code='SCI';
INSERT IGNORE INTO rooms (building_id,name,room_number,floor,room_type,capacity,description)
SELECT id,'Science Room 403','403','4th Floor','Classroom',40,'Science classroom' FROM buildings WHERE code='SCI';
INSERT IGNORE INTO rooms (building_id,name,room_number,floor,room_type,capacity,description)
SELECT id,'Science Laboratory 404','404','4th Floor','Science Laboratory',30,'Specialized science laboratory' FROM buildings WHERE code='SCI';

INSERT IGNORE INTO rooms (building_id,name,room_number,floor,room_type,capacity,description)
SELECT id,'Business Room 501','501','5th Floor','Classroom',40,'Business classroom' FROM buildings WHERE code='BAB';
INSERT IGNORE INTO rooms (building_id,name,room_number,floor,room_type,capacity,description)
SELECT id,'Business Room 502','502','5th Floor','Classroom',40,'Business classroom' FROM buildings WHERE code='BAB';
INSERT IGNORE INTO rooms (building_id,name,room_number,floor,room_type,capacity,description)
SELECT id,'Administration Room 503','503','5th Floor','Meeting Room',25,'Administration meeting room' FROM buildings WHERE code='BAB';
INSERT IGNORE INTO rooms (building_id,name,room_number,floor,room_type,capacity,description)
SELECT id,'Business Laboratory 504','504','5th Floor','Computer Laboratory',30,'Business computer laboratory' FROM buildings WHERE code='BAB';

INSERT IGNORE INTO rooms (building_id,name,room_number,floor,room_type,capacity,description)
SELECT id,'Innovation Lab 601','601','6th Floor','Innovation Laboratory',30,'Innovation and prototyping room' FROM buildings WHERE code='IRB';
INSERT IGNORE INTO rooms (building_id,name,room_number,floor,room_type,capacity,description)
SELECT id,'Research Lab 602','602','6th Floor','Research Laboratory',25,'Research laboratory' FROM buildings WHERE code='IRB';
INSERT IGNORE INTO rooms (building_id,name,room_number,floor,room_type,capacity,description)
SELECT id,'Innovation Room 603','603','6th Floor','Innovation Room',30,'Innovation activity room' FROM buildings WHERE code='IRB';
INSERT IGNORE INTO rooms (building_id,name,room_number,floor,room_type,capacity,description)
SELECT id,'Research Room 604','604','6th Floor','Research Room',25,'Research activity room' FROM buildings WHERE code='IRB';
