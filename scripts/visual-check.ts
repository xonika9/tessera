import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { Page } from "@playwright/test";
import { launchExtension, setMockConfig, waitForTiles } from "../tests/helpers";

const outDir = resolve(import.meta.dirname, "../.artifacts");

/** Generates a gradient wallpaper in-page and stores it where the app reads uploaded files. */
async function seedWallpaper(page: Page) {
  await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1440;
    canvas.height = 900;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2d context");
    const gradient = ctx.createLinearGradient(0, 0, 1440, 900);
    gradient.addColorStop(0, "#f2b36b");
    gradient.addColorStop(0.5, "#e0607e");
    gradient.addColorStop(1, "#4b3f8f");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 1440, 900);
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = `rgba(255, 255, 255, ${0.04 + (i % 4) * 0.02})`;
      ctx.beginPath();
      ctx.arc((i * 211) % 1440, (i * 137) % 900, 60 + ((i * 47) % 180), 0, Math.PI * 2);
      ctx.fill();
    }
    const blob = await new Promise<Blob>((done, fail) =>
      canvas.toBlob((b) => (b ? done(b) : fail(new Error("toBlob failed"))), "image/png"),
    );
    await new Promise<void>((done, fail) => {
      const request = indexedDB.open("tessera", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("kv");
      request.onerror = () => fail(request.error);
      request.onsuccess = () => {
        const tx = request.result.transaction("kv", "readwrite");
        tx.objectStore("kv").put(blob, "wallpaper");
        tx.oncomplete = () => done();
        tx.onerror = () => fail(tx.error);
      };
    });
  });
}

async function main() {
  mkdirSync(outDir, { recursive: true });
  const { context, extensionId } = await launchExtension();
  const saved: string[] = [];
  const shoot = async (page: Page, name: string) => {
    const path = resolve(outDir, name);
    // Park the pointer on an empty area so no tile keeps its hover background.
    await page.mouse.move((page.viewportSize()?.width ?? 16) - 8, 64);
    await page.screenshot({ path, animations: "disabled" });
    saved.push(path);
  };

  try {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/newtab.html?mock=1`);
    await waitForTiles(page);

    // 1. Default config: Default Dark theme, medium icons, 3x3 previews, dock bound to Other Bookmarks.
    await shoot(page, "newtab.png");

    // 2. Nested subfolder with breadcrumbs (Bookmarks Bar › Development › Frontend).
    const main = page.getByTestId("main");
    await main.getByRole("button", { name: "Development" }).click();
    await waitForTiles(page);
    await shoot(page, "newtab-subfolder-development.png");
    await main.getByRole("button", { name: "Frontend" }).click();
    await waitForTiles(page);
    await shoot(page, "newtab-subfolder.png");

    // 3. Dock focus: light theme, small icons, 2x2 previews, custom dock color, dock folder = News.
    await setMockConfig(page, {
      icons: { size: "small", folderGrid: "2x2", folderBackgroundColor: "#e8eaed" },
      dock: {
        folderId: "1-14",
        backgroundSource: "color",
        backgroundColor: "#3367d6",
        backgroundOpacity: 0.14,
      },
      theme: { id: "default-white" },
    });
    await shoot(page, "newtab-dock.png");

    // 4. Large icons, plain folder icons, uploaded wallpaper + multiply filter, 6 columns.
    await seedWallpaper(page);
    await setMockConfig(page, {
      layout: { maxColumns: 6, columnGap: 40, rowGap: 20 },
      icons: { size: "large", previewFolderContents: false },
      theme: {
        id: "sunset",
        backgroundSource: "file",
        backgroundFileName: "visual-check.png",
        filterActive: true,
        filterColor: "#1a1030",
        filterOpacity: 0.35,
        filterBlendMode: "multiply",
      },
    });
    await shoot(page, "newtab-wallpaper.png");

    // 5. Colorful built-in theme with rounded radius and translucent dark previews.
    await setMockConfig(page, {
      icons: { folderBackgroundColor: "#0b1a2a", folderBackgroundOpacity: 0.35 },
      theme: { id: "midnight" },
    });
    await shoot(page, "newtab-midnight.png");

    const popup = await context.newPage();
    await popup.setViewportSize({ width: 260, height: 220 });
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await shoot(popup, "popup.png");

    console.log(`Saved screenshots:\n${saved.map((p) => `  ${p}`).join("\n")}`);
  } finally {
    await context.close();
  }
}

await main();
