export class AppError extends Error {
  constructor(message, code, details = {}) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(message, details) { super(message, "VALIDATION_ERROR", details); }
}
export class NotFoundError extends AppError {
  constructor(message, details) { super(message, "NOT_FOUND", details); }
}
export class InsufficientStockError extends AppError {
  constructor(message, details) { super(message, "INSUFFICIENT_STOCK", details); }
}
export class ConflictError extends AppError {
  constructor(message, details) { super(message, "CONFLICT", details); }
}