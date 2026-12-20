import { describe, expect, it } from "vitest";
import { stateLookup } from "./shared";

describe("stateLookup", () => {
  const lookup = stateLookup({
    version: 1,
    entities: {
      "photo:a": {
        gid: "gid://shopify/Metaobject/1",
        localHash: "l",
        remoteHash: "r",
        file: { id: "gid://shopify/MediaImage/2", url: "u", width: 1, height: 1 },
      },
    },
  });

  it("answers entity GIDs and photo file GIDs", () => {
    expect(lookup("photo:a")).toBe("gid://shopify/Metaobject/1");
    expect(lookup("photo-file:a")).toBe("gid://shopify/MediaImage/2");
    expect(lookup("photo:b")).toBeUndefined();
    expect(lookup("photo-file:b")).toBeUndefined();
  });
});
