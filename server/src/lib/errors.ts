import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { ZodError } from "zod";

export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function badRequest(code: string, message: string, details?: unknown): ApiError {
  return new ApiError(400, code, message, details);
}

export function unauthorized(code: string, message: string): ApiError {
  return new ApiError(401, code, message);
}

export function forbidden(code: string, message: string): ApiError {
  return new ApiError(403, code, message);
}

export function notFound(code: string, message: string): ApiError {
  return new ApiError(404, code, message);
}

export function conflict(code: string, message: string): ApiError {
  return new ApiError(409, code, message);
}

export interface ErrorEnvelope {
  ok: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId?: string;
  };
}

export function sendError(
  request: FastifyRequest,
  reply: FastifyReply,
  statusCode: number,
  code: string,
  message: string,
  details?: unknown
): FastifyReply {
  const body: ErrorEnvelope = {
    ok: false,
    error: {
      code,
      message,
      ...(details === undefined ? {} : { details }),
      requestId: request.id
    }
  };
  return reply.code(statusCode).send(body);
}

export function registerErrorHandling(app: FastifyInstance): void {
  app.setErrorHandler((error, request, reply) => {
    const fastifyError = error as Error & {
      code?: string;
      statusCode?: number;
    };

    if (error instanceof ApiError) {
      return sendError(
        request,
        reply,
        error.statusCode,
        error.code,
        error.message,
        error.details
      );
    }

    if (error instanceof ZodError) {
      return sendError(
        request,
        reply,
        400,
        "VALIDATION_ERROR",
        "请求参数不正确",
        error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message
        }))
      );
    }

    if (fastifyError.code === "FST_ERR_CTP_INVALID_MEDIA_TYPE") {
      return sendError(request, reply, 415, "UNSUPPORTED_MEDIA_TYPE", "请使用 application/json 请求体");
    }

    if (fastifyError.code === "FST_ERR_CTP_BODY_TOO_LARGE") {
      return sendError(request, reply, 413, "BODY_TOO_LARGE", "请求体过大");
    }

    if (
      typeof fastifyError.statusCode === "number" &&
      fastifyError.statusCode < 500
    ) {
      return sendError(
        request,
        reply,
        fastifyError.statusCode,
        "REQUEST_ERROR",
        fastifyError.message || "请求无法处理"
      );
    }

    request.log.error({ err: error }, "Unhandled request error");
    return sendError(request, reply, 500, "INTERNAL_ERROR", "服务器内部错误，请稍后重试");
  });

  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith("/api/")) {
      return sendError(request, reply, 404, "NOT_FOUND", "接口不存在");
    }
    return reply.code(404).type("text/plain; charset=utf-8").send("Not Found");
  });
}
