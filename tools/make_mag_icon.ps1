param(
    [Parameter(Mandatory = $true)][string]$Name,
    [string]$Color = '#F0B450',
    [int]$Capacity = 5,
    [ValidateSet('std', 'ext')][string]$Style = 'std',
    [string]$OutDir = ''
)

# Generates a 32x32 magazine item icon (Item_<Name>.png):
#   - border/band/pips use the caliber color;
#   - pips at the bottom show the magazine capacity (1..8);
#   - Style=ext draws a thicker border, lighter body and an extra marker.
# Usage (from repo root):
#   powershell -ExecutionPolicy Bypass -File tools/make_mag_icon.ps1 -Name IgstrelMagPistolExt -Color '#F0B450' -Capacity 8 -Style ext

Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($OutDir)) {
    $OutDir = Join-Path $root 'Contents\mods\NizshiyIgstrel\common\media\textures'
}
if (-not (Test-Path $OutDir)) {
    New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
}

$code = @'
using System;
using System.Drawing;
using System.Drawing.Imaging;

public static class MagIconGen {
    static Color Hex(string hex, int a = 255) {
        Color c = ColorTranslator.FromHtml(hex);
        return Color.FromArgb(a, c.R, c.G, c.B);
    }
    static Color Lighten(string hex, double factor) {
        Color c = ColorTranslator.FromHtml(hex);
        int r = Math.Min(255, (int)(c.R + (255 - c.R) * factor));
        int g = Math.Min(255, (int)(c.G + (255 - c.G) * factor));
        int b = Math.Min(255, (int)(c.B + (255 - c.B) * factor));
        return Color.FromArgb(255, r, g, b);
    }
    static void Fill(Graphics g, Color col, int x, int y, int w, int h) {
        using (var b = new SolidBrush(col)) g.FillRectangle(b, x, y, w, h);
    }
    public static void Make(string path, string color, int capacity, bool ext) {
        Color accent = Hex(color);
        Color accentBright = Lighten(color, 0.45);
        Color bg = Hex(ext ? "#232B3A" : "#1B2230");
        Color body = Hex(ext ? "#44556C" : "#38465A");
        Color bodyDark = Hex("#2A3646");
        Color edge = Hex("#8FA3BA");

        using (var bmp = new Bitmap(32, 32, PixelFormat.Format32bppArgb))
        using (var g = Graphics.FromImage(bmp)) {
            g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.None;
            g.PixelOffsetMode = System.Drawing.Drawing2D.PixelOffsetMode.Half;

            Fill(g, bg, 0, 0, 32, 32);
            Fill(g, accent, 0, 0, 32, 1); Fill(g, accent, 0, 31, 32, 1);
            Fill(g, accent, 0, 0, 1, 32); Fill(g, accent, 31, 0, 1, 32);
            if (ext) {
                Fill(g, accent, 1, 1, 30, 1); Fill(g, accent, 1, 30, 30, 1);
                Fill(g, accent, 1, 1, 1, 30); Fill(g, accent, 30, 1, 1, 30);
            }

            Point[] pts;
            if (ext) {
                pts = new Point[] {
                    new Point(8, 5), new Point(22, 7), new Point(21, 21), new Point(9, 19)
                };
            } else {
                pts = new Point[] {
                    new Point(10, 5), new Point(21, 7), new Point(20, 21), new Point(11, 19)
                };
            }
            using (var bb = new SolidBrush(body)) g.FillPolygon(bb, pts);
            using (var pen = new Pen(edge, 1f)) g.DrawPolygon(pen, pts);

            // rib lines
            Fill(g, bodyDark, 12, 9, 8, 1);
            Fill(g, bodyDark, 12, 12, 8, 1);

            // caliber accent band
            Fill(g, accent, 11, 14, 10, 2);
            Fill(g, accentBright, 12, 14, 3, 1);
            if (ext) Fill(g, accent, 11, 17, 10, 1);

            // baseplate
            Fill(g, accent, 10, 20, 10, 2);
            Fill(g, accentBright, 11, 20, 3, 1);

            // top cartridge tip
            Fill(g, Hex("#D9B25A"), 14, 3, 4, 2);
            Fill(g, Hex("#F3E0A0"), 15, 3, 2, 1);

            // extra marker for extended magazines
            if (ext) {
                Fill(g, accentBright, 24, 4, 1, 4);
                Fill(g, accentBright, 26, 4, 1, 4);
                Fill(g, accent, 24, 6, 3, 1);
            }

            // capacity pips along the bottom (1..8)
            int pips = Math.Max(1, Math.Min(8, capacity));
            int pipWidth = pips * 3 - 1;
            int startX = (32 - pipWidth) / 2;
            for (int i = 0; i < pips; i++) {
                int x = startX + i * 3;
                Fill(g, accent, x, 25, 2, 3);
                Fill(g, accentBright, x, 25, 2, 1);
            }

            bmp.Save(path, ImageFormat.Png);
        }
    }
}
'@
Add-Type -TypeDefinition $code -ReferencedAssemblies 'System.Drawing'

$safeName = $Name
if ($safeName.StartsWith('Item_')) { $safeName = $safeName.Substring(5) }
$path = Join-Path $OutDir ('Item_' + $safeName + '.png')
[MagIconGen]::Make($path, $Color, $Capacity, ($Style -eq 'ext'))
Write-Output ('created ' + $path)
