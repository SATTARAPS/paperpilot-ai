export const PREVIEW_AUTH_REDIRECT_MESSAGE =
  'Preview session authentication is missing or blocked in this embedded frame. Click "Open Preview in New Tab" (or allow site cookies and refresh), then retry processing.';

export class PreviewAuthRedirectError extends Error {
  constructor(message = PREVIEW_AUTH_REDIRECT_MESSAGE) {
    super(message);
    this.name = 'PreviewAuthRedirectError';
  }
}

export interface ParsedApiResponse<T> {
  ok: boolean;
  status: number;
  data: T | null;
  errorMessage?: string;
  isPreviewAuthRedirect?: boolean;
}

export function isPreviewAuthRedirectResponse(res: Response): boolean {
  if (res.type === 'opaqueredirect') {
    return true;
  }
  const url = (res.url || '').toLowerCase();
  return (
    Boolean(res.redirected) &&
    (url.includes('__cookie_check.html') ||
      url.includes('applet-auth-bridge') ||
      url.includes('return_url='))
  );
}

export function looksLikePreviewAuthHtml(rawText: string): boolean {
  const lower = rawText.toLowerCase();
  return (
    lower.includes('__cookie_check') ||
    lower.includes('applet-auth-bridge') ||
    lower.includes('__secure-aistudio_auth_flow_may_set_cookies') ||
    lower.includes('__secure-aistudio_auth_token')
  );
}

function buildNonJsonMessage(status: number, rawText: string): string {
  const trimmed = rawText.trim();
  const looksLikeHtml =
    trimmed.startsWith('<') ||
    trimmed.toLowerCase().includes('<!doctype html') ||
    trimmed.toLowerCase().includes('<html');

  if (looksLikeHtml && looksLikePreviewAuthHtml(trimmed)) {
    return PREVIEW_AUTH_REDIRECT_MESSAGE;
  }
  if (status === 502 || status === 503 || status === 504) {
    return `The AI server is temporarily busy or restarting (HTTP ${status}). Please wait a moment and try again.`;
  }
  if (status === 401 || status === 403) {
    return 'Your session expired or lacks permission for this request. Please refresh or sign in again.';
  }
  if (looksLikeHtml) {
    return status >= 400
      ? `The server returned an unexpected web error response (HTTP ${status}). Please try again in a moment.`
      : 'The server returned an unexpected HTML page instead of API data. Please refresh and try again.';
  }
  return status >= 400
    ? `Request failed with status ${status}.`
    : 'Received an empty or unreadable server response.';
}

export async function parseJsonSafely<T extends { error?: string }>(
  res: Response
): Promise<ParsedApiResponse<T>> {
  if (isPreviewAuthRedirectResponse(res)) {
    return {
      ok: false,
      status: res.status || 401,
      data: null,
      isPreviewAuthRedirect: true,
      errorMessage: PREVIEW_AUTH_REDIRECT_MESSAGE,
    };
  }

  let rawText = '';
  try {
    rawText = await res.text();
  } catch {
    return {
      ok: false,
      status: res.status,
      data: null,
      errorMessage: `Unable to read server response (HTTP ${res.status}).`,
    };
  }

  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      ok: res.ok,
      status: res.status,
      data: null,
      errorMessage: buildNonJsonMessage(res.status, ''),
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as T;
    return {
      ok: res.ok,
      status: res.status,
      data: parsed,
      errorMessage:
        parsed && typeof parsed === 'object' && typeof parsed.error === 'string'
          ? parsed.error
          : undefined,
    };
  } catch {
    const isPreviewHtml = looksLikePreviewAuthHtml(trimmed);
    return {
      ok: false,
      status: isPreviewHtml ? res.status || 401 : res.status,
      data: null,
      isPreviewAuthRedirect: isPreviewHtml,
      errorMessage: buildNonJsonMessage(res.status, trimmed),
    };
  }
}

export async function readApiJsonOrThrow<T extends { error?: string }>(
  res: Response,
  fallbackError: string
): Promise<T> {
  const parsed = await parseJsonSafely<T>(res);
  if (parsed.isPreviewAuthRedirect) {
    throw new PreviewAuthRedirectError(parsed.errorMessage);
  }
  if (!res.ok || !parsed.data) {
    throw new Error(parsed.errorMessage || fallbackError);
  }
  return parsed.data;
}
