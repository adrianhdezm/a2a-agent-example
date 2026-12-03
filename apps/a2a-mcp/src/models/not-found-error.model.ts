/** Thrown by the data layer when no record has the id asked for; the HTTP layer answers it with a 404. */
export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}
