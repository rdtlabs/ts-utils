/**
 * Closes an iterator that is no longer needed. The returned promise may be
 * ignored: its rejection is already marked as handled.
 */
export function closeIterator(it: AsyncIterator<unknown>): Promise<void> {
  const closed = (async () => {
    await it.return?.();
  })();
  closed.catch(() => {});
  return closed;
}
