export type Task = () => Promise<void> | void;

type Entry = {
  task: Task;
  prev?: Entry | undefined;
  next?: Entry | undefined;
};

/** A first-in-first-out queue from which any task can be removed at once. */
export class TaskQueue {
  #first: Entry | undefined;
  #last: Entry | undefined;
  #size = 0;

  get size(): number {
    return this.#size;
  }

  get isEmpty(): boolean {
    return this.#size === 0;
  }

  /** Adds a task, and returns a function that removes it if it is still queued. */
  add(task: Task): () => void {
    const entry: Entry = { task, prev: this.#last };
    if (this.#last) {
      this.#last.next = entry;
    } else {
      this.#first = entry;
    }
    this.#last = entry;
    this.#size++;

    return () => this.#remove(entry);
  }

  shift(): Task | undefined {
    const entry = this.#first;
    if (entry) {
      this.#remove(entry);
    }
    return entry?.task;
  }

  takeAll(): Task[] {
    const tasks: Task[] = [];
    while (this.#first) {
      tasks.push(this.shift()!);
    }
    return tasks;
  }

  #remove(entry: Entry): void {
    if (entry !== this.#first && !entry.prev) {
      return; // already removed
    }

    if (entry.prev) {
      entry.prev.next = entry.next;
    } else {
      this.#first = entry.next;
    }
    if (entry.next) {
      entry.next.prev = entry.prev;
    } else {
      this.#last = entry.prev;
    }
    entry.prev = entry.next = undefined;
    this.#size--;
  }
}

export function fromOptions(options?: {
  maxConcurrency?: number;
  maxQueueLength?: number;
}): {
  maxConcurrency: number;
  maxQueueLength: number;
} {
  const maxQueueLength = options?.maxQueueLength ?? 1024;
  const maxConcurrency = options?.maxConcurrency ?? 4;

  if (!maxConcurrency || maxConcurrency < 1) {
    throw new Error(
      "Invalid maxConcurrency. Value must be > 0.",
    );
  }

  if (!maxQueueLength || maxQueueLength < 1) {
    throw new Error(
      "Invalid maxQueueLength. Value must be > 0.",
    );
  }

  if (maxQueueLength < maxConcurrency) {
    throw new Error(
      "Invalid maxQueueLength. maxQueueLength must be >= maxConcurrency.",
    );
  }

  if (Number.isNaN(maxConcurrency)) {
    throw new TypeError("maxConcurrency must be a valid number");
  }

  if (!Number.isInteger(maxConcurrency)) {
    throw new TypeError("maxConcurrency must be an integer");
  }

  if (Number.isNaN(maxQueueLength)) {
    throw new TypeError("maxQueueLength must be a valid number");
  }

  if (!Number.isInteger(maxQueueLength)) {
    throw new TypeError("maxQueueLength must be an integer");
  }

  return {
    maxConcurrency,
    maxQueueLength,
  };
}
