export class CommunicationRepositoryError extends Error {
  constructor(
    readonly code: string,
    readonly status: 400 | 404 | 409 | 500 | 503,
    options?: ErrorOptions,
  ) {
    super(code, options);
    this.name = "CommunicationRepositoryError";
  }
}
