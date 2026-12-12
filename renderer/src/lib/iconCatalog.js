import { createElement } from "react";
import { DynamicIcon } from "kubai-icons-react/line/dynamic";

// The whole Kubai line icon set (the app's own icon style), grouped by
// category, for the page / canvas icon picker. Loaded on first open only:
// the lists are JSON and every icon is its own small chunk, fetched when it
// is first drawn, so none of it weighs on startup.
//
// A catalogue icon is saved as "k:<name>" (page.icon, folder card.icon);
// the hand-picked keys in pageIcons.js stay as they are.

export const CATALOG_ICON_PREFIX = "k:";

export function isCatalogIconKey(key) {
  return typeof key === "string" && key.startsWith(CATALOG_ICON_PREFIX) && key.length > CATALOG_ICON_PREFIX.length;
}

function labelFor(name) {
  const words = name.replace(/-/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

let catalogPromise = null;

// { categories: [{ id, label, icons: [{ key, name, label, search }] }], all }
export function loadIconCatalog() {
  if (!catalogPromise) {
    catalogPromise = Promise.all([
      import("kubai-icons/line/icons.json"),
      import("kubai-icons/categories.json"),
      // Richer search words: the full set's tags, by icon name.
      import("kubai-icons/icons.json").catch(() => ({ default: [] })),
    ]).then(([lineModule, categoriesModule, fullModule]) => {
      const lineIcons = lineModule.default ?? lineModule;
      const categoryList = categoriesModule.default ?? categoriesModule;
      const fullIcons = fullModule.default ?? fullModule;
      const tagsByName = new Map(fullIcons.map((icon) => [icon.name, icon.tags ?? []]));

      const byCategory = new Map(categoryList.map((category) => [category.id, []]));
      const all = [];
      for (const icon of lineIcons) {
        const tags = [...(icon.tags ?? []), ...(tagsByName.get(icon.name) ?? [])];
        const entry = {
          key: `${CATALOG_ICON_PREFIX}${icon.name}`,
          name: icon.name,
          label: labelFor(icon.name),
          search: `${icon.name.replace(/-/g, " ")} ${tags.join(" ")}`.toLowerCase(),
        };
        all.push(entry);
        if (!byCategory.has(icon.category)) byCategory.set(icon.category, []);
        byCategory.get(icon.category).push(entry);
      }

      const labels = new Map(categoryList.map((category) => [category.id, category.en ?? category.id]));
      const categories = [...byCategory.entries()]
        .filter(([, icons]) => icons.length > 0)
        .map(([id, icons]) => ({ id, label: labels.get(id) ?? labelFor(id), icons }));
      return { categories, all };
    }).catch((error) => {
      catalogPromise = null;
      throw error;
    });
  }
  return catalogPromise;
}

// One component per catalogue icon, made once, drawn like the app's own
// icons (two-tone line, animates with its parent).
const componentCache = new Map();

export function getCatalogIconComponent(key) {
  const name = key.slice(CATALOG_ICON_PREFIX.length);
  let Icon = componentCache.get(name);
  if (!Icon) {
    Icon = function CatalogIcon({ size = 16, className, ...props }) {
      return createElement(DynamicIcon, {
        name,
        size,
        trigger: "parent",
        variant: "line-duo",
        className: className ? `ap-icon ${className}` : "ap-icon",
        ...props,
      });
    };
    Icon.displayName = `CatalogIcon(${name})`;
    componentCache.set(name, Icon);
  }
  return Icon;
}
