import dotenv from "dotenv";

dotenv.config();

// Latest stable per https://shopify.dev/docs/api/usage/versioning (checked 2026-12-19)
export const API_VERSION = "2026-10";

export async function adminRequest<T>(
  query: string,
  variables?: Record<string, unknown>
): Promise<T> {
  const storeDomain = process.env.SHOPIFY_STORE_DOMAIN;
  if (!storeDomain) throw new Error("Missing SHOPIFY_STORE_DOMAIN");

  const accessToken = process.env.SHOPIFY_ACCESS_TOKEN;
  if (!accessToken) throw new Error("Missing SHOPIFY_ACCESS_TOKEN");

  const url = `https://${storeDomain}/admin/api/${API_VERSION}/graphql.json`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": accessToken,
    },
    body: JSON.stringify({ query, variables }),
  });

  if (!response.ok) {
    const bodyText = await response.text();
    throw new Error(
      `Admin API request failed: ${response.status} ${response.statusText}: ${bodyText}`
    );
  }

  const json = (await response.json()) as {
    data?: T;
    errors?: { message: string }[];
  };

  if (json.errors && json.errors.length > 0) {
    throw new Error(
      `Admin API request returned errors: ${json.errors
        .map((e) => e.message)
        .join("; ")}`
    );
  }

  return json.data as T;
}

export function assertNoUserErrors(
  payload:
    | { userErrors?: { field?: string[] | null; message: string }[] }
    | null
    | undefined,
  label: string
): void {
  const userErrors = payload?.userErrors;
  if (userErrors && userErrors.length > 0) {
    const details = userErrors
      .map((e) =>
        e.field?.length ? `${e.field.join(".")}: ${e.message}` : e.message
      )
      .join("; ");
    throw new Error(`${label} failed: ${details}`);
  }
}