import { t, tPlural } from "../../i18n/t";
import { draftHost } from "../../licensing/draftHost";
import {
  buildBrowserLoginUrl,
  clearStoredServerSession,
  extractTokenFromRedirect,
  getServerAuthConfig,
  getServerAuthSession,
  getStoredServerSession,
  listServerAuthSessions,
  logoutOtherServerSessions,
  logoutServerAuth,
  ServerHttpError,
  setStoredServerSession,
  startEmailAuth,
  startOidcAuth,
  verifyEmailAuth,
  wsToHttpBase,
  type ServerAuthConfig,
} from "../../net/serverAuth";
import type { CommandContext, CommandDef } from "../types";
import { errorText } from "../errorText";
import { useSettingsStore } from "../../state/settingsStore";

const DEFAULT_SERVER_URL = "http://localhost:8080";
const DRAFT_APP_REDIRECT = "amalgative-draft://auth";

function configuredServerUrl(): string {
  const saved = useSettingsStore.getState().drafting.collabServerUrl.trim();
  return saved ? wsToHttpBase(saved) : DEFAULT_SERVER_URL;
}

async function finishTokenSignIn(
  ctx: CommandContext,
  baseUrl: string,
  token: string,
  fallbackMethod: string,
): Promise<string | null> {
  let session;
  try {
    session = await getServerAuthSession(baseUrl, token);
  } catch (err) {
    if (err instanceof ServerHttpError && err.status === 401) {
      ctx.echo(t("serverAuth.echo.sessionInvalid"));
      return null;
    }
    throw err;
  }

  const provider = session.provider ?? fallbackMethod;
  setStoredServerSession(baseUrl, {
    baseUrl,
    token,
    identity: session.identity,
    provider,
    ...(session.expiresAt !== undefined ? { expiresAt: session.expiresAt } : {}),
  });
  ctx.echo(t("serverAuth.echo.signedIn", { email: session.identity, method: provider }));
  return token;
}

async function signInWithEmail(ctx: CommandContext, baseUrl: string): Promise<string | null> {
  const emailRes = await ctx.getString({
    prompt: t("serverAuth.prompt.email"),
  });
  if (emailRes.kind !== "string") return null;
  const email = emailRes.value.trim();
  if (!email) return null;

  const started = await startEmailAuth(baseUrl, email);
  ctx.echo(t("serverAuth.echo.emailSent", { email }));

  const codeRes = await ctx.getString({
    prompt: t("serverAuth.prompt.code"),
    secret: true,
  });
  if (codeRes.kind !== "string") return null;
  const code = codeRes.value.trim();
  if (!code) return null;

  const verified = await verifyEmailAuth(baseUrl, {
    challengeId: started.challengeId,
    email,
    code,
  });
  const provider = verified.session.provider ?? "email";
  setStoredServerSession(baseUrl, {
    baseUrl,
    token: verified.token,
    identity: verified.session.identity,
    provider,
    ...(verified.session.expiresAt !== undefined ? { expiresAt: verified.session.expiresAt } : {}),
  });
  ctx.echo(t("serverAuth.echo.signedIn", { email: verified.session.identity, method: provider }));
  return verified.token;
}

async function signInWithOidc(ctx: CommandContext, baseUrl: string): Promise<string | null> {
  const { authorizeUrl } = await startOidcAuth(baseUrl);
  try {
    await draftHost.openExternal(authorizeUrl);
  } catch {
    // Still echo the authorize URL so the drafter can open it manually if needed.
  }
  ctx.echo(t("serverAuth.echo.oidcOpened", { url: authorizeUrl }));

  const tokRes = await ctx.getString({
    prompt: t("serverAuth.prompt.oidcToken"),
    secret: true,
  });
  if (tokRes.kind !== "string") return null;
  const token = extractTokenFromRedirect(tokRes.value);
  if (!token) return null;

  return await finishTokenSignIn(ctx, baseUrl, token, "oidc");
}

async function signInViaBrowser(ctx: CommandContext, baseUrl: string): Promise<string | null> {
  const loginUrl = buildBrowserLoginUrl(baseUrl, DRAFT_APP_REDIRECT);
  try {
    await draftHost.openExternal(loginUrl);
  } catch {
    // Still echo the /login URL so the drafter can open it manually if needed.
  }
  ctx.echo(t("serverAuth.echo.browserOpened", { url: loginUrl }));

  const tokRes = await ctx.getString({
    prompt: t("serverAuth.prompt.oidcToken"),
    secret: true,
  });
  if (tokRes.kind !== "string") return null;
  const token = extractTokenFromRedirect(tokRes.value);
  if (!token) return null;

  return await finishTokenSignIn(ctx, baseUrl, token, "browser");
}

async function promptLegacyCode(ctx: CommandContext): Promise<string | null> {
  const codeRes = await ctx.getString({
    prompt: t("serverAuth.prompt.legacyCode"),
    secret: true,
  });
  if (codeRes.kind !== "string") return null;
  const trimmed = codeRes.value.trim();
  return trimmed || null;
}

