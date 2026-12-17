import { store } from './state.js';

/**
 * Snapshot-based Undo / Redo History Manager for 3D Director Studio.
 */
export class HistoryManager {
  constructor(engine, maxSteps = 60) {
    this.engine = engine;
    this.maxSteps = maxSteps;
    this.undoStack = [];
    this.redoStack = [];
    this._isRestoring = false;
    this._debounceTimer = null;
  }

  init() {
    this.undoStack = [this.engine.captureSnapshot()];
    this.redoStack = [];
    store.emit('history:changed', this.getStatus());
  }

  canUndo() {
    return this.undoStack.length > 1;
  }

  canRedo() {
    return this.redoStack.length > 0;
  }

  getStatus() {
    return {
      canUndo: this.canUndo(),
      canRedo: this.canRedo(),
      undoCount: Math.max(0, this.undoStack.length - 1),
      redoCount: this.redoStack.length,
    };
  }

  commit() {
    if (this._isRestoring) return;
    if (this._debounceTimer) {
      clearTimeout(this._debounceTimer);
      this._debounceTimer = null;
    }
    const snap = this.engine.captureSnapshot();
    const top = this.undoStack[this.undoStack.length - 1];
    if (snap === top) return;

    this.undoStack.push(snap);
    if (this.undoStack.length > this.maxSteps) {
      this.undoStack.shift();
    }
    this.redoStack = [];
    store.emit('history:changed', this.getStatus());
  }

  commitDebounced(delayMs = 260) {
    if (this._isRestoring) return;
    if (this._debounceTimer) clearTimeout(this._debounceTimer);
    this._debounceTimer = setTimeout(() => {
      this._debounceTimer = null;
      this.commit();
    }, delayMs);
  }

  undo() {
    if (this._debounceTimer) {
      clearTimeout(this._debounceTimer);
      this._debounceTimer = null;
      // Flush pending uncommitted edits before undoing
      this.commit();
    }
    if (!this.canUndo()) return false;

    const current = this.undoStack.pop();
    this.redoStack.push(current);
    const prev = this.undoStack[this.undoStack.length - 1];

    this._isRestoring = true;
    try {
      this.engine.restoreSnapshot(prev);
    } finally {
      this._isRestoring = false;
    }
    store.emit('history:changed', this.getStatus());
    return true;
  }

  redo() {
    if (!this.canRedo()) return false;
    if (this._debounceTimer) {
      clearTimeout(this._debounceTimer);
      this._debounceTimer = null;
    }

    const next = this.redoStack.pop();
    this.undoStack.push(next);

    this._isRestoring = true;
    try {
      this.engine.restoreSnapshot(next);
    } finally {
      this._isRestoring = false;
    }
    store.emit('history:changed', this.getStatus());
    return true;
  }
}
