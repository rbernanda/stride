export class UnauthorizedError extends Error {
  constructor(message = 'Reconnect to load runs.') {
    super(message)
    this.name = 'UnauthorizedError'
  }
}
