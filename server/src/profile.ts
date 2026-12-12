// Kullanıcı profili ("Hakkımda") ve Jarvis'in hafızası. İkisi de yalnızca bu bilgisayarda, server/data altında durur
// (git'e girmez) ve her istekte modelin talimatına eklenir.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './paths.js';
import { aktifKullanici, ayarKaydet, ayarYukle } from './kullanici.js';

const DATA = dataDir();
const PROFILE_FILE = path.join(DATA, 'profile.json');
const MEMORY_FILE = path.join(DATA, 'memory.json');

export interface Profile { text: string; updated_at: string | null }
export interface MemoryItem { id: string; text: string; at: string }

const MAX_PROFILE = 8000;
const MAX_NOTE = 300;
const MAX_NOTES = 200;

function readJson<T>(file: string, fallback: T): T {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJson(file: string, v: unknown) {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(v, null, 2));
}

export function getProfile(): Profile {
  const a = ayarYukle(aktifKullanici());
  const p = { text: a.profil || '', updated_at: null as string | null };
  // Profil boşsa .env'deki kısa tanım (eski davranış)
  if (!p.text.trim()) return { text: process.env.USER_ABOUT || "Türkiye'de yaşıyor, yazılımcı ve içerik üreticisi.", updated_at: null };
  return p;
}
export function saveProfile(text: string): Profile {
  const a = ayarYukle(aktifKullanici());
  a.profil = String(text).replace(/\r\n/g, '\n').trim().slice(0, MAX_PROFILE);
  ayarKaydet(aktifKullanici(), a);
  return { text: a.profil, updated_at: new Date().toISOString() };
}

export const getMemory = (): MemoryItem[] => readJson<MemoryItem[]>(MEMORY_FILE, []);

export function addMemory(text: string): MemoryItem | null {
  const t_ = String(text).replace(/\s+/g, ' ').trim().slice(0, MAX_NOTE);
  if (!t_) return null;
  const a = ayarYukle(aktifKullanici());
  const list = a.hafiza || [];
  if (list.some(m => m.text.toLocaleLowerCase('tr') === t_.toLocaleLowerCase('tr'))) return null;
  const item: MemoryItem = { id: randomUUID().slice(0, 8), text: t_, at: new Date().toISOString() };
  a.hafiza = [item, ...list].slice(0, MAX_NOTES);
  ayarKaydet(aktifKullanici(), a);
  return item;
}

export function removeMemory(id: string): MemoryItem | null {
  const a = ayarYukle(aktifKullanici());
  const list = a.hafiza || [];
  const hit = list.find(m => m.id === id);
  if (!hit) return null;
  a.hafiza = list.filter(m => m.id !== id);
  ayarKaydet(aktifKullanici(), a);
  return hit;
}

/** Talimata girecek hafıza bölümü: kimlik + tarih + not (model silerken kimliği kullanır) */
export function memoryForPrompt(): string {
  const list = getMemory();
  if (!list.length) return '(henüz not yok)';
  return list.map(m => `- [${m.id}] ${m.text} (${m.at.slice(0, 10)})`).join('\n');
}
