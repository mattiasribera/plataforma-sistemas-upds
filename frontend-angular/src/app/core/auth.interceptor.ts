import { HttpErrorResponse, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, tap, throwError } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthService, HEADER_VER_COMO, QA_SOLO_DEVELOPER } from './auth.service';

/** Requests to the backend API (relative `/api/...` in dev, absolute in other envs) */
function isApiRequest(url: string): boolean {
  return url === environment.apiUrl || url.startsWith(`${environment.apiUrl}/`);
}

/** Login answers 401 for bad credentials: that must not be treated as an expired session */
function isLoginRequest(url: string): boolean {
  return url.split('?')[0] === `${environment.apiUrl}/auth/login`;
}

/**
 * Password change answers 401 when the current password is wrong: that is a form
 * error, not an expired session (the token is still sent, unlike login).
 */
function isPasswordChangeRequest(url: string): boolean {
  return url.split('?')[0] === `${environment.apiUrl}/auth/password`;
}

/** Header where the backend sends a renewed session token (app/core/renovacion.py) */
export const HEADER_TOKEN_RENOVADO = 'X-Token-Renovado';

/**
 * The renewed token to store, or null. Only the session that sent the request
 * is renewed: a late response must not revive a closed or replaced session.
 */
export function tokenRenovado(renovado: string | null, enviado: string | null, actual: string | null): string | null {
  if (!renovado || !enviado || actual !== enviado) return null;
  return renovado;
}

/** Whether a failed request was the API refusing the QA header (the session is no longer a developer's) */
export function qaRechazado(error: unknown, conCabecera: boolean): boolean {
  return conCabecera && error instanceof HttpErrorResponse && error.status === 403 && error.error?.detail === QA_SOLO_DEVELOPER;
}

/**
 * Adds `Authorization: Bearer <token>` to API requests (plus `X-Ver-Como` while a developer
 * is in QA mode, which is forgotten if the API refuses it), stores the renewed token
 * the backend sends once the current one is a day old, and, on 401,
 * drops the session and sends the user back to the login page.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!isApiRequest(req.url)) return next(req);
  const auth = inject(AuthService);
  const token = auth.sesion();
  const headers: Record<string, string> = {};
  if (token && !isLoginRequest(req.url)) {
    headers['Authorization'] = `Bearer ${token}`;
    const verComo = auth.cabeceraVerComo();
    if (verComo && !req.headers.has(HEADER_VER_COMO)) headers[HEADER_VER_COMO] = verComo;
  }
  const request = Object.keys(headers).length ? req.clone({ setHeaders: headers }) : req;
  return next(request).pipe(
    tap((event) => {
      if (!(event instanceof HttpResponse)) return;
      const nuevo = tokenRenovado(event.headers.get(HEADER_TOKEN_RENOVADO), token, auth.sesion());
      if (nuevo) auth.renovarToken(nuevo);
    }),
    catchError((error: unknown) => {
      // Only expire the session that sent this request: a late 401 from an old token
      // must not wipe a session created by a newer login.
      const sameSession = auth.sesion() === token;
      if (qaRechazado(error, request.headers.has(HEADER_VER_COMO)) && sameSession) auth.verComoRechazado();
      if (error instanceof HttpErrorResponse && error.status === 401 && !isLoginRequest(req.url) && !isPasswordChangeRequest(req.url) && sameSession) {
        auth.sesionExpirada(typeof error.error?.detail === 'string' ? error.error.detail : null);
      }
      return throwError(() => error);
    }),
  );
};
