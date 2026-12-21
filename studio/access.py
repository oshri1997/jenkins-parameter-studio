"""Protect access to saved Jenkins credentials in password and local modes."""

import os
import re
import secrets
from base64 import b64encode
from pathlib import Path
from tempfile import NamedTemporaryFile

from fastapi import Request
from fastapi.responses import JSONResponse


def studio_password(directory: Path) -> str:
    configured = os.environ.get('STUDIO_PASSWORD')
    if configured is not None:
        if len(configured) < 16:
            raise ValueError('STUDIO_PASSWORD must be at least 16 characters')
        return configured

    path = directory / '.studio-password'
    if not path.exists():
        with NamedTemporaryFile(mode='w', dir=directory, delete=False) as temporary:
            temporary.write(secrets.token_urlsafe(32) + '\n')
        candidate = Path(temporary.name)
        try:
            os.link(candidate, path)
        except FileExistsError:
            pass
        finally:
            candidate.unlink()
    path.chmod(0o600)
    password = path.read_text().strip()
    if len(password) < 16:
        raise ValueError(f'Invalid Studio password file at {path}')
    return password


LOCAL_HOST = re.compile(r'(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?', re.IGNORECASE)


def protect_studio(password: str | None):
    expected_credentials = b64encode(f'studio:{password}'.encode()) if password is not None else None

    async def check_access(request: Request, call_next):
        host = request.headers.get('host', '')
        origin = request.headers.get('origin')
        if expected_credentials is None:
            if not LOCAL_HOST.fullmatch(host) or any(
                header in request.headers for header in ('forwarded', 'x-forwarded-host')
            ):
                return JSONResponse({'detail': 'Open Studio using localhost in local mode'}, status_code=403)
            if request.headers.get('sec-fetch-site') in {'cross-site', 'same-site'} or (
                origin and origin != f'{request.url.scheme}://{host}'
            ):
                return JSONResponse({'detail': 'Local Studio only accepts same-origin requests'}, status_code=403)

        if request.method in {'GET', 'HEAD'} and request.url.path == '/api/health':
            return await call_next(request)

        if expected_credentials is not None:
            scheme, _, credentials = request.headers.get('authorization', '').partition(' ')
            if scheme.lower() != 'basic' or not secrets.compare_digest(credentials.encode(), expected_credentials):
                return JSONResponse({'detail': 'Studio login required'}, status_code=401,
                                    headers={'WWW-Authenticate': 'Basic realm="Jenkins Parameter Studio", charset="UTF-8"',
                                             'Cache-Control': 'no-store'})
            if request.method not in {'GET', 'HEAD', 'OPTIONS'} and origin and origin != f'{request.url.scheme}://{host}':
                return JSONResponse({'detail': 'Cross-origin requests cannot modify Studio'}, status_code=403)

        response = await call_next(request)
        if request.url.path == '/' or request.url.path.startswith('/api/'):
            response.headers['Cache-Control'] = 'no-store'
        return response

    return check_access
