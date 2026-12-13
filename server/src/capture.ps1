# Long-running screen capture worker, driven by server/src/screen.js.
#
# Reads one command per line on stdin:  "frame <maxWidth> <quality>"  or  "quit".
# For each frame it writes a 20-byte little-endian header followed by the JPEG bytes:
#   int32 jpegLength | int32 screenWidth | int32 screenHeight | int32 cursorX | int32 cursorY
# jpegLength is 0 when the screen can't be captured (locked PC, UAC prompt).
# Keeping one process alive avoids PowerShell's ~1s startup cost on every frame.

param(
  [int]$DefaultMaxWidth = 1280,
  [int]$DefaultQuality = 55
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class RemoteNative {
  [StructLayout(LayoutKind.Sequential)]
  public struct POINT { public int X; public int Y; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT point);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int index);
}
'@

# Physical pixels, so a 150%-scaled display is captured whole and matches the input coordinates.
[void][RemoteNative]::SetProcessDPIAware()

$jpegCodec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$pixelFormat = [System.Drawing.Imaging.PixelFormat]::Format24bppRgb
$writer = New-Object System.IO.BinaryWriter([Console]::OpenStandardOutput())
$reader = [Console]::In

function Write-Frame([byte[]]$bytes, [int]$width, [int]$height, [int]$cursorX, [int]$cursorY) {
  $writer.Write([int]$bytes.Length)
  $writer.Write([int]$width)
  $writer.Write([int]$height)
  $writer.Write([int]$cursorX)
  $writer.Write([int]$cursorY)
  if ($bytes.Length -gt 0) { $writer.Write($bytes) }
  $writer.Flush()
}

while ($true) {
  $line = $reader.ReadLine()
  if ($null -eq $line -or $line -eq 'quit') { break }

  $parts = $line.Split(' ')
  $maxWidth = if ($parts.Length -gt 1) { [int]$parts[1] } else { $DefaultMaxWidth }
  $quality = if ($parts.Length -gt 2) { [int]$parts[2] } else { $DefaultQuality }

  $width = [RemoteNative]::GetSystemMetrics(0)
  $height = [RemoteNative]::GetSystemMetrics(1)
  $cursor = New-Object RemoteNative+POINT
  [void][RemoteNative]::GetCursorPos([ref]$cursor)

  $shot = $null
  $frame = $null
  try {
    $shot = New-Object System.Drawing.Bitmap($width, $height, $pixelFormat)
    $graphics = [System.Drawing.Graphics]::FromImage($shot)
    try { $graphics.CopyFromScreen(0, 0, 0, 0, $shot.Size) } finally { $graphics.Dispose() }

    $frame = $shot
    if ($width -gt $maxWidth) {
      $targetHeight = [int][Math]::Round($height * $maxWidth / $width)
      $frame = New-Object System.Drawing.Bitmap($maxWidth, $targetHeight, $pixelFormat)
      $scaler = [System.Drawing.Graphics]::FromImage($frame)
      try {
        $scaler.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::Bilinear
        $scaler.DrawImage($shot, 0, 0, $maxWidth, $targetHeight)
      } finally { $scaler.Dispose() }
    }

    $encoderParams = New-Object System.Drawing.Imaging.EncoderParameters(1)
    $encoderParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]$quality)
    $stream = New-Object System.IO.MemoryStream
    $frame.Save($stream, $jpegCodec, $encoderParams)
    Write-Frame $stream.ToArray() $width $height $cursor.X $cursor.Y
    $stream.Dispose()
  } catch {
    [Console]::Error.WriteLine("capture failed: $($_.Exception.Message)")
    Write-Frame ([byte[]]@()) $width $height $cursor.X $cursor.Y
  } finally {
    if ($null -ne $frame -and $frame -ne $shot) { $frame.Dispose() }
    if ($null -ne $shot) { $shot.Dispose() }
  }
}
