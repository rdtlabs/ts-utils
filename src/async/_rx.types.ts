export type Unsubscribe = () => void;

export interface Observable<T> {
  subscribe(subscriber: Subscriber<T>): Unsubscribe;
}

/** A subscription that is ended by calling a method, as in RxJS. */
export interface Unsubscribable {
  unsubscribe(): void;
}

/** A source to subscribe to, which may return either kind of subscription. */
export interface ObservableInput<T> {
  subscribe(subscriber: Subscriber<T>): Unsubscribe | Unsubscribable;
}

export type Subscriber<T> = {
  next: (value: T) => void;
  error?: (error: unknown) => void;
  complete?: () => void;
} | {
  next: (value: T) => void;
  error: (error: unknown) => void;
  complete?: () => void;
} | {
  next: (value: T) => void;
  error: (error: unknown) => void;
  complete: () => void;
} | {
  next?: (value: T) => void;
  error: (error: unknown) => void;
  complete?: () => void;
} | {
  next?: (value: T) => void;
  error: (error: unknown) => void;
  complete: () => void;
} | {
  next?: (value: T) => void;
  error?: (error: unknown) => void;
  complete: () => void;
};
