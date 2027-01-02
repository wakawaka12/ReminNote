/**
 * 桌宠皮肤素材归一化脚本（零原生依赖，Windows 下复用 System.Drawing）。
 *
 * 用法：
 *   node scripts/normalize-pet-assets.mjs          # 从旧仓库 dafeiyu/Assets/Sprite 归一化并写入 resources/pets/dafeiyu
 *   node scripts/normalize-pet-assets.mjs --check  # 仅校验 resources/pets/* 下所有皮肤包尺寸、manifest 与体积上限 (<= 3 MB)
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = resolve(__dirname, '..')
const PETS_DIR = join(ROOT_DIR, 'resources', 'pets')
const DEFAULT_SRC_DIR = resolve(ROOT_DIR, '..', '桌宠', 'dafeiyu', 'Assets', 'Sprite')
const TARGET_SIZE = 256
const MAX_SKIN_BYTES = 3 * 1024 * 1024 // 单款内置皮肤硬上限 3 MB

function getDirSizeBytes(dir) {
  let total = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) total += getDirSizeBytes(full)
    else total += statSync(full).size
  }
  return total
}

function readPngSize(filePath) {
  const buf = readFileSync(filePath)
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) {
    throw new Error(`不是有效的 PNG 文件: ${filePath}`)
  }
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
}

function checkAllSkins() {
  if (!existsSync(PETS_DIR)) {
    throw new Error(`内置皮肤目录不存在: ${PETS_DIR}`)
  }
  const skinDirs = readdirSync(PETS_DIR, { withFileTypes: true }).filter((d) => d.isDirectory())
  if (skinDirs.length === 0) {
    throw new Error('未找到任何内置皮肤包')
  }
  let ok = true
  for (const d of skinDirs) {
    const skinDir = join(PETS_DIR, d.name)
    const manifestPath = join(skinDir, 'manifest.json')
    if (!existsSync(manifestPath)) {
      console.error(`[FAIL] ${d.name}: 缺少 manifest.json`)
      ok = false
      continue
    }
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    const sizeBytes = getDirSizeBytes(skinDir)
    const sizeMb = (sizeBytes / (1024 * 1024)).toFixed(2)
    console.log(`\n[SKIN] ${manifest.id} (${manifest.name}) — ${sizeMb} MB`)
    if (sizeBytes > MAX_SKIN_BYTES) {
      console.error(`  [FAIL] 体积超限: ${sizeMb} MB > 3.00 MB`)
      ok = false
    }
    if (!manifest.states?.idle) {
      console.error('  [FAIL] 缺少必填状态 states.idle')
      ok = false
    }
    const seen = new Set()
    for (const [pose, asset] of Object.entries(manifest.states ?? {})) {
      if (!asset || typeof asset.file !== 'string') continue
      const fp = join(skinDir, asset.file)
      if (!existsSync(fp)) {
        console.error(`  [FAIL] ${pose}: 文件不存在 ${asset.file}`)
        ok = false
        continue
      }
      if (seen.has(asset.file)) continue
      seen.add(asset.file)
      const stat = statSync(fp)
      if (asset.file.toLowerCase().endsWith('.png')) {
        const { width, height } = readPngSize(fp)
        const expectedW = asset.type === 'sheet' && asset.frames ? TARGET_SIZE * asset.frames : TARGET_SIZE
        const dimOk = height === TARGET_SIZE && width === expectedW
        console.log(
          `  ${dimOk ? '[OK]' : '[WARN]'} ${asset.file}: ${width}x${height} (${(stat.size / 1024).toFixed(1)} KB)`
        )
        if (!dimOk) {
          console.error(`    预期尺寸 ${expectedW}x${TARGET_SIZE}`)
          ok = false
        }
      } else {
        console.log(`  [OK] ${asset.file}: ${(stat.size / 1024).toFixed(1)} KB`)
      }
    }
    const dialoguePath = join(skinDir, 'dialogue.json')
    if (existsSync(dialoguePath)) {
      JSON.parse(readFileSync(dialoguePath, 'utf8'))
      console.log('  [OK] dialogue.json 校验通过')
    } else {
      console.warn('  [WARN] 缺少 dialogue.json')
    }
  }
  if (!ok) process.exit(1)
  console.log('\n全部皮肤包归一化校验通过！')
}

function normalizeDafeiyu(srcDir, outDir) {
  if (!existsSync(srcDir)) {
    throw new Error(`源素材目录不存在: ${srcDir}`)
  }
  mkdirSync(outDir, { recursive: true })

  // 使用 PowerShell + System.Drawing 做无依赖高质量双三次缩放与透明边框裁剪
  const psScript = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;

public static class SpriteNormalizer {
    private const int CanvasSize = 256;
    private const int BottomPad = 6;
    private const int SidePad = 2;
    private const float MaxHeightRatio = 0.86f;
    private const float MaxWidthRatio = 0.88f;

    public static void KeepMainComponent(Bitmap bmp) {
        int w = bmp.Width, h = bmp.Height;
        var labels = new int[w * h];
        var sizes = new List<int> { 0 };
        var queue = new Queue<int>();
        int nextLabel = 1;
        int maxSize = 0;

        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                int idx = y * w + x;
                if (labels[idx] != 0 || bmp.GetPixel(x, y).A <= 14) continue;
                int count = 0;
                labels[idx] = nextLabel;
                queue.Enqueue(idx);
                while (queue.Count > 0) {
                    int cur = queue.Dequeue();
                    count++;
                    int cx = cur % w, cy = cur / w;
                    if (cx > 0) { int n = cur - 1; if (labels[n] == 0 && bmp.GetPixel(cx - 1, cy).A > 14) { labels[n] = nextLabel; queue.Enqueue(n); } }
                    if (cx + 1 < w) { int n = cur + 1; if (labels[n] == 0 && bmp.GetPixel(cx + 1, cy).A > 14) { labels[n] = nextLabel; queue.Enqueue(n); } }
                    if (cy > 0) { int n = cur - w; if (labels[n] == 0 && bmp.GetPixel(cx, cy - 1).A > 14) { labels[n] = nextLabel; queue.Enqueue(n); } }
                    if (cy + 1 < h) { int n = cur + w; if (labels[n] == 0 && bmp.GetPixel(cx, cy + 1).A > 14) { labels[n] = nextLabel; queue.Enqueue(n); } }
                }
                sizes.Add(count);
                if (count > maxSize) maxSize = count;
                nextLabel++;
            }
        }
        if (maxSize == 0) return;
        // 自动剔除原精灵表切分残留的边缘碎发/尾鳍杂块（阈值 30% 保留完整主体）
        int threshold = Math.Max(1, (int)(maxSize * 0.30f));
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                int lb = labels[y * w + x];
                if (lb > 0 && sizes[lb] < threshold) {
                    bmp.SetPixel(x, y, Color.Transparent);
                }
            }
        }
    }

    public static Rectangle FindContentBounds(Bitmap bmp, int xStart, int width) {
        int h = bmp.Height;
        int minX = width, minY = h, maxX = -1, maxY = -1;
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < width; x++) {
                Color c = bmp.GetPixel(xStart + x, y);
                if (c.A > 14) {
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
            }
        }
        if (maxX < 0) return Rectangle.Empty;
        return new Rectangle(xStart + minX, minY, maxX - minX + 1, maxY - minY + 1);
    }

    private static Bitmap DrawNormalizedFrame(Bitmap src, Rectangle crop, string align) {
        var canvas = new Bitmap(CanvasSize, CanvasSize, PixelFormat.Format32bppArgb);
        using (var g = Graphics.FromImage(canvas)) {
            g.Clear(Color.Transparent);
            if (crop.IsEmpty) return canvas;

            g.CompositingQuality = CompositingQuality.HighQuality;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.SmoothingMode = SmoothingMode.HighQuality;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;

            float maxW = align == "center" ? CanvasSize * MaxWidthRatio : CanvasSize * 0.90f;
            float maxH = CanvasSize * MaxHeightRatio;
            float scale = Math.Min(maxW / crop.Width, maxH / crop.Height);
            int dw = Math.Max(1, (int)Math.Round(crop.Width * scale));
            int dh = Math.Max(1, (int)Math.Round(crop.Height * scale));

            int dx;
            if (align == "left") dx = SidePad;
            else if (align == "right") dx = CanvasSize - dw - SidePad;
            else dx = (CanvasSize - dw) / 2;

            int dy = CanvasSize - dh - BottomPad;
            if (dy < 4) dy = 4;

            using (var attrs = new ImageAttributes()) {
                attrs.SetWrapMode(WrapMode.TileFlipXY);
                g.DrawImage(src, new Rectangle(dx, dy, dw, dh), crop.X, crop.Y, crop.Width, crop.Height, GraphicsUnit.Pixel, attrs);
            }
        }
        return canvas;
    }

    public static void NormalizeSingle(string srcPath, string dstPath, string align, bool cleanIslands) {
        using (var src = new Bitmap(srcPath)) {
            if (cleanIslands) KeepMainComponent(src);
            var crop = FindContentBounds(src, 0, src.Width);
            using (var outBmp = DrawNormalizedFrame(src, crop, align)) {
                outBmp.Save(dstPath, ImageFormat.Png);
            }
        }
    }

    public static void NormalizeSheet(string srcPath, string dstPath, int cols) {
        using (var src = new Bitmap(srcPath)) {
            int frameW = src.Width / cols;
            // 计算所有帧统一的包围盒高度基准，防止跑步时角色大小忽大忽小
            int maxCropW = 1, maxCropH = 1;
            var crops = new Rectangle[cols];
            for (int i = 0; i < cols; i++) {
                var c = FindContentBounds(src, i * frameW, frameW);
                crops[i] = c;
                if (!c.IsEmpty) {
                    if (c.Width > maxCropW) maxCropW = c.Width;
                    if (c.Height > maxCropH) maxCropH = c.Height;
                }
            }
            float scale = Math.Min((CanvasSize * MaxWidthRatio) / maxCropW, (CanvasSize * MaxHeightRatio) / maxCropH);

            using (var sheet = new Bitmap(CanvasSize * cols, CanvasSize, PixelFormat.Format32bppArgb)) {
                using (var g = Graphics.FromImage(sheet)) {
                    g.Clear(Color.Transparent);
                    g.CompositingQuality = CompositingQuality.HighQuality;
                    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    g.SmoothingMode = SmoothingMode.HighQuality;
                    g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                    using (var attrs = new ImageAttributes()) {
                        attrs.SetWrapMode(WrapMode.TileFlipXY);
                        for (int i = 0; i < cols; i++) {
                            var c = crops[i];
                            if (c.IsEmpty) continue;
                            int dw = Math.Max(1, (int)Math.Round(c.Width * scale));
                            int dh = Math.Max(1, (int)Math.Round(c.Height * scale));
                            int dx = i * CanvasSize + (CanvasSize - dw) / 2;
                            int dy = CanvasSize - dh - BottomPad;
                            if (dy < 4) dy = 4;
                            g.DrawImage(src, new Rectangle(dx, dy, dw, dh), c.X, c.Y, c.Width, c.Height, GraphicsUnit.Pixel, attrs);
                        }
                    }
                }
                sheet.Save(dstPath, ImageFormat.Png);
            }
        }
    }
}
"@

$srcDir = $env:NORM_SRC
$outDir = $env:NORM_OUT

$singles = @(
  @{ src = 'pet_idle.png';         dst = 'idle.png';       align = 'center'; clean = $false },
  @{ src = 'pet_idle_blink.png';   dst = 'blink.png';      align = 'center'; clean = $false },
  @{ src = 'pet_alert.png';        dst = 'alert.png';      align = 'center'; clean = $false },
  @{ src = 'pet_eat.png';          dst = 'eat.png';        align = 'center'; clean = $false },
  @{ src = 'pet_sleep.png';        dst = 'sleep.png';      align = 'center'; clean = $false },
  @{ src = 'pet_tap.png';          dst = 'poke_body.png';  align = 'center'; clean = $false }
)

foreach ($item in $singles) {
  $sp = Join-Path $srcDir $item.src
  $dp = Join-Path $outDir $item.dst
  if (-not (Test-Path $sp)) { throw "Missing source sprite: $sp" }
  [SpriteNormalizer]::NormalizeSingle($sp, $dp, $item.align, $item.clean)
  Write-Output "OK $($item.dst)"
}
`
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
    stdio: 'inherit',
    env: { ...process.env, NORM_SRC: srcDir, NORM_OUT: outDir }
  })
}

const isCheckOnly = process.argv.includes('--check')
if (!isCheckOnly) {
  const srcArg = process.argv.find((a) => a.startsWith('--src='))?.slice(6) ?? DEFAULT_SRC_DIR
  normalizeDafeiyu(srcArg, join(PETS_DIR, 'dafeiyu'))
}
checkAllSkins()
