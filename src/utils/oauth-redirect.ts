import { isPreviewMode, PREVIEW_BASE_PATH } from './is-preview-mode';

export const OAUTH_CALLBACK_PATH = '/callback';

/**
 * The exact redirect URI sent to Deriv in both the authorize request and the
 * token exchange. Deriv rejects any value that does not match a Redirect URL
 * registered on the app in the Deriv developer dashboard character-for-character,
 * so both steps must share this single source.
 *
 * Override with NEXT_PUBLIC_DERIV_REDIRECT_URI when the registered URL differs
 * from `<origin>/callback` (e.g. a custom domain behind a proxy).
 */
export const getOAuthRedirectUri = (): string => {
    const override = process.env.NEXT_PUBLIC_DERIV_REDIRECT_URI;
    if (override) return override;

    const basePath = isPreviewMode() ? PREVIEW_BASE_PATH : '';
    return `${window.location.origin}${basePath}${OAUTH_CALLBACK_PATH}`;
};
