// The app's one icon set: Kubai Icons (MIT, https://icons.kubai.design),
// Two-tone style. Two-tone has no plain glyphs (plus, x, check, chevrons,
// hand...), so those come from Kubai's Line set in its two-tone "line-duo"
// variant. Each icon is imported on its own path so only used icons ship.
//
// Icons animate when the closest [data-kubai-trigger] ancestor, or the
// parent element (usually the button), is hovered.
//
// Exports keep the lucide-react names the app used before, and the lucide
// `size` prop, so call sites didn't have to change. To add an icon, find
// its slug on the site (Two-tone first, Line otherwise), import it, and
// export it below.
import { forwardRef } from "react";
import D_tag from "kubai-icons-react/duotone/icons/tag";
import D_library from "kubai-icons-react/duotone/icons/library";
import D_car from "kubai-icons-react/duotone/icons/car";
import D_tennis_ball from "kubai-icons-react/duotone/icons/tennis-ball";
import D_basketball from "kubai-icons-react/duotone/icons/basketball";
import D_soccer_ball from "kubai-icons-react/duotone/icons/soccer-ball";
import D_dumbbell from "kubai-icons-react/duotone/icons/dumbbell";
import D_briefcase from "kubai-icons-react/duotone/icons/briefcase";
import D_graduation_cap from "kubai-icons-react/duotone/icons/graduation-cap";
import D_lightbulb from "kubai-icons-react/duotone/icons/lightbulb";
import D_rocket from "kubai-icons-react/duotone/icons/rocket";
import D_cpu from "kubai-icons-react/duotone/icons/cpu";
import D_camera from "kubai-icons-react/duotone/icons/camera";
import D_film from "kubai-icons-react/duotone/icons/film";
import D_music from "kubai-icons-react/duotone/icons/music";
import D_mic from "kubai-icons-react/duotone/icons/mic";
import D_gamepad from "kubai-icons-react/duotone/icons/gamepad";
import D_plane from "kubai-icons-react/duotone/icons/plane";
import D_shopping_bag from "kubai-icons-react/duotone/icons/shopping-bag";
import D_gift from "kubai-icons-react/duotone/icons/gift";
import D_trophy from "kubai-icons-react/duotone/icons/trophy";
import D_coffee from "kubai-icons-react/duotone/icons/coffee";
import D_pizza from "kubai-icons-react/duotone/icons/pizza";
import D_leaf from "kubai-icons-react/duotone/icons/leaf";
import D_tree from "kubai-icons-react/duotone/icons/tree";
import D_paw from "kubai-icons-react/duotone/icons/paw";
import D_flame from "kubai-icons-react/duotone/icons/flame";
import D_abacus from "kubai-icons-react/duotone/icons/abacus";
import D_layers from "kubai-icons-react/duotone/icons/layers";
import D_vault from "kubai-icons-react/duotone/icons/vault";
import D_file_code from "kubai-icons-react/duotone/icons/file-code";
import D_wrap_text from "kubai-icons-react/duotone/icons/wrap-text";
import D_home from "kubai-icons-react/duotone/icons/home";
import D_archive from "kubai-icons-react/duotone/icons/archive";
import D_book_open from "kubai-icons-react/duotone/icons/book-open";
import D_calculator from "kubai-icons-react/duotone/icons/calculator";
import D_calendar_days from "kubai-icons-react/duotone/icons/calendar-days";
import L_check from "kubai-icons-react/line/icons/check";
import L_chevron_down from "kubai-icons-react/line/icons/chevron-down";
import L_chevron_right from "kubai-icons-react/line/icons/chevron-right";
import L_chevron_left from "kubai-icons-react/line/icons/chevron-left";
import L_circle from "kubai-icons-react/line/icons/circle";
import D_cloud_sun from "kubai-icons-react/duotone/icons/cloud-sun";
import D_copy from "kubai-icons-react/duotone/icons/copy";
import D_eye from "kubai-icons-react/duotone/icons/eye";
import D_file_text from "kubai-icons-react/duotone/icons/file-text";
import D_folder from "kubai-icons-react/duotone/icons/folder";
import D_folder_open from "kubai-icons-react/duotone/icons/folder-open";
import D_folder_plus from "kubai-icons-react/duotone/icons/folder-plus";
import D_whiteboard from "kubai-icons-react/duotone/icons/whiteboard";
import D_globe from "kubai-icons-react/duotone/icons/globe";
import D_layout_grid from "kubai-icons-react/duotone/icons/layout-grid";
import D_hash from "kubai-icons-react/duotone/icons/hash";
import D_heart from "kubai-icons-react/duotone/icons/heart";
import D_download from "kubai-icons-react/duotone/icons/download";
import D_layout_list from "kubai-icons-react/duotone/icons/layout-list";
import D_link from "kubai-icons-react/duotone/icons/link";
import D_list from "kubai-icons-react/duotone/icons/list";
import D_list_checks from "kubai-icons-react/duotone/icons/list-checks";
import D_menu from "kubai-icons-react/duotone/icons/menu";
import D_more_horizontal from "kubai-icons-react/duotone/icons/more-horizontal";
import D_notebook from "kubai-icons-react/duotone/icons/notebook";
import D_square_pen from "kubai-icons-react/duotone/icons/square-pen";
import D_pencil from "kubai-icons-react/duotone/icons/pencil";
import L_plus from "kubai-icons-react/line/icons/plus";
import D_rotate_cw from "kubai-icons-react/duotone/icons/rotate-cw";
import D_search from "kubai-icons-react/duotone/icons/search";
import D_settings from "kubai-icons-react/duotone/icons/settings";
import D_sliders from "kubai-icons-react/duotone/icons/sliders";
import D_share from "kubai-icons-react/duotone/icons/share";
import D_sparkles from "kubai-icons-react/duotone/icons/sparkles";
import D_table from "kubai-icons-react/duotone/icons/table";
import D_target from "kubai-icons-react/duotone/icons/target";
import D_hourglass from "kubai-icons-react/duotone/icons/hourglass";
import D_trash from "kubai-icons-react/duotone/icons/trash";
import D_type from "kubai-icons-react/duotone/icons/type";
import L_x from "kubai-icons-react/line/icons/x";
import L_minus from "kubai-icons-react/line/icons/minus";
import L_square from "kubai-icons-react/line/icons/square";
import D_info from "kubai-icons-react/duotone/icons/info";
import D_circle_x from "kubai-icons-react/duotone/icons/circle-x";
import D_octagon_alert from "kubai-icons-react/duotone/icons/octagon-alert";
import D_triangle_alert from "kubai-icons-react/duotone/icons/triangle-alert";
import D_sidebar from "kubai-icons-react/duotone/icons/sidebar";
import L_panel_left_open from "kubai-icons-react/line/icons/panel-left-open";
import D_panel_left_close from "kubai-icons-react/duotone/icons/panel-left-close";
import D_bookmark from "kubai-icons-react/duotone/icons/bookmark";
import D_clock from "kubai-icons-react/duotone/icons/clock";
import D_app_window from "kubai-icons-react/duotone/icons/app-window";
import D_notepad from "kubai-icons-react/duotone/icons/notepad";
import D_sticker from "kubai-icons-react/duotone/icons/sticker";
import D_sticky_note from "kubai-icons-react/duotone/icons/sticky-note";
import D_align_left from "kubai-icons-react/duotone/icons/align-left";
import D_align_center from "kubai-icons-react/duotone/icons/align-center";
import D_align_right from "kubai-icons-react/duotone/icons/align-right";
import D_git_fork from "kubai-icons-react/duotone/icons/git-fork";
import D_cursor from "kubai-icons-react/duotone/icons/cursor";
import L_hand from "kubai-icons-react/line/icons/hand";
import D_waypoints from "kubai-icons-react/duotone/icons/waypoints";
import D_zap from "kubai-icons-react/duotone/icons/zap";
import D_code from "kubai-icons-react/duotone/icons/code";
import L_arrow_left from "kubai-icons-react/line/icons/arrow-left";
import D_highlighter from "kubai-icons-react/duotone/icons/highlighter";
import L_palette from "kubai-icons-react/line/icons/palette";
import D_terminal from "kubai-icons-react/duotone/icons/terminal";
import D_gauge from "kubai-icons-react/duotone/icons/gauge";
import D_image from "kubai-icons-react/duotone/icons/image";
import D_chart_bar_horizontal from "kubai-icons-react/duotone/icons/chart-bar-horizontal";
import D_play from "kubai-icons-react/duotone/icons/play";
import D_pause from "kubai-icons-react/duotone/icons/pause";
import D_volume from "kubai-icons-react/duotone/icons/volume";
import D_volume_x from "kubai-icons-react/duotone/icons/volume-x";
import D_fullscreen from "kubai-icons-react/duotone/icons/fullscreen";
import D_unlink from "kubai-icons-react/duotone/icons/unlink";
import D_bug from "kubai-icons-react/duotone/icons/bug";
import D_clipboard from "kubai-icons-react/duotone/icons/clipboard";
import D_columns from "kubai-icons-react/duotone/icons/columns";
import D_panel_right from "kubai-icons-react/duotone/icons/panel-right";
import D_rows from "kubai-icons-react/duotone/icons/rows";
import D_arrow_left_right from "kubai-icons-react/duotone/icons/arrow-left-right";
import D_message_square from "kubai-icons-react/duotone/icons/message-square";
import D_ruler from "kubai-icons-react/duotone/icons/ruler";
import D_pen from "kubai-icons-react/duotone/icons/pen";
import L_group from "kubai-icons-react/line/icons/group";
import L_ungroup from "kubai-icons-react/line/icons/ungroup";
import L_hd from "kubai-icons-react/line/icons/hd";
import L_image_down from "kubai-icons-react/line/icons/image-down";
import L_maximize from "kubai-icons-react/line/icons/maximize";
import L_minimize from "kubai-icons-react/line/icons/minimize";
import D_magnet from "kubai-icons-react/duotone/icons/magnet";
import D_message_square_plus from "kubai-icons-react/duotone/icons/message-square-plus";
import D_text_size from "kubai-icons-react/duotone/icons/text-size";
import D_paint_bucket from "kubai-icons-react/duotone/icons/paint-bucket";
import D_newspaper from "kubai-icons-react/duotone/icons/newspaper";
import L_split from "kubai-icons-react/line/icons/split";
import D_zoom_in from "kubai-icons-react/duotone/icons/zoom-in";
import D_zoom_out from "kubai-icons-react/duotone/icons/zoom-out";
import D_maximize from "kubai-icons-react/duotone/icons/maximize";
import D_minimize from "kubai-icons-react/duotone/icons/minimize";
import D_focus from "kubai-icons-react/duotone/icons/focus";
import D_map from "kubai-icons-react/duotone/icons/map";
import D_history from "kubai-icons-react/duotone/icons/history";
import D_undo from "kubai-icons-react/duotone/icons/undo";
import D_external_link from "kubai-icons-react/duotone/icons/external-link";
import D_rotate_ccw from "kubai-icons-react/duotone/icons/rotate-ccw";
import D_calendar_check from "kubai-icons-react/duotone/icons/calendar-check";
import D_calendar_range from "kubai-icons-react/duotone/icons/calendar-range";
import D_calendar_plus from "kubai-icons-react/duotone/icons/calendar-plus";
import D_calendar_clock from "kubai-icons-react/duotone/icons/calendar-clock";
import D_sunrise from "kubai-icons-react/duotone/icons/sunrise";
import D_folder_search from "kubai-icons-react/duotone/icons/folder-search";
import D_file from "kubai-icons-react/duotone/icons/file";
import D_heading_1 from "kubai-icons-react/duotone/icons/heading-1";
import D_heading from "kubai-icons-react/duotone/icons/heading";
import D_pilcrow from "kubai-icons-react/duotone/icons/pilcrow";
import D_list_ordered from "kubai-icons-react/duotone/icons/list-ordered";
import D_fast_forward from "kubai-icons-react/duotone/icons/fast-forward";
import D_circle_check from "kubai-icons-react/duotone/icons/circle-check";
import D_video from "kubai-icons-react/duotone/icons/video";
import D_timer from "kubai-icons-react/duotone/icons/timer";
import D_timer_off from "kubai-icons-react/duotone/icons/timer-off";
import D_save from "kubai-icons-react/duotone/icons/save";
import L_star from "kubai-icons-react/line/icons/star";

