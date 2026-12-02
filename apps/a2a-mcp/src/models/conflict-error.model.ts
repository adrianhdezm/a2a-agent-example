/** Thrown by the data layer when a write would break a unique value; the HTTP layer answers it with a 409. */
export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConflictError';
  }
}
