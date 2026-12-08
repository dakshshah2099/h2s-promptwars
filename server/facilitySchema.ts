export const FACILITY_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS facility_profile (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'CLINIC' CHECK (type IN ('CLINIC', 'HOSPITAL', 'DEPOT')),
  region TEXT NOT NULL DEFAULT 'Regional',
  max_storage_units INTEGER NOT NULL DEFAULT 500,
  cold_chain_enabled INTEGER NOT NULL DEFAULT 0
)`,
  `CREATE TABLE IF NOT EXISTS medicines (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General',
  unit TEXT NOT NULL DEFAULT 'vials',
  unit_cost REAL NOT NULL DEFAULT 10.0,
  criticality TEXT NOT NULL DEFAULT 'ESSENTIAL' CHECK (criticality IN ('LIFE_SAVING', 'ESSENTIAL', 'STANDARD')),
  requires_cold_chain INTEGER NOT NULL DEFAULT 0,
  supplier_lead_time_days INTEGER NOT NULL DEFAULT 7,
  min_order_qty INTEGER NOT NULL DEFAULT 20
)`,
  `CREATE TABLE IF NOT EXISTS batches (
  id TEXT PRIMARY KEY,
  medicine_id TEXT NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL CHECK (quantity >= 0),
  expiry_day INTEGER NOT NULL CHECK (expiry_day > 0),
  received_day INTEGER NOT NULL DEFAULT 0
)`,
  `CREATE INDEX IF NOT EXISTS idx_facility_batches_med ON batches(medicine_id)`,
  `CREATE TABLE IF NOT EXISTS consumption_history (
  medicine_id TEXT PRIMARY KEY REFERENCES medicines(id) ON DELETE CASCADE,
  daily_history_json TEXT NOT NULL,
  last_dispense_day INTEGER
)`,
] as const;

export const FACILITY_SCHEMA_DDL = `-- MedPulse AI — Individual Facility Relational Database Schema
-- Compatible with SQLite 3 and PostgreSQL (replace INTEGER booleans with BOOLEAN if desired)

${FACILITY_SCHEMA_STATEMENTS.map((s) => `${s};`).join('\n\n')}
`;