function joinClassNames(...names) {
  return names.filter(Boolean).join(" ");
}

// lucide-only props don't apply: the Kubai stroke width is fixed per set,
// and `fill="none"` is already the svg default.
function withoutLucideProps(props) {
  const rest = { ...props };
  delete rest.strokeWidth;
  delete rest.absoluteStrokeWidth;
  delete rest.fill;
  return rest;
}

function kubai(KubaiComponent, displayName, defaults = {}) {
  const Icon = forwardRef(function AppIcon({ className, ...props }, ref) {
    return (
      <KubaiComponent
        ref={ref}
        trigger="parent"
        variant="line-duo"
        {...defaults}
        {...withoutLucideProps(props)}
        className={joinClassNames("ap-icon", className)}
      />
    );
  });
  Icon.displayName = displayName;
  return Icon;
}

const StarOutline = kubai(L_star, "Star");
const StarFilled = kubai(L_star, "StarSolid", { variant: "fill" });

// lucide's Star took `fill="currentColor"` to show the starred state.
export const Star = forwardRef(function Star({ fill, ...props }, ref) {
  const Icon = fill && fill !== "none" ? StarFilled : StarOutline;
  return <Icon ref={ref} {...props} />;
});

// The home button is the AirPaste logo.
export const Home = forwardRef(function Home({ size = 24, className, ...props }, ref) {
  const rest = withoutLucideProps(props);
  return (
    <img
      ref={ref}
      src={`${import.meta.env.BASE_URL}logo.png`}
      width={size}
      height={size}
      alt=""
      draggable={false}
      className={joinClassNames("ap-logo-icon", className)}
      {...rest}
    />
  );
});

