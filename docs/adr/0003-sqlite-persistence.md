# SQLite Persistence via Node Built-In `node:sqlite`

We migrated persistence from a flat JSON file (`data/store.json`) to a relational SQLite database (`data/medpulse.db`) using Node 24's built-in `node:sqlite` (`DatabaseSync`) with WAL mode, `_migrations` schema versioning, `app_state`, `users`, and `audit_log` tables.

## Considered Options
- **Flat JSON file**: Zero dependencies, but lacks relational tables, indexed user/audit queries, and transactional SQL migrations.
- **`better-sqlite3` / Postgres**: Requires native C++ build tools on Windows or an external Postgres server; `node:sqlite` provides real SQLite transactions and DDL migrations with zero native compilation.
