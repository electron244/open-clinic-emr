"""One error shape for the whole API: {"error": {"code", "message", "fields"}}."""
import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError, OperationalError
from starlette.exceptions import HTTPException as StarletteHTTPException

log = logging.getLogger("clinic")


class APIError(Exception):
    def __init__(self, status: int, code: str, message: str, details: dict | None = None):
        self.status, self.code, self.message, self.details = status, code, message, details


def not_found(what: str) -> APIError:
    return APIError(404, "not_found", f"{what} was not found.")


def conflict(message: str, code: str = "conflict", details: dict | None = None) -> APIError:
    return APIError(409, code, message, details)


def forbidden(message: str = "Your role does not allow this.") -> APIError:
    return APIError(403, "forbidden", message)


def invalid(message: str, code: str = "invalid") -> APIError:
    return APIError(422, code, message)


def _body(code, message, fields=None, details=None):
    err = {"code": code, "message": message}
    if fields:
        err["fields"] = fields
    if details:
        err["details"] = details
    return {"error": err}


def install(app: FastAPI) -> None:
    @app.exception_handler(APIError)
    async def _api(_: Request, exc: APIError):
        return JSONResponse(_body(exc.code, exc.message, details=exc.details), exc.status)

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, exc: StarletteHTTPException):
        return JSONResponse(_body("http_error", str(exc.detail)), exc.status_code)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError):
        # Submitted values are left out: they may be clinical data or passwords.
        fields = [
            {
                "field": ".".join(str(p) for p in e["loc"] if p not in ("body", "query", "path")),
                "message": e["msg"].removeprefix("Value error, "),
            }
            for e in exc.errors()
        ]
        first = fields[0] if fields else {"field": "", "message": "Invalid request."}
        label = first["field"].replace("_", " ")
        message = f"{label}: {first['message']}" if label else first["message"]
        return JSONResponse(_body("validation_error", message, fields), 422)

    @app.exception_handler(IntegrityError)
    async def _integrity(_: Request, exc: IntegrityError):
        log.warning("integrity error: %s", type(exc.orig).__name__)
        return JSONResponse(_body("conflict", "This conflicts with a record that already exists. Refresh and try again."), 409)

    @app.exception_handler(OperationalError)
    async def _operational(_: Request, exc: OperationalError):
        log.error("database unavailable: %s", exc.orig)
        return JSONResponse(_body("database_unavailable", "The database is busy or unavailable. Nothing was saved. Try again."), 503)

    @app.exception_handler(Exception)
    async def _unhandled(request: Request, exc: Exception):
        log.exception("unhandled error on %s %s", request.method, request.url.path)
        return JSONResponse(_body("server_error", "Something failed on the server. Nothing was saved."), 500)
