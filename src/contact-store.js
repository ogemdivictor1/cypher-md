'use strict';

const fs = require('node:fs');
const path = require('node:path');

let sqlite = null;
try {
  sqlite = require('node:sqlite');
} catch (_) {
  sqlite = null;
}

function digitsOf(value) {
  return String(value || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
}

function normalizeContact(jid) {
  const raw = String(jid || '').trim();
  if (!raw.endsWith('@s.whatsapp.net') && !raw.endsWith('@lid')) return null;
  const digits = digitsOf(raw);
  if (!digits) return null;
  return {
    jid: raw,
    kind: raw.endsWith('@lid') ? 'lid' : 'pn',
    digits
  };
}

function openContactStore(phoneNumber) {
  if (!sqlite?.DatabaseSync) return null;
  const baseDir = process.env.CYPHER_DATA_DIR || process.cwd();
  const digits = digitsOf(phoneNumber);
  if (!digits) return null;
  const file = path.join(baseDir, `contacts_${digits}.db`);
  try {
    fs.mkdirSync(baseDir, { recursive: true });
    const db = new sqlite.DatabaseSync(file);
    db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=NORMAL;
      CREATE TABLE IF NOT EXISTS contacts (
        jid TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        digits TEXT NOT NULL,
        added_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_contacts_kind ON contacts(kind);
      CREATE INDEX IF NOT EXISTS idx_contacts_digits ON contacts(digits);
      CREATE TABLE IF NOT EXISTS lid_map (
        lid TEXT PRIMARY KEY,
        pn TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_lid_map_pn ON lid_map(pn);
    `);
    const upsertContact = db.prepare(`
      INSERT INTO contacts (jid, kind, digits, added_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(jid) DO UPDATE SET kind=excluded.kind, digits=excluded.digits
    `);
    const upsertLid = db.prepare(`
      INSERT INTO lid_map (lid, pn, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(lid) DO UPDATE SET pn=excluded.pn, updated_at=excluded.updated_at
    `);
    const selectContacts = db.prepare('SELECT jid FROM contacts ORDER BY added_at ASC');
    const selectLids = db.prepare('SELECT lid, pn FROM lid_map');
    const selectCount = db.prepare('SELECT COUNT(*) AS n FROM contacts');

    function transaction(fn) {
      db.exec('BEGIN');
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (err) {
        try { db.exec('ROLLBACK'); } catch (_) {}
        throw err;
      }
    }

    return {
      file,
      kind: 'sqlite',
      upsertContacts(jids) {
        const list = [];
        const seen = new Set();
        for (const jid of jids || []) {
          const contact = normalizeContact(jid);
          if (!contact || seen.has(contact.jid)) continue;
          seen.add(contact.jid);
          list.push(contact);
        }
        if (!list.length) return 0;
        const now = Date.now();
        transaction(() => {
          for (const contact of list) {
            upsertContact.run(contact.jid, contact.kind, contact.digits, now);
          }
        });
        return list.length;
      },
      allContacts() {
        return selectContacts.all().map(row => row.jid);
      },
      count() {
        return Number(selectCount.get()?.n || 0);
      },
      upsertLidMappings(pairs) {
        const list = [];
        const seen = new Set();
        for (const pair of pairs || []) {
          const lid = digitsOf(pair?.lid);
          const pn = digitsOf(pair?.pn);
          if (!lid || !pn || lid === pn) continue;
          const key = `${lid}:${pn}`;
          if (seen.has(key)) continue;
          seen.add(key);
          list.push({ lid, pn });
        }
        if (!list.length) return 0;
        const now = Date.now();
        transaction(() => {
          for (const pair of list) upsertLid.run(pair.lid, pair.pn, now);
        });
        return list.length;
      },
      allLidMappings() {
        return selectLids.all();
      },
      close() {
        try { db.close(); } catch (_) {}
      }
    };
  } catch (err) {
    console.log(`[CONTACTS] sqlite.open.failed file=${file} error=${err?.message || String(err)}`);
    return null;
  }
}

module.exports = { openContactStore };
