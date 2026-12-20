"""Require a local Studio password before using saved Jenkins credentials."""

import os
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


def protect_studio(password: str):
    expected_credentials = b64encode(f'studio:{password}'.encode())

    async def require_login(request: Request, call_next):
        if request.method in {'GET', 'HEAD'} and request.url.path == '/api/health':
            return await call_next(request)

        scheme, _, credentials = request.headers.get('authorization', '').partition(' ')
        if scheme.lower() != 'basic' or not secrets.compare_digest(credentials.encode(), expected_credentials):
            return JSONResponse({'detail': 'Studio login required'}, status_code=401,
                                headers={'WWW-Authenticate': 'Basic realm="Jenkins Parameter Studio", charset="UTF-8"',
                                         'Cache-Control': 'no-store'})

        if request.method not in {'GET', 'HEAD', 'OPTIONS'}:
            origin = request.headers.get('origin')
            if origin and origin != f'{request.url.scheme}://{request.url.netloc}':
                return JSONResponse({'detail': 'Cross-origin requests cannot modify Studio'}, status_code=403)

        response = await call_next(request)
        if request.url.path == '/' or request.url.path.startswith('/api/'):
            response.headers['Cache-Control'] = 'no-store'
        return response

    return require_login
