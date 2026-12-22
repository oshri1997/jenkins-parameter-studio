"""Protect access to saved Jenkins credentials in password and local modes."""

import os
import re
import secrets
from base64 import b64encode
from collections import OrderedDict, deque
from html import escape
from pathlib import Path
from tempfile import NamedTemporaryFile
from time import monotonic
from urllib.parse import parse_qs

from fastapi import Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse


def studio_password(directory: Path) -> str:
    configured = os.environ.get('STUDIO_PASSWORD')
    if configured is not None:
        if not 7 <= len(configured) <= 1024:
            raise ValueError('STUDIO_PASSWORD must contain 7–1024 characters')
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
SESSION_COOKIE = 'studio_session'
SESSION_LIFETIME = 8 * 60 * 60


def protect_studio(password: str | None, username: str = 'studio'):
    if not 1 <= len(username) <= 128 or ':' in username or any(char.isspace() for char in username):
        raise ValueError('STUDIO_USERNAME must contain 1–128 characters without spaces or colon')
    expected_credentials = b64encode(f'{username}:{password}'.encode()) if password is not None else None
    login_page = Path(__file__).with_name('sign_in.html').read_text(encoding='utf-8') if password is not None else ''
    sessions: OrderedDict[str, float] = OrderedDict()
    attempts: OrderedDict[str, deque[float]] = OrderedDict()

    def login_screen(message: str = '', status: int = 200):
        return HTMLResponse(
            login_page.replace('<!--login-message-->', f'<p role="alert">{escape(message)}</p>' if message else ''),
            status_code=status,
            headers={
                'Cache-Control': 'no-store',
                'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
            },
        )

    def attempt_allowed(client: str, now: float) -> bool:
        history = attempts.setdefault(client, deque())
        attempts.move_to_end(client)
        if len(attempts) > 1024:
            attempts.popitem(last=False)
        while history and now - history[0] >= 60:
            history.popleft()
        if len(history) >= 8:
            return False
        history.append(now)
        return True

    async def sign_in(request: Request):
        now = monotonic()
        client = request.client.host if request.client else ''
        if not attempt_allowed(client, now):
            return login_screen('Too many attempts. Wait a minute and try again.', 429)
        if request.headers.get('content-type', '').split(';', 1)[0] != 'application/x-www-form-urlencoded':
            return login_screen('Use the Studio sign-in form.', 415)
        body = bytearray()
        async for chunk in request.stream():
            if len(body) + len(chunk) > 4096:
                return login_screen('Sign-in details are too long.', 413)
            body.extend(chunk)
        try:
            fields = parse_qs(body.decode(), max_num_fields=2, keep_blank_values=True)
            entered_user, = fields.get('username', [])
            entered_password, = fields.get('password', [])
        except (ValueError, UnicodeError):
            return login_screen('Enter your username and password.', 400)
        valid_user = secrets.compare_digest(entered_user.encode(), username.encode())
        valid_password = secrets.compare_digest(entered_password.encode(), (password or '').encode())
        if not (valid_user and valid_password):
            return login_screen('Username or password is incorrect.', 401)

        attempts.pop(client, None)
        sessions.pop(request.cookies.get(SESSION_COOKIE, ''), None)
        while sessions and next(iter(sessions.values())) <= now:
            sessions.popitem(last=False)
        if len(sessions) >= 1024:
            sessions.popitem(last=False)
        token = secrets.token_urlsafe(32)
        sessions[token] = now + SESSION_LIFETIME
        response = RedirectResponse('/', status_code=303, headers={'Cache-Control': 'no-store'})
        response.set_cookie(SESSION_COOKIE, token, max_age=SESSION_LIFETIME, httponly=True,
                            secure=request.url.scheme == 'https', samesite='lax')
        return response

    async def check_access(request: Request, call_next):
        path = request.url.path
        read_request = request.method in {'GET', 'HEAD'}
        host = request.headers.get('host', '')
        origin = request.headers.get('origin')
        cross_origin = bool(origin and origin != f'{request.url.scheme}://{host}')
        if expected_credentials is None:
            if not LOCAL_HOST.fullmatch(host) or any(
                header in request.headers for header in ('forwarded', 'x-forwarded-host')
            ):
                return JSONResponse({'detail': 'Open Studio using localhost in local mode'}, status_code=403)
            if request.headers.get('sec-fetch-site') in {'cross-site', 'same-site'} or cross_origin:
                return JSONResponse({'detail': 'Local Studio only accepts same-origin requests'}, status_code=403)

        if read_request and path in {'/api/health', '/favicon.ico'}:
            return await call_next(request)

        if expected_credentials is not None:
            if request.method not in {'GET', 'HEAD', 'OPTIONS'} and (
                cross_origin or request.headers.get('sec-fetch-site') in {'cross-site', 'same-site'}
            ):
                return JSONResponse({'detail': 'Cross-origin requests cannot modify Studio'}, status_code=403)
            token = request.cookies.get(SESSION_COOKIE, '')
            expiry = sessions.get(token, 0)
            authenticated_session = expiry > monotonic()
            if expiry and not authenticated_session:
                sessions.pop(token, None)
            if path == '/login':
                if request.method == 'POST':
                    return await sign_in(request)
                if read_request:
                    return RedirectResponse('/', status_code=303) if authenticated_session else login_screen()
                return JSONResponse({'detail': 'Method not allowed'}, status_code=405)
            if request.method == 'POST' and path == '/logout':
                sessions.pop(token, None)
                response = RedirectResponse('/login', status_code=303, headers={'Cache-Control': 'no-store'})
                response.delete_cookie(SESSION_COOKIE, secure=request.url.scheme == 'https', httponly=True)
                return response
            scheme, _, credentials = request.headers.get('authorization', '').partition(' ')
            basic_authenticated = False
            if not authenticated_session and scheme.lower() == 'basic':
                client = request.client.host if request.client else ''
                if not attempt_allowed(client, monotonic()):
                    return JSONResponse({'detail': 'Too many sign-in attempts'}, status_code=429,
                                        headers={'Cache-Control': 'no-store', 'Retry-After': '60'})
                basic_authenticated = secrets.compare_digest(credentials.encode(), expected_credentials)
                if basic_authenticated:
                    attempts.pop(client, None)
            if not (authenticated_session or basic_authenticated):
                api_request = path.startswith('/api/')
                fetch_mode = request.headers.get('sec-fetch-mode')
                accepts_html = any(media.split(';', 1)[0].strip().lower() == 'text/html'
                                   for media in request.headers.get('accept', '').split(','))
                if read_request and not api_request and (path == '/' or fetch_mode == 'navigate' or accepts_html):
                    return RedirectResponse('/login', status_code=303, headers={'Cache-Control': 'no-store'})
                headers = {'Cache-Control': 'no-store'}
                if api_request and fetch_mode is None and not accepts_html:
                    headers['WWW-Authenticate'] = 'Basic realm="Jenkins Parameter Studio", charset="UTF-8"'
                return JSONResponse({'detail': 'Studio login required', 'code': 'studio_login_required'},
                                    status_code=401, headers=headers)
            if request.method == 'GET' and path == '/api/session':
                return JSONResponse({'browserSession': authenticated_session}, headers={'Cache-Control': 'no-store'})

        response = await call_next(request)
        if path == '/' or path.startswith('/api/'):
            response.headers['Cache-Control'] = 'no-store'
        return response

    return check_access
