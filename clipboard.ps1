param([int]$ParentId)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
Add-Type -Namespace DuoPaint -Name Clipboard -MemberDefinition @"
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern uint GetClipboardSequenceNumber();
[System.Runtime.InteropServices.DllImport("user32.dll")]
static extern uint RegisterClipboardFormat(string format);
[System.Runtime.InteropServices.DllImport("user32.dll")]
static extern bool IsClipboardFormatAvailable(uint format);
[System.Runtime.InteropServices.DllImport("user32.dll")]
static extern bool OpenClipboard(IntPtr owner);
[System.Runtime.InteropServices.DllImport("user32.dll")]
static extern bool CloseClipboard();
[System.Runtime.InteropServices.DllImport("user32.dll")]
static extern IntPtr GetClipboardData(uint format);
[System.Runtime.InteropServices.DllImport("kernel32.dll")]
static extern UIntPtr GlobalSize(IntPtr data);
[System.Runtime.InteropServices.DllImport("kernel32.dll")]
static extern IntPtr GlobalLock(IntPtr data);
[System.Runtime.InteropServices.DllImport("kernel32.dll")]
static extern bool GlobalUnlock(IntPtr data);
static readonly uint Png = RegisterClipboardFormat("PNG");

// Read the registered PNG as raw bytes. Do not deserialize custom clipboard objects.
public static string ReadPng() {
    if (!IsClipboardFormatAvailable(Png)) return null;
    if (!OpenClipboard(IntPtr.Zero)) throw new InvalidOperationException();
    try {
        IntPtr data = GetClipboardData(Png);
        ulong size = GlobalSize(data).ToUInt64();
        if (size < 24 || size > 24*1024*1024) return null;
        IntPtr src = GlobalLock(data);
        if (src == IntPtr.Zero) return null;
        try {
            byte[] bytes = new byte[(int)size];
            System.Runtime.InteropServices.Marshal.Copy(src,bytes,0,bytes.Length);
            return Convert.ToBase64String(bytes);
        } finally { GlobalUnlock(data); }
    } finally { CloseClipboard(); }
}
"@

function Write-ClipboardImage {
    # Prefer PNG over the bitmap when available to preserve transparency.
    $encoded = [DuoPaint.Clipboard]::ReadPng()
    if ($encoded -and $encoded.StartsWith('iVBORw0KGgo')) {
        [Console]::WriteLine($encoded)
        return
    }
    if (![System.Windows.Forms.Clipboard]::ContainsImage()) { return }
    $bitmap = [System.Windows.Forms.Clipboard]::GetImage()
    if (!$bitmap) { return }
    $stream = New-Object System.IO.MemoryStream
    try {
        $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
        if ($stream.Length -gt 24MB) { [Console]::WriteLine('skipped'); return }
        [Console]::WriteLine([Convert]::ToBase64String($stream.ToArray()))
    } finally {
        $stream.Dispose()
        $bitmap.Dispose()
    }
}

$parent = [System.Diagnostics.Process]::GetProcessById($ParentId)
$previous = [DuoPaint.Clipboard]::GetClipboardSequenceNumber()
[Console]::WriteLine('ready')
while (!$parent.HasExited) {
    Start-Sleep -Milliseconds 180
    $sequence = [DuoPaint.Clipboard]::GetClipboardSequenceNumber()
    if ($sequence -eq $previous) { continue }
    $previous = $sequence
    # A snipping tool may still have the clipboard locked when its sequence changes.
    for ($attempt = 0; $attempt -lt 4; $attempt++) {
        try {
            if ($sequence -ne [DuoPaint.Clipboard]::GetClipboardSequenceNumber()) { break }
            Write-ClipboardImage
            break
        } catch {
            if ($attempt -eq 3) { [Console]::WriteLine('skipped') }
            Start-Sleep -Milliseconds 60
        }
    }
}
