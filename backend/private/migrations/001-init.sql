-- ACC Treasure Hunt Platform — Initial Schema (Multi-Event, Dynamic Missions, Offline Sync)

CREATE TABLE IF NOT EXISTS admins (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(64) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('super', 'operator') NOT NULL DEFAULT 'operator',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS events (
  id VARCHAR(64) PRIMARY KEY,
  title VARCHAR(128) NOT NULL,
  subtitle VARCHAR(128) NOT NULL DEFAULT 'AIUB COMPUTER CLUB',
  logo_data_url MEDIUMTEXT NULL,
  status ENUM('draft', 'active', 'archived') NOT NULL DEFAULT 'draft',
  clock_status ENUM('idle', 'running', 'paused', 'finished') NOT NULL DEFAULT 'idle',
  clock_started_at BIGINT NULL,
  duration_minutes INT NOT NULL DEFAULT 60,
  clock_paused_at BIGINT NULL,
  pause_elapsed_seconds INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS missions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  event_id VARCHAR(64) NOT NULL,
  name VARCHAR(128) NOT NULL,
  sort_order INT NOT NULL DEFAULT 1,
  UNIQUE KEY uq_event_mission_name (event_id, name),
  CONSTRAINT fk_missions_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS riddles (
  id VARCHAR(64) PRIMARY KEY,
  event_id VARCHAR(64) NOT NULL,
  mission_id INT NOT NULL,
  title VARCHAR(128) NOT NULL,
  location VARCHAR(128) NOT NULL,
  content TEXT NOT NULL,
  answer VARCHAR(255) NOT NULL DEFAULT '',
  CONSTRAINT fk_riddles_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
  CONSTRAINT fk_riddles_mission FOREIGN KEY (mission_id) REFERENCES missions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS teams (
  id VARCHAR(32) NOT NULL,
  event_id VARCHAR(64) NOT NULL,
  name VARCHAR(128) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  secret VARCHAR(64) NOT NULL,
  device_id VARCHAR(128) NULL,
  device_model VARCHAR(128) NULL,
  bound_at BIGINT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (event_id, id),
  CONSTRAINT fk_teams_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS participants (
  id VARCHAR(64) NOT NULL,
  event_id VARCHAR(64) NOT NULL,
  name VARCHAR(128) NOT NULL,
  email VARCHAR(128) NOT NULL DEFAULT '',
  phone VARCHAR(64) NOT NULL DEFAULT '',
  status ENUM('active', 'removed') NOT NULL DEFAULT 'active',
  is_new TINYINT(1) NOT NULL DEFAULT 0,
  team_id VARCHAR(32) NULL,
  PRIMARY KEY (event_id, id),
  CONSTRAINT fk_participants_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS team_allocations (
  event_id VARCHAR(64) NOT NULL,
  team_id VARCHAR(32) NOT NULL,
  mission_id INT NOT NULL,
  riddle_id VARCHAR(64) NOT NULL,
  PRIMARY KEY (event_id, team_id, mission_id),
  CONSTRAINT fk_alloc_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS team_completions (
  id VARCHAR(64) PRIMARY KEY,
  event_id VARCHAR(64) NOT NULL,
  team_id VARCHAR(32) NOT NULL,
  mission_id INT NOT NULL,
  token VARCHAR(64) NOT NULL,
  scanned_at BIGINT NOT NULL,
  received_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_event_team_mission (event_id, team_id, mission_id),
  CONSTRAINT fk_completions_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS verified_finishes (
  event_id VARCHAR(64) NOT NULL,
  team_id VARCHAR(32) NOT NULL,
  secret_word VARCHAR(128) NOT NULL,
  is_correct TINYINT(1) NOT NULL DEFAULT 1,
  verified_at BIGINT NOT NULL,
  PRIMARY KEY (event_id, team_id),
  CONSTRAINT fk_finish_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS penalties (
  event_id VARCHAR(64) NOT NULL,
  team_id VARCHAR(32) NOT NULL,
  points INT NOT NULL DEFAULT 0,
  PRIMARY KEY (event_id, team_id),
  CONSTRAINT fk_penalties_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
