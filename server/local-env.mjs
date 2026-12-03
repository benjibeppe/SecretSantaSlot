import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export function localEnvironment(directory) {
  if (directory) mkdirSync(directory, { recursive: true });
  const database = new DatabaseSync(directory ? join(directory, 'data.sqlite') : ':memory:');
  database.exec('PRAGMA foreign_keys = ON');
  const existing = database.prepare("SELECT name FROM sqlite_master WHERE name='event'").get();
  if (!existing) database.exec(readFileSync(new URL('../drizzle/0000_secret_santa.sql', import.meta.url), 'utf8'));
  const groups = database.prepare("SELECT name FROM sqlite_master WHERE name='secret_santa_groups'").get();
  if (!groups) {
    database.exec('BEGIN IMMEDIATE');
    try {
      database.exec(readFileSync(new URL('../drizzle/0001_group_codes.sql', import.meta.url), 'utf8'));
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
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
      database.exec('BEGIN IMMEDIATE');
      try {
        const results = statements.map(statement => statement.run());
        database.exec('COMMIT');
        return results;
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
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
