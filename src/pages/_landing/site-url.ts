// The one config value for the public address (Requirement 3.1). Empty until it is known.
export const SITE_URL: string = String(import.meta.env?.PUBLIC_SITE_URL ?? "").replace(/\/+$/, "");

export function isHttpsUrl(url: string): boolean {
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

export function osUrl(siteUrl: string): string {
  return `${siteUrl.replace(/\/+$/, "")}/os`;
}

export const QR_READY: boolean = SITE_URL !== "" && isHttpsUrl(SITE_URL);