async function chooseMethod(
  ctx: CommandContext,
  config: ServerAuthConfig,
  allowLegacyCode: boolean,
): Promise<"email" | "oidc" | "code" | null> {
  const hasEmail = config.emailEnabled;
  const hasOidc = config.oidcEnabled;
  const useLegacy = allowLegacyCode && config.legacyJoinAllowed;
  if (!hasEmail && !hasOidc) {
    return allowLegacyCode ? "code" : null;
  }

  const keywords: string[] = [];
  if (hasEmail) keywords.push("Email");
  if (hasOidc) keywords.push("OIDC");
  if (useLegacy) keywords.push("Code");

  if (keywords.length === 1) {
    return hasEmail ? "email" : "oidc";
  }

  const prompt =
    hasEmail && hasOidc
      ? useLegacy
        ? t("serverAuth.prompt.methodBothWithCode")
        : t("serverAuth.prompt.methodBoth")
      : hasEmail
        ? t("serverAuth.prompt.methodEmailWithCode")
        : t("serverAuth.prompt.methodOidcWithCode");

  const picked = await ctx.getString({
    prompt,
    keywords,
    defaultValue: keywords[0],
  });
  if (picked.kind === "cancelled") return null;
  const val = picked.kind === "keyword" ? picked.keyword : picked.value.trim();
  const upper = val.toUpperCase();
  if (upper === "EMAIL" && hasEmail) return "email";
  if (upper === "OIDC" && hasOidc) return "oidc";
  if (upper === "CODE" && useLegacy) return "code";
  return null;
}

/**
 * Guide the user through signing in against `baseUrl` (Email OTP, OIDC SSO, or
 * optionally a shared join code when no identity provider is active).
 */
export async function signInInteractive(
  ctx: CommandContext,
  baseUrl: string,
  allowLegacyCode = false,
): Promise<string | null> {
  const config = await getServerAuthConfig(baseUrl);
  const chosen = await chooseMethod(ctx, config, allowLegacyCode);
  if (!chosen) {
    ctx.echo(t("serverAuth.echo.authOff", { mode: config.mode }));
    return null;
  }
  if (chosen === "email") return await signInWithEmail(ctx, baseUrl);
  if (chosen === "oidc") return await signInWithOidc(ctx, baseUrl);
  return await promptLegacyCode(ctx);
}

/**
 * `SERVERAUTH` (`version.auth`) — manage vouched Amalgative Server sign-in,
 * `/login` browser handoff, and active sessions for collaboration and Draft Spaces.
 */
export const serverAuthCommand: CommandDef = {
  id: "version.auth",
  title: "Server Sign In",
  aliases: ["serverauth", "collabauth"],

  async run(ctx) {
    const defaultUrl = configuredServerUrl();
    const serverRes = await ctx.getString({
      prompt: t("serverAuth.prompt.server"),
      defaultValue: defaultUrl,
    });
    if (serverRes.kind !== "string") return;
    const baseUrl = wsToHttpBase(serverRes.value.trim() || defaultUrl);

    const existing = getStoredServerSession(baseUrl);
    const actionRes = await ctx.getString({
      prompt: t("serverAuth.prompt.action"),
      keywords: ["Status", "SignIn", "Browser", "Sessions", "SignOutOthers", "SignOut"],
      defaultValue: existing ? "Status" : "SignIn",
    });
    if (actionRes.kind === "cancelled") return;
    const rawAction = actionRes.kind === "keyword" ? actionRes.keyword : actionRes.value.trim();
    const action = rawAction.toUpperCase();

    try {
      if (action === "STATUS") {
        const config = await getServerAuthConfig(baseUrl);
        if (existing) {
          try {
            const active = await getServerAuthSession(baseUrl, existing.token);
            ctx.echo(
              t("serverAuth.echo.statusSignedIn", {
                email: active.identity,
                method: active.provider ?? existing.provider ?? "session",
                mode: config.mode,
              }),
            );
            return;
          } catch (err) {
            if (!(err instanceof ServerHttpError) || err.status !== 401) throw err;
            clearStoredServerSession(baseUrl);
          }
        }
        ctx.echo(t("serverAuth.echo.statusSignedOut", { mode: config.mode }));
        return;
      }

      if (action === "BROWSER") {
        await signInViaBrowser(ctx, baseUrl);
        return;
      }

      if (action === "SESSIONS") {
        if (!existing) {
          ctx.echo(t("serverAuth.echo.notSignedIn"));
          return;
        }
        const sessions = await listServerAuthSessions(baseUrl, existing.token);
        if (sessions.length === 0) {
          ctx.echo(t("serverAuth.echo.noSessions"));
          return;
        }
        for (const s of sessions) {
          if (s.current) {
            ctx.echo(
              t("serverAuth.echo.sessionRowCurrent", {
                id: s.id,
                provider: s.provider ?? "session",
                identity: s.identity,
              }),
            );
          } else {
            ctx.echo(
              t("serverAuth.echo.sessionRow", {
                id: s.id,
                provider: s.provider ?? "session",
                identity: s.identity,
              }),
            );
          }
        }
        return;
      }

      if (action === "SIGNOUTOTHERS") {
        if (!existing) {
          ctx.echo(t("serverAuth.echo.notSignedIn"));
          return;
        }
        const res = await logoutOtherServerSessions(baseUrl, existing.token);
        ctx.echo(tPlural("serverAuth.echo.signedOutOthers", res.revoked));
        return;
      }

      if (action === "SIGNOUT") {
        if (existing) {
          try {
            await logoutServerAuth(baseUrl, existing.token);
          } catch {
            // Clear local token even if the server session already expired.
          }
          clearStoredServerSession(baseUrl);
        }
        ctx.echo(t("serverAuth.echo.signedOut"));
        return;
      }

      if (action === "SIGNIN") {
        await signInInteractive(ctx, baseUrl, false);
        return;
      }

      ctx.echo(t("serverAuth.echo.unknownAction", { action: rawAction }));
    } catch (err) {
      ctx.echo(
        t("serverAuth.echo.failed", {
          detail: errorText(err),
        }),
      );
    }
  },
};
