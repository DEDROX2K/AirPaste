import {
  Car,
  TennisBall,
  Basketball,
  SoccerBall,
  Dumbbell,
  Briefcase,
  GraduationCap,
  Lightbulb,
  Rocket,
  Cpu,
  Camera,
  Film,
  Music,
  Mic,
  Gamepad,
  Plane,
  ShoppingBag,
  Gift,
  Trophy,
  Coffee,
  Pizza,
  Leaf,
  Tree,
  Paw,
  Flame,
  Abacus,
  Archive,
  Bolt,
  BookOpenText,
  Bookmark,
  CalendarDays,
  Canvas,
  Clipboard,
  Clock,
  Code,
  FileText,
  Folder,
  Gauge,
  Globe,
  Hash,
  HeartHandshake,
  Home,
  Image,
  Library,
  ListChecks,
  Map,
  Newspaper,
  Notes,
  Palette,
  Pencil,
  Search,
  Sparkles,
  Star,
  Sunrise,
  Table2,
  Tag,
  Target,
  Vault,
  Video,
} from "../components/ui/icons";
import { getCatalogIconComponent, isCatalogIconKey } from "./iconCatalog";

// Icons a page can wear in the pages panel, and a canvas folder on Home's
// board on its front, so a long list is easy to tell apart at a glance. The
// key is what gets saved (page.icon, folder card.icon), so keys must never
// be renamed; new ones can be added anywhere. A page with no
// icon (or a key not listed here) shows the default canvas icon. Any icon
// from the full catalogue (iconCatalog.js) is a "k:<name>" key.
export const DEFAULT_PAGE_ICON = "canvas";

export const PAGE_ICONS = [
  { key: "canvas", label: "Canvas", Icon: Canvas },
  { key: "star", label: "Star", Icon: Star },
  { key: "heart", label: "Heart", Icon: HeartHandshake },
  { key: "sparkles", label: "Sparkles", Icon: Sparkles },
  { key: "bolt", label: "Bolt", Icon: Bolt },
  { key: "target", label: "Target", Icon: Target },
  { key: "home", label: "Home", Icon: Home },
  { key: "folder", label: "Folder", Icon: Folder },
  { key: "archive", label: "Archive", Icon: Archive },
  { key: "vault", label: "Vault", Icon: Vault },
  { key: "bookmark", label: "Bookmark", Icon: Bookmark },
  { key: "tag", label: "Tag", Icon: Tag },
  { key: "book", label: "Book", Icon: BookOpenText },
  { key: "library", label: "Library", Icon: Library },
  { key: "news", label: "News", Icon: Newspaper },
  { key: "notes", label: "Notes", Icon: Notes },
  { key: "document", label: "Document", Icon: FileText },
  { key: "checklist", label: "Checklist", Icon: ListChecks },
  { key: "clipboard", label: "Clipboard", Icon: Clipboard },
  { key: "pencil", label: "Pencil", Icon: Pencil },
  { key: "palette", label: "Palette", Icon: Palette },
  { key: "image", label: "Image", Icon: Image },
  { key: "video", label: "Video", Icon: Video },
  { key: "code", label: "Code", Icon: Code },
  { key: "table", label: "Table", Icon: Table2 },
  { key: "calculator", label: "Numbers", Icon: Abacus },
  { key: "gauge", label: "Gauge", Icon: Gauge },
  { key: "calendar", label: "Calendar", Icon: CalendarDays },
  { key: "clock", label: "Clock", Icon: Clock },
  { key: "sunrise", label: "Sunrise", Icon: Sunrise },
  { key: "globe", label: "Globe", Icon: Globe },
  { key: "map", label: "Map", Icon: Map },
  { key: "search", label: "Search", Icon: Search },
  { key: "hash", label: "Hash", Icon: Hash },
  { key: "car", label: "Car", Icon: Car },
  { key: "tennis-ball", label: "Tennis ball", Icon: TennisBall },
  { key: "basketball", label: "Basketball", Icon: Basketball },
  { key: "soccer-ball", label: "Soccer ball", Icon: SoccerBall },
  { key: "dumbbell", label: "Dumbbell", Icon: Dumbbell },
  { key: "briefcase", label: "Briefcase", Icon: Briefcase },
  { key: "graduation-cap", label: "Graduation cap", Icon: GraduationCap },
  { key: "lightbulb", label: "Lightbulb", Icon: Lightbulb },
  { key: "rocket", label: "Rocket", Icon: Rocket },
  { key: "cpu", label: "Cpu", Icon: Cpu },
  { key: "camera", label: "Camera", Icon: Camera },
  { key: "film", label: "Film", Icon: Film },
  { key: "music", label: "Music", Icon: Music },
  { key: "mic", label: "Mic", Icon: Mic },
  { key: "gamepad", label: "Gamepad", Icon: Gamepad },
  { key: "plane", label: "Plane", Icon: Plane },
  { key: "shopping-bag", label: "Shopping bag", Icon: ShoppingBag },
  { key: "gift", label: "Gift", Icon: Gift },
  { key: "trophy", label: "Trophy", Icon: Trophy },
  { key: "coffee", label: "Coffee", Icon: Coffee },
  { key: "pizza", label: "Pizza", Icon: Pizza },
  { key: "leaf", label: "Leaf", Icon: Leaf },
  { key: "tree", label: "Tree", Icon: Tree },
  { key: "paw", label: "Paw", Icon: Paw },
  { key: "flame", label: "Flame", Icon: Flame },
];

const ICON_BY_KEY = new globalThis.Map(PAGE_ICONS.map((entry) => [entry.key, entry]));

export function getPageIcon(key) {
  if (isCatalogIconKey(key)) {
    return { key, label: key.slice(2).replace(/-/g, " "), Icon: getCatalogIconComponent(key) };
  }
  return ICON_BY_KEY.get(key) ?? ICON_BY_KEY.get(DEFAULT_PAGE_ICON);
}

// The icon for a key, or null when it has none of its own (a folder shows
// no icon then, rather than the default).
export function findPageIcon(key) {
  if (isCatalogIconKey(key)) return getCatalogIconComponent(key);
  return ICON_BY_KEY.get(key)?.Icon ?? null;
}
