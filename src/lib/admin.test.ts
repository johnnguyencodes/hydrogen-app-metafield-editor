import { afterEach, describe, expect, it, vi } from "vitest";
import { adminRequest, API_VERSION, assertNoUserErrors } from "./admin";

const fetchMock = vi.fn();

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  fetchMock.mockReset();
});

function stubEnv() {
  vi.stubEnv("SHOPIFY_STORE_DOMAIN", "test-store.myshopify.com");
  vi.stubEnv("SHOPIFY_ACCESS_TOKEN", "test-token");
}

function mockFetchResponse(body: unknown, init?: ResponseInit) {
  const response = {
    ok: (init?.status ?? 200) >= 200 && (init?.status ?? 200) < 300,
    status: init?.status ?? 200,
    statusText: init?.statusText ?? "",
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
  fetchMock.mockResolvedValue(response);
}

describe("adminRequest", () => {
  it("returns data on success", async () => {
    stubEnv();
    vi.stubGlobal("fetch", fetchMock);
    mockFetchResponse({ data: { products: { edges: [] } } });

    const result = await adminRequest<{ products: unknown }>(
      "query { products { edges } }"
    );

    expect(result).toEqual({ products: { edges: [] } });
  });

  it("posts to the exact URL with token header and body", async () => {
    stubEnv();
    vi.stubGlobal("fetch", fetchMock);
    mockFetchResponse({ data: {} });

    await adminRequest("query { shop { name } }", { first: 5 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      `https://test-store.myshopify.com/admin/api/${API_VERSION}/graphql.json`
    );
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBe("application/json");
    expect(headers["X-Shopify-Access-Token"]).toBe("test-token");
    expect(JSON.parse(init.body as string)).toEqual({
      query: "query { shop { name } }",
      variables: { first: 5 },
    });
  });

  it("throws on HTTP 500", async () => {
    stubEnv();
    vi.stubGlobal("fetch", fetchMock);
    mockFetchResponse({ errors: [{ message: "boom" }] }, {
      status: 500,
      statusText: "Internal Server Error",
    });

    await expect(adminRequest("{ shop { name } }")).rejects.toThrow(
      /500 Internal Server Error/
    );
  });

  it("throws including every message when GraphQL errors are present", async () => {
    stubEnv();
    vi.stubGlobal("fetch", fetchMock);
    mockFetchResponse({
      errors: [{ message: "first error" }, { message: "second error" }],
    });

    await expect(adminRequest("{ shop { name } }")).rejects.toThrow(
      /first error.*second error/s
    );
  });

  it("throws on missing env without calling fetch", async () => {
    vi.stubEnv("SHOPIFY_STORE_DOMAIN", "");
    vi.stubEnv("SHOPIFY_ACCESS_TOKEN", "");
    vi.stubGlobal("fetch", fetchMock);

    await expect(adminRequest("{ shop { name } }")).rejects.toThrow(
      "Missing SHOPIFY_STORE_DOMAIN"
    );
    expect(fetchMock).not.toHaveBeenCalled();

    vi.stubEnv("SHOPIFY_STORE_DOMAIN", "test-store.myshopify.com");
    await expect(adminRequest("{ shop { name } }")).rejects.toThrow(
      "Missing SHOPIFY_ACCESS_TOKEN"
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("assertNoUserErrors", () => {
  it("passes for empty array, null and undefined", () => {
    expect(() => assertNoUserErrors({ userErrors: [] }, "label")).not.toThrow();
    expect(() => assertNoUserErrors(null, "label")).not.toThrow();
    expect(() => assertNoUserErrors(undefined, "label")).not.toThrow();
  });

  it("throws with label, field and message otherwise", () => {
    expect(() =>
      assertNoUserErrors(
        { userErrors: [{ field: ["products", "0", "title"], message: "blank" }] },
        "Update product"
      )
    ).toThrow("Update product failed: products.0.title: blank");
  });

  it("lists every error, omitting the prefix when there is no field", () => {
    expect(() =>
      assertNoUserErrors(
        {
          userErrors: [
            { field: null, message: "no field" },
            { field: ["title"], message: "blank" },
          ],
        },
        "Update product"
      )
    ).toThrow("Update product failed: no field; title: blank");
  });
});
