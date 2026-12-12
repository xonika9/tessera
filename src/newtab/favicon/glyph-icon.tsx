import {
  BookOpen,
  Briefcase,
  Calendar,
  Camera,
  Cloud,
  Code,
  Cpu,
  Database,
  Film,
  Gamepad2,
  Globe,
  HardDrive,
  Heart,
  House,
  Lock,
  type LucideIcon,
  Mail,
  MessageCircle,
  Monitor,
  Music,
  Printer,
  Router,
  Server,
  Settings,
  Shield,
  ShoppingCart,
  Star,
  Terminal,
  Wallet,
  Wifi,
} from "lucide-react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { hexToRgb, readableTextColor } from "#app/shared/color";

/** Lucide icons offered for custom tiles, aimed at self-hosted and local services. */
export const GLYPH_ICONS: Record<string, LucideIcon> = {
  house: House,
  server: Server,
  settings: Settings,
  wallet: Wallet,
  router: Router,
  wifi: Wifi,
  database: Database,
  "hard-drive": HardDrive,
  cpu: Cpu,
  monitor: Monitor,
  terminal: Terminal,
  code: Code,
  cloud: Cloud,
  shield: Shield,
  lock: Lock,
  globe: Globe,
  printer: Printer,
  camera: Camera,
  film: Film,
  music: Music,
  "gamepad-2": Gamepad2,
  "book-open": BookOpen,
  briefcase: Briefcase,
  calendar: Calendar,
  mail: Mail,
  "message-circle": MessageCircle,
  "shopping-cart": ShoppingCart,
  heart: Heart,
  star: Star,
};

/** Tile colors offered as swatches (any other color comes from the color input). */
export const GLYPH_COLORS = [
  "#1f2937",
  "#475569",
  "#2563eb",
  "#0891b2",
  "#0d9488",
  "#16a34a",
  "#ca8a04",
  "#ea580c",
  "#dc2626",
  "#db2777",
  "#7c3aed",
  "#f8fafc",
];

export type Glyph =
  | { kind: "icon"; name: string }
  | { kind: "emoji"; value: string }
  | { kind: "letter"; value: string };

const SIZE = 192;

/** Markup of a Lucide icon, rendered once into a detached node. */
function iconSvg(Icon: LucideIcon, color: string): string {
  const host = document.createElement("div");
  const root = createRoot(host);
  flushSync(() => root.render(<Icon color={color} size={SIZE} strokeWidth={1.75} />));
  const markup = host.innerHTML;
  root.unmount();
  return markup.includes("xmlns")
    ? markup
    : markup.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
}

async function drawSvg(ctx: CanvasRenderingContext2D, svg: string, box: number) {
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const offset = (SIZE - box) / 2;
  ctx.drawImage(img, offset, offset, box, box);
}

/**
 * Square tile image: `color` background with a centered Lucide icon, emoji, or letter.
 * Stored like an uploaded custom icon, so the tile shape still comes from the theme.
 */
export async function renderGlyphIcon(color: string, glyph: Glyph): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas unavailable");
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, SIZE, SIZE);
  const ink = hexToRgb(color) ? readableTextColor(color) : "#ffffff";

  if (glyph.kind === "icon") {
    const Icon = GLYPH_ICONS[glyph.name];
    if (Icon) await drawSvg(ctx, iconSvg(Icon, ink), SIZE * 0.5);
  } else {
    const emoji = glyph.kind === "emoji";
    ctx.fillStyle = ink;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = emoji
      ? `${SIZE * 0.5}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`
      : `600 ${SIZE * 0.46}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    // Emoji glyphs sit slightly high in most fonts; nudge them to the optical center.
    ctx.fillText(glyph.value, SIZE / 2, SIZE / 2 + (emoji ? SIZE * 0.03 : SIZE * 0.02));
  }

  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("encode failed"))),
      "image/png",
    ),
  );
}
