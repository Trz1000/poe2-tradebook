<script lang="ts" module>
  import {
    Anvil,
    Archive,
    ArchiveRestore,
    Bookmark,
    BookOpen,
    Check,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    ChevronUp,
    ChevronsDown,
    ChevronsDownUp,
    ChevronsUp,
    ChevronsUpDown,
    Copy,
    Database,
    Download,
    ExternalLink,
    Folder,
    FolderPlus,
    GripVertical,
    Hammer,
    HardDriveDownload,
    HelpCircle,
    Info,
    Link,
    MoreHorizontal,
    Pencil,
    Pin,
    PinOff,
    Plus,
    RefreshCw,
    RotateCcw,
    Search,
    Settings,
    Settings2,
    SlidersHorizontal,
    Sparkles,
    Trash2,
    TriangleAlert,
    Undo2,
    Upload,
    X
  } from "lucide-static";

  export const ICON_MAP = {
    anvil: Anvil,
    archive: Archive,
    "archive-restore": ArchiveRestore,
    bookmark: Bookmark,
    "book-open": BookOpen,
    check: Check,
    "chevron-down": ChevronDown,
    "chevron-left": ChevronLeft,
    "chevron-right": ChevronRight,
    "chevron-up": ChevronUp,
    "chevrons-down": ChevronsDown,
    "chevrons-down-up": ChevronsDownUp,
    "chevrons-up": ChevronsUp,
    "chevrons-up-down": ChevronsUpDown,
    copy: Copy,
    database: Database,
    download: Download,
    "external-link": ExternalLink,
    folder: Folder,
    "folder-plus": FolderPlus,
    "grip-vertical": GripVertical,
    hammer: Hammer,
    "hard-drive-download": HardDriveDownload,
    "help-circle": HelpCircle,
    info: Info,
    link: Link,
    "more-horizontal": MoreHorizontal,
    pencil: Pencil,
    pin: Pin,
    "pin-off": PinOff,
    plus: Plus,
    "refresh-cw": RefreshCw,
    "rotate-ccw": RotateCcw,
    search: Search,
    settings: Settings,
    "settings-2": Settings2,
    "sliders-horizontal": SlidersHorizontal,
    sparkles: Sparkles,
    "trash-2": Trash2,
    "triangle-alert": TriangleAlert,
    "undo-2": Undo2,
    upload: Upload,
    x: X
  } as const;

  export type IconName = keyof typeof ICON_MAP;
</script>

<script lang="ts">
  interface Props {
    name: IconName;
    size?: number;
    strokeWidth?: number;
    className?: string;
  }

  let { name, size = 14, strokeWidth = 1.75, className = "" }: Props = $props();

  let svgHtml = $derived.by(() => {
    const raw = ICON_MAP[name] ?? "";
    if (!raw) return "";
    return raw
      .replace(/width="[^"]*"/, `width="${size}"`)
      .replace(/height="[^"]*"/, `height="${size}"`)
      .replace(/stroke-width="[^"]*"/, `stroke-width="${strokeWidth}"`);
  });
</script>

<span
  class="el-svg-icon {className}"
  style="width: {size}px; height: {size}px;"
  aria-hidden="true"
>
  <!-- eslint-disable-next-line svelte/no-at-html-tags -->
  {@html svgHtml}
</span>

<style>
  .el-svg-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    line-height: 0;
    pointer-events: none;
  }
  .el-svg-icon :global(svg) {
    display: block;
    width: 100%;
    height: 100%;
  }
</style>
