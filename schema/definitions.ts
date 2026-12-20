// The content schema as data. `npm run definitions` prints the diff against the
// live store; `npm run definitions -- --apply` creates/updates (never deletes).
//
// Checked against API 2026-10 docs on 2026-12-19:
//
// SORTING. The Storefront `metaobjects(type:, sortKey:, reverse:)` query exists,
// but its sortKey is documented as "id", "updated_at" or "created_at" only:
//   https://shopify.dev/docs/api/storefront/2026-10/queries/metaobjects
// "display_name" is documented for the *Admin* API only:
//   https://shopify.dev/docs/api/admin-graphql/2026-10/queries/metaobjects
// So the storefront must NOT rely on sortKey: "display_name". sort_key is still
// set as the display-name key (useful for Admin sorting and for client-side
// sorting on the storefront).
//
// LIST LIMITS. list.metaobject_reference holds up to 1,024 items; every other
// list type (including list.product_reference) holds 128:
//   https://shopify.dev/docs/apps/build/metafields/metafield-limits#lists-type-limits
// carousel, journal_entries and post.photos are metaobject lists (1,024).
// A Storefront query still has to paginate them (max 250 per page).
//
// TYPE NAMES: https://shopify.dev/docs/apps/build/metafields/list-of-data-types
// VALIDATION NAMES (choices, file_type_options, metaobject_definition_id):
//   https://shopify.dev/docs/apps/build/metafields/list-of-validation-options

export type FieldDef = {
  key: string;
  type: string;
  required?: boolean;
  /** single_line_text_field only */
  choices?: string[];
  /** file_reference only */
  fileTypes?: ("Image" | "Video")[];
  /** (list.)metaobject_reference only: target type, resolved to its GID */
  ref?: string;
};

export type MetaobjectDef = {
  type: string;
  name: string;
  displayNameKey: string;
  storefront: "PUBLIC_READ";
  /**
   * Enables the publishable capability: each entry gets a status (ACTIVE or
   * DRAFT), and the Storefront API only returns ACTIVE entries.
   */
  publishable?: boolean;
  fields: FieldDef[];
};

export type ProductMetafieldDef = FieldDef & {
  namespace: string;
  name: string;
  storefront: "PUBLIC_READ";
};

const text = (key: string, extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  type: "single_line_text_field",
  ...extra,
});
const multiline = (key: string): FieldDef => ({
  key,
  type: "multi_line_text_field",
});
const date = (key: string, extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  type: "date",
  ...extra,
});
const ref = (key: string, target: string): FieldDef => ({
  key,
  type: "metaobject_reference",
  ref: target,
});
const refList = (key: string, target: string): FieldDef => ({
  key,
  type: "list.metaobject_reference",
  ref: target,
});

export const GEAR_TYPES = [
  "camerabody",
  "lens",
  "filmstock",
  "filmformat",
] as const;

const GEAR_NAMES: Record<(typeof GEAR_TYPES)[number], string> = {
  camerabody: "Camera body",
  lens: "Lens",
  filmstock: "Film stock",
  filmformat: "Film format",
};

const gear: MetaobjectDef[] = GEAR_TYPES.map((type) => ({
  type,
  name: GEAR_NAMES[type],
  displayNameKey: "display_name",
  storefront: "PUBLIC_READ",
  fields: [
    text("display_name"),
    multiline("summary"),
    multiline("body_html"),
    ref("main_photo", "photo"),
    { key: "sort_order", type: "number_integer" },
    // Required in content files (enforced by the gear parser), optional in
    // Shopify for now: the existing gear entries have no date, and the docs do
    // not say what adding a required field does to them. Switch to
    // required: true after P4 fills the dates.
    date("date"),
  ],
}));

