// setTimeout stores its delay as a signed 32-bit integer; anything longer
// overflows and fires at once
const MAX_DELAY_MILLIS = 2 ** 31 - 1;

/**
 * Like `setTimeout`, but supports delays longer than about 24.8 days.
 * `Infinity` never fires.
 * @returns A function that stops the timer.
 */
export function startTimer(callback: () => void, millis: number): () => void {
  if (millis === Infinity) {
    return () => {};
  }

  let id: ReturnType<typeof setTimeout>;
  const arm = (remaining: number) => {
    id = remaining > MAX_DELAY_MILLIS
      ? setTimeout(() => arm(remaining - MAX_DELAY_MILLIS), MAX_DELAY_MILLIS)
      : setTimeout(callback, Math.max(0, remaining));
  };
  arm(millis);

  return () => clearTimeout(id);
}
