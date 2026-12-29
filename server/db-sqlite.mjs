import {
  getCatalogFromDb,
  getUserState,
  openDatabase,
  resetUserState,
  saveUserState,
  syncCatalogFromFile,
} from './db.mjs';

export function createSqliteStore({ dbPath, catalogPath } = {}) {
  const db = openDatabase(dbPath);
  let syncedCount = 0;

  return {
    driver: 'sqlite',
    rawDb: db,

    async ensureSchema() {
      // Schema is initialized synchronously in openDatabase
    },

    async close() {
      db.close();
    },

    async syncCatalogFromFile(filePath = catalogPath) {
      syncedCount = syncCatalogFromFile(db, filePath);
      return syncedCount;
    },

    async getCatalogCount() {
      const row = db.prepare('SELECT COUNT(*) AS count FROM catalog_items').get();
      return Number(row?.count ?? 0);
    },

    async getCatalog() {
      return getCatalogFromDb(db);
    },

    async findUserByEmail(email) {
      return (
        db
          .prepare('SELECT id, email, display_name, password_hash, created_at FROM users WHERE email = ?')
          .get(email) || null
      );
    },

    async createUser({ id, email, displayName, passwordHash, createdAt }) {
      db.prepare(
        `INSERT INTO users (id, email, display_name, password_hash, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(id, email, displayName, passwordHash, createdAt, createdAt);
    },

    async createSession({ tokenHash, userId, expiresAt, createdAt }) {
      db.prepare(
        `INSERT INTO sessions (token_hash, user_id, expires_at, created_at)
         VALUES (?, ?, ?, ?)`,
      ).run(tokenHash, userId, expiresAt, createdAt);
    },

    async getSessionUser(tokenHash) {
      return (
        db
          .prepare(
            `SELECT s.token_hash, s.expires_at, u.id, u.email, u.display_name, u.created_at
             FROM sessions s
             JOIN users u ON u.id = s.user_id
             WHERE s.token_hash = ?`,
          )
          .get(tokenHash) || null
      );
    },

    async deleteSession(tokenHash) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    },

    async getUserState(userId) {
      return getUserState(db, userId);
    },

    async saveUserState(userId, state) {
      return saveUserState(db, userId, state);
    },

    async resetUserState(userId) {
      return resetUserState(db, userId);
    },
  };
}