export const METAOBJECT_DEFINITIONS: MetaobjectDef[] = [
  {
    type: "photo",
    name: "Photo",
    displayNameKey: "sort_key",
    storefront: "PUBLIC_READ",
    fields: [
      { key: "image", type: "file_reference", fileTypes: ["Image"] },
      text("kind", { choices: ["photography", "plant"] }),
      { key: "plant", type: "product_reference" },
      text("sort_key"),
      date("date"),
      text("index"),
      text("alt"),
      ref("camera_body", "camerabody"),
      ref("lens", "lens"),
      ref("film_stock", "filmstock"),
      ref("film_format", "filmformat"),
      text("iso"),
      text("aperture"),
      text("shutterspeed"),
      // Legacy: replaced by image/kind. Drop after P5 photos-query-pagination.
      { key: "image_url", type: "url" },
      { key: "image_width", type: "number_integer" },
      { key: "image_height", type: "number_integer" },
      text("file_type"),
    ],
  },
  ...gear,
  {
    type: "plant_journal_entry",
    name: "Plant journal entry",
    displayNameKey: "sort_key",
    storefront: "PUBLIC_READ",
    fields: [
      { key: "plant", type: "product_reference", required: true },
      date("date", { required: true }),
      text("title", { required: true }),
      multiline("body_html"),
      refList("photos", "photo"),
      text("sort_key"),
    ],
  },
  {
    type: "post",
    name: "Post",
    displayNameKey: "sort_key",
    storefront: "PUBLIC_READ",
    publishable: true,
    fields: [
      text("title"),
      text("section", { choices: ["photography", "plants"] }),
      date("date"),
      multiline("excerpt"),
      ref("hero_photo", "photo"),
      refList("photos", "photo"),
      { key: "blocks", type: "json" },
      { key: "tags", type: "list.single_line_text_field" },
      text("seo_description"),
      text("sort_key"),
    ],
  },
];

export const PRODUCT_NAMESPACE = "plant";

export const PRODUCT_METAFIELDS: ProductMetafieldDef[] = [
  {
    ...refList("journal_entries", "plant_journal_entry"),
    namespace: PRODUCT_NAMESPACE,
    name: "Journal entries",
    storefront: "PUBLIC_READ",
  },
  {
    ...refList("carousel", "photo"),
    namespace: PRODUCT_NAMESPACE,
    name: "Carousel",
    storefront: "PUBLIC_READ",
  },
];

/** Existing `plant` metafields that stay as they are (not managed here). */
export const KEPT_PRODUCT_KEYS = [
  "acquisition",
  "measurement",
  "watering-frequency",
  "llifle-database-link",
];
/** Deleted by hand in P6, never by this script. */
export const DEPRECATED_PRODUCT_KEYS = ["images", "journal"];

// Tailwind only generates classes it finds in source, so the storefront mirrors
// this map (app/lib/masonryPresets.ts) and Shopify stores only the names.
export const MASONRY_PRESETS = {
  full: "col-span-12",
  half: "col-span-12 sm:col-span-6",
  third: "col-span-12 md:col-span-4",
  "two-thirds": "col-span-12 md:col-span-8",
  "center-half": "col-span-12 lg:col-span-6 lg:col-start-4",
  "center-two-thirds": "col-span-12 md:col-span-8 md:col-start-3",
  "small-third": "col-span-6 md:col-span-4",
  "small-quarter": "col-span-6 md:col-span-3",
} as const;

export type MasonryPreset = keyof typeof MASONRY_PRESETS;

export function isMasonryPreset(value: string): value is MasonryPreset {
  return Object.hasOwn(MASONRY_PRESETS, value);
}

/** Old `<base>/<breakpoint><span>[@start]` codes, for the P4 migration. */
export const LEGACY_MASONRY_PRESETS: Record<string, MasonryPreset> = {
  "12": "full",
  "12/sm6": "half",
  "12/md4": "third",
  "12/md8": "two-thirds",
  "12/lg6@3": "center-half",
  "12/lg6@4": "center-half",
  "12/md8@3": "center-two-thirds",
  "12/lg8@3": "center-two-thirds",
  "6/md4": "small-third",
  "6/md4@3": "small-third",
  "6/md3": "small-quarter",
  "6/lg3": "small-quarter",
  "6/sm3": "small-quarter",
};