export const HomeGlyph = kubai(D_home, "HomeGlyph");
export const Archive = kubai(D_archive, "Archive");
export const BookOpenText = kubai(D_book_open, "BookOpenText");
export const Calculator = kubai(D_calculator, "Calculator");
export const CalendarDays = kubai(D_calendar_days, "CalendarDays");
export const Check = kubai(L_check, "Check");
export const ChevronDown = kubai(L_chevron_down, "ChevronDown");
export const ChevronRight = kubai(L_chevron_right, "ChevronRight");
export const ChevronLeft = kubai(L_chevron_left, "ChevronLeft");
export const Circle = kubai(L_circle, "Circle");
export const CloudSun = kubai(D_cloud_sun, "CloudSun");
export const Copy = kubai(D_copy, "Copy");
export const Eye = kubai(D_eye, "Eye");
export const FileText = kubai(D_file_text, "FileText");
export const Folder = kubai(D_folder, "Folder");
export const FolderOpen = kubai(D_folder_open, "FolderOpen");
export const FolderPlus = kubai(D_folder_plus, "FolderPlus");
export const Frame = kubai(D_whiteboard, "Frame");
export const Globe = kubai(D_globe, "Globe");
export const Grid2X2 = kubai(D_layout_grid, "Grid2X2");
export const Hash = kubai(D_hash, "Hash");
export const HeartHandshake = kubai(D_heart, "HeartHandshake");
export const Import = kubai(D_download, "Import");
export const LayoutList = kubai(D_layout_list, "LayoutList");
export const Link2 = kubai(D_link, "Link2");
export const List = kubai(D_list, "List");
export const ListChecks = kubai(D_list_checks, "ListChecks");
export const Menu = kubai(D_menu, "Menu");
export const MoreHorizontal = kubai(D_more_horizontal, "MoreHorizontal");
export const NotebookText = kubai(D_notebook, "NotebookText");
export const PenLine = kubai(D_square_pen, "PenLine");
export const Pencil = kubai(D_pencil, "Pencil");
export const Plus = kubai(L_plus, "Plus");
export const RefreshCw = kubai(D_rotate_cw, "RefreshCw");
export const Search = kubai(D_search, "Search");
export const Settings = kubai(D_settings, "Settings");
export const Settings2 = kubai(D_sliders, "Settings2");
export const Share = kubai(D_share, "Share");
export const Sparkles = kubai(D_sparkles, "Sparkles");
export const Table2 = kubai(D_table, "Table2");
export const Target = kubai(D_target, "Target");
export const Timer = kubai(D_hourglass, "Timer");
export const Trash2 = kubai(D_trash, "Trash2");
export const Type = kubai(D_type, "Type");
export const X = kubai(L_x, "X");
export const Minus = kubai(L_minus, "Minus");
export const Square = kubai(L_square, "Square");
export const Info = kubai(D_info, "Info");
export const ErrorIcon = kubai(D_circle_x, "ErrorIcon");
export const Alert = kubai(D_octagon_alert, "Alert");
export const Warning = kubai(D_triangle_alert, "Warning");
export const Sidebar = kubai(D_sidebar, "Sidebar");
export const SidebarOpen = kubai(L_panel_left_open, "SidebarOpen");
export const SidebarClose = kubai(D_panel_left_close, "SidebarClose");
export const Bookmark = kubai(D_bookmark, "Bookmark");
export const Canvas = kubai(D_whiteboard, "Canvas");
export const Clock = kubai(D_clock, "Clock");
export const TileCard = kubai(D_app_window, "TileCard");
export const Notes = kubai(D_notepad, "Notes");
export const Sticker = kubai(D_sticker, "Sticker");
export const StickyNote = kubai(D_sticky_note, "StickyNote");
export const AlignLeft = kubai(D_align_left, "AlignLeft");
export const AlignCenter = kubai(D_align_center, "AlignCenter");
export const AlignRight = kubai(D_align_right, "AlignRight");
export const Fork = kubai(D_git_fork, "Fork");
export const Pointer = kubai(D_cursor, "Pointer");
export const PanHand = kubai(L_hand, "PanHand");
export const Tether = kubai(D_waypoints, "Tether");
export const Bolt = kubai(D_zap, "Bolt");
export const Code = kubai(D_code, "Code");
export const ArrowLeft = kubai(L_arrow_left, "ArrowLeft");
export const Highlighter = kubai(D_highlighter, "Highlighter");
export const Palette = kubai(L_palette, "Palette");
export const CheckboxEmpty = kubai(L_square, "CheckboxEmpty");
export const CodeBlock = kubai(D_terminal, "CodeBlock");
export const Gauge = kubai(D_gauge, "Gauge");
export const Image = kubai(D_image, "Image");
export const Progress = kubai(D_chart_bar_horizontal, "Progress");
export const Play = kubai(D_play, "Play");
export const Pause = kubai(D_pause, "Pause");
export const VolumeOn = kubai(D_volume, "VolumeOn");
export const VolumeOff = kubai(D_volume_x, "VolumeOff");
export const Fullscreen = kubai(D_fullscreen, "Fullscreen");
export const Unlink = kubai(D_unlink, "Unlink");
export const Bug = kubai(D_bug, "Bug");
export const Clipboard = kubai(D_clipboard, "Clipboard");
export const SplitColumns = kubai(D_columns, "SplitColumns");
export const PaneLeft = kubai(D_sidebar, "PaneLeft");
export const PaneRight = kubai(D_panel_right, "PaneRight");
export const SplitRows = kubai(D_rows, "SplitRows");
export const SwapHorizontal = kubai(D_arrow_left_right, "SwapHorizontal");
export const Feedback = kubai(D_message_square, "Feedback");
export const DrawLine = kubai(D_ruler, "DrawLine");
export const InkPen = kubai(D_pen, "InkPen");
export const Group = kubai(L_group, "Group");
export const Ungroup = kubai(L_ungroup, "Ungroup");
// Plain outline arrows (no filled box), for buttons that are only an icon.
export const HdLine = kubai(L_hd, "HdLine");
export const ImageDownLine = kubai(L_image_down, "ImageDownLine");
export const ExpandLine = kubai(L_maximize, "ExpandLine");
export const CollapseLine = kubai(L_minimize, "CollapseLine");
export const Magnet = kubai(D_magnet, "Magnet");
export const NotePlus = kubai(D_message_square_plus, "NotePlus");
export const TextSize = kubai(D_text_size, "TextSize");
export const PaintBucket = kubai(D_paint_bucket, "PaintBucket");
export const Newspaper = kubai(D_newspaper, "Newspaper");
export const Split = kubai(L_split, "Split");
export const ZoomIn = kubai(D_zoom_in, "ZoomIn");
export const ZoomOut = kubai(D_zoom_out, "ZoomOut");
export const Maximize = kubai(D_maximize, "Maximize");
export const Minimize = kubai(D_minimize, "Minimize");
export const Focus = kubai(D_focus, "Focus");
export const Map = kubai(D_map, "Map");
export const History = kubai(D_history, "History");
export const Undo = kubai(D_undo, "Undo");
export const ExternalLink = kubai(D_external_link, "ExternalLink");
export const RotateCcw = kubai(D_rotate_ccw, "RotateCcw");
export const CalendarCheck = kubai(D_calendar_check, "CalendarCheck");
export const CalendarRange = kubai(D_calendar_range, "CalendarRange");
export const CalendarPlus = kubai(D_calendar_plus, "CalendarPlus");
export const CalendarClock = kubai(D_calendar_clock, "CalendarClock");
export const Sunrise = kubai(D_sunrise, "Sunrise");
export const Columns = kubai(D_columns, "Columns");
export const Rows = kubai(D_rows, "Rows");
export const FolderSearch = kubai(D_folder_search, "FolderSearch");
export const FileIcon = kubai(D_file, "FileIcon");
export const Heading1 = kubai(D_heading_1, "Heading1");
export const Heading = kubai(D_heading, "Heading");
export const Pilcrow = kubai(D_pilcrow, "Pilcrow");
export const ListOrdered = kubai(D_list_ordered, "ListOrdered");
export const FastForward = kubai(D_fast_forward, "FastForward");
export const CircleCheck = kubai(D_circle_check, "CircleCheck");
export const Video = kubai(D_video, "Video");
export const Timer2 = kubai(D_timer, "Timer2");
export const TimerOff = kubai(D_timer_off, "TimerOff");
export const Save = kubai(D_save, "Save");

