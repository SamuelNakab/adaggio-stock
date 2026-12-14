export class HttpError extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.status = status;
    this.code = code;
  }
}

export const badRequest = (code, msg) => new HttpError(400, code, msg);
export const notFound = (code = 'NO_ENCONTRADO', msg) => new HttpError(404, code, msg);
export const conflict = (code, msg) => new HttpError(409, code, msg);
export const unauthorized = (code = 'NO_AUTORIZADO', msg) => new HttpError(401, code, msg);
