// Throw from any handler; errorHandler turns it into a JSON response.
// `extra`: more fields for the JSON body (e.g. { retryAfter }); `headers`: response headers.
interface HttpErrorOptions {
  extra?: Record<string, unknown>;
  headers?: Record<string, string>;
}

class HttpError extends Error {
  status: number;
  extra?: Record<string, unknown>;
  headers?: Record<string, string>;

  constructor(status: number, message: string, { extra, headers }: HttpErrorOptions = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
    this.headers = headers;
  }
}

export = HttpError;
