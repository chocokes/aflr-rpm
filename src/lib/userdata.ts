import { db } from '@/db/db';
import { review, type Rating } from '@/lib/srs';
import { localDate, nowIso, uid } from '@/lib/utils';
import type { Bookmark, Flashcard, Note, SubjectId } from '@/types';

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

/** Saves a flashcard rating: the new schedule and an entry in the card's review history, together. */
export async function rateCard(card: Flashcard, rating: Rating, now = new Date()): Promise<Flashcard> {
  return db.transaction('rw', db.flashcards, db.flashcardReviews, async () => {
    // From the stored card, so a note written or a new mistake recorded meanwhile is not lost.
    const updated = review((await db.flashcards.get(card.id)) ?? card, rating, now);
    await db.flashcards.put(updated);
    await db.flashcardReviews.put({ id: uid('fr'), cardId: card.id, rating, at: now.toISOString(), date: localDate(now), interval: updated.interval });
    return updated;
  });
}

/** Deletes a card with its bookmark and review history. */
export async function deleteCard(id: string): Promise<void> {
  await db.transaction('rw', db.flashcards, db.flashcardReviews, db.bookmarks, async () => {
    await db.flashcards.delete(id);
    await db.bookmarks.delete(`flashcard:${id}`);
    await db.flashcardReviews.where('cardId').equals(id).delete();
  });
}
