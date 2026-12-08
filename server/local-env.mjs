import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

function inTransaction(database, work) {
  database.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    database.exec('COMMIT');
    return result;
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

export function localEnvironment(directory) {
  if (directory) mkdirSync(directory, { recursive: true });
  const database = new DatabaseSync(directory ? join(directory, 'data.sqlite') : ':memory:');
  database.exec('PRAGMA foreign_keys = ON');
  const existing = database.prepare("SELECT name FROM sqlite_master WHERE name='event'").get();
  if (!existing) database.exec(readFileSync(new URL('../drizzle/0000_secret_santa.sql', import.meta.url), 'utf8'));
  const groups = database.prepare("SELECT name FROM sqlite_master WHERE name='secret_santa_groups'").get();
  if (!groups) {
    inTransaction(database, () => {
      database.exec(readFileSync(new URL('../drizzle/0001_group_codes.sql', import.meta.url), 'utf8'));
    });
  }

  const expiry = database.prepare("SELECT 1 FROM pragma_table_info('secret_santa_groups') WHERE name='expires_at'").get();
  if (!expiry) {
    inTransaction(database, () => {
      database.exec(readFileSync(new URL('../drizzle/0002_group_retention.sql', import.meta.url), 'utf8'));
    });
  }

  const budget = database.prepare("SELECT 1 FROM pragma_table_info('secret_santa_groups') WHERE name='budget'").get();
  if (!budget) {
    inTransaction(database, () => {
      database.exec(readFileSync(new URL('../drizzle/0003_group_details.sql', import.meta.url), 'utf8'));
    });
  }

  const symbols = database.prepare("SELECT 1 FROM pragma_table_info('secret_santa_groups') WHERE name='slot_symbols'").get();
  if (!symbols) {
    inTransaction(database, () => {
      database.exec(readFileSync(new URL('../drizzle/0004_slot_symbols.sql', import.meta.url), 'utf8'));
    });
  }

  if (!database.prepare("SELECT 1 FROM pragma_table_info('participants') WHERE name='personal_hash'").get()) {
    inTransaction(database, () => {
      database.exec(readFileSync(new URL('../drizzle/0005_group_access.sql', import.meta.url), 'utf8'));
    });
  }

  const memory = new Map();
  const DB = {
    prepare(query) {
      return {
        bind(...args) {
          const statement = database.prepare(query);
          return {
            first: async () => statement.get(...args) || null,
            all: async () => ({ results: statement.all(...args) }),
            run: () => ({ meta: statement.run(...args) }),
          };
        },
      };
    },
    async batch(statements) {
      return inTransaction(database, () => statements.map(statement => statement.run()));
    },
  };
  const path = key => join(directory, 'photos', key);
  const BUCKET = {
    async put(key, bytes, { httpMetadata }) {
      if (!directory) {
        memory.set(key, { body: bytes, httpMetadata });
        return;
      }
      const filename = path(key);
      await mkdir(dirname(filename), { recursive: true });
      await writeFile(filename, new Uint8Array(bytes));
      await writeFile(filename + '.json', JSON.stringify(httpMetadata));
    },
    async get(key) {
      if (!directory) return memory.get(key);
      try {
        const filename = path(key);
        return { body: await readFile(filename), httpMetadata: JSON.parse(await readFile(filename + '.json', 'utf8')) };
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
      }
    },
    async delete(key) {
      if (!directory) { memory.delete(key); return; }
      await Promise.all([rm(path(key), { force: true }), rm(path(key) + '.json', { force: true })]);
    },
  };
  return { database, env: { DB, BUCKET, ORGANIZER_EMAIL: 'organizzatore@local.test' } };
}