export const WrapText = kubai(D_wrap_text, "WrapText");
export const FileCode = kubai(D_file_code, "FileCode");
export const Vault = kubai(D_vault, "Vault");
export const SquareStack = kubai(D_layers, "SquareStack");
export const Abacus = kubai(D_abacus, "Abacus");
export const Library = kubai(D_library, "Library");
export const Tag = kubai(D_tag, "Tag");
// Kubai has no brand marks: GitHub's own mark (Octicons mark-github, MIT).
export const GitHubMark = forwardRef(function GitHubMark({ size = 24, color, className, style, ...props }, ref) {
  const rest = withoutLucideProps(props);
  return (
    <svg
      ref={ref}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 16 16"
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden={rest["aria-label"] ? undefined : true}
      className={joinClassNames("ap-icon", className)}
      style={color ? { color, ...style } : style}
      {...rest}
    >
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
});

// Page and canvas-folder icons (lib/pageIcons.js).
export const Car = kubai(D_car, "Car");
export const TennisBall = kubai(D_tennis_ball, "TennisBall");
export const Basketball = kubai(D_basketball, "Basketball");
export const SoccerBall = kubai(D_soccer_ball, "SoccerBall");
export const Dumbbell = kubai(D_dumbbell, "Dumbbell");
export const Briefcase = kubai(D_briefcase, "Briefcase");
export const GraduationCap = kubai(D_graduation_cap, "GraduationCap");
export const Lightbulb = kubai(D_lightbulb, "Lightbulb");
export const Rocket = kubai(D_rocket, "Rocket");
export const Cpu = kubai(D_cpu, "Cpu");
export const Camera = kubai(D_camera, "Camera");
export const Film = kubai(D_film, "Film");
export const Music = kubai(D_music, "Music");
export const Mic = kubai(D_mic, "Mic");
export const Gamepad = kubai(D_gamepad, "Gamepad");
export const Plane = kubai(D_plane, "Plane");
export const ShoppingBag = kubai(D_shopping_bag, "ShoppingBag");
export const Gift = kubai(D_gift, "Gift");
export const Trophy = kubai(D_trophy, "Trophy");
export const Coffee = kubai(D_coffee, "Coffee");
export const Pizza = kubai(D_pizza, "Pizza");
export const Leaf = kubai(D_leaf, "Leaf");
export const Tree = kubai(D_tree, "Tree");
export const Paw = kubai(D_paw, "Paw");
export const Flame = kubai(D_flame, "Flame");
