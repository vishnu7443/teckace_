import { useSyncExternalStore } from 'react';

interface StoreState {
  userId?: string;
  eventId?: string;
}

let currentState: StoreState = {};
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function getSelectedStudentEventId(userId?: string): string | undefined {
  if (!currentState.eventId) {
    return undefined;
  }
  if (userId && currentState.userId && currentState.userId !== userId) {
    return undefined;
  }
  return currentState.eventId;
}

export function setSelectedStudentEventId(eventId: string | undefined, userId?: string): void {
  if (currentState.eventId === eventId && currentState.userId === userId) {
    return;
  }
  currentState = eventId ? { userId, eventId } : {};
  notify();
}

export function clearSelectedStudentEventId(): void {
  if (!currentState.eventId && !currentState.userId) {
    return;
  }
  currentState = {};
  notify();
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

export function useSelectedStudentEventId(userId?: string): string | undefined {
  const snapshot = useSyncExternalStore(
    subscribe,
    () => currentState,
    () => currentState,
  );
  if (!snapshot.eventId) {
    return undefined;
  }
  if (userId && snapshot.userId && snapshot.userId !== userId) {
    return undefined;
  }
  return snapshot.eventId;
}
