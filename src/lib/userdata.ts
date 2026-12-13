import { db } from '@/db/db';
import { nowIso, uid } from '@/lib/utils';
import type { Bookmark, Note, SubjectId } from '@/types';

export async function toggleBookmark(type: Bookmark['type'], refId: string): Promise<boolean> {
  const id = `${type}:${refId}`;
  const existing = await db.bookmarks.get(id);
  if (existing) {
    await db.bookmarks.delete(id);
    return false;
  }
  await db.bookmarks.put({ id, type, refId, createdAt: nowIso() });
  return true;
}

export async function saveNote(note: Partial<Note> & Pick<Note, 'title' | 'body'>): Promise<Note> {
  const now = nowIso();
  const full: Note = {
    id: note.id ?? uid('note'),
    title: note.title.trim() || 'Untitled note',
    body: note.body,
    tags: (note.tags ?? []).map((t) => t.trim()).filter(Boolean),
    linkedType: note.linkedType,
    linkedId: note.linkedId,
    createdAt: note.createdAt ?? now,
    updatedAt: now,
  };
  await db.notes.put(full);
  return full;
}

export async function setLessonComplete(lessonId: string, subject: SubjectId, complete: boolean) {
  const now = nowIso();
  const prev = await db.lessonProgress.get(lessonId);
  await db.lessonProgress.put({ lessonId, subject, lastOpenedAt: prev?.lastOpenedAt ?? now, completedAt: complete ? now : undefined });
}

export async function touchLesson(lessonId: string, subject: SubjectId) {
  const prev = await db.lessonProgress.get(lessonId);
  await db.lessonProgress.put({ lessonId, subject, completedAt: prev?.completedAt, lastOpenedAt: nowIso() });
}
