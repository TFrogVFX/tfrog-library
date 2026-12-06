# tfrog Library - native drag helper (Windows)
#
# After Effects only accepts real Windows file drags (CF_HDROP), not the drags a CEP panel makes.
# The panel starts this script once and keeps it running. When you drag a card, the panel cancels
# its own drag and sends one JSON line here; this process then starts a real Windows drag
# (with the thumbnail as drag image) while your mouse button is still down.
# After Effects handles the drop itself: insertion line between layers, start time under the mouse.
#
# stdin  (one JSON line per command):  {"cmd":"drag","files":["C:\\a.mov"],"image":"C:\\thumb.jpg"}
# stdout (one JSON line per answer):   {"ev":"ready"}  {"ev":"done","effect":1,"ms":840}  {"ev":"error","message":"..."}

$ErrorActionPreference = 'Stop'

function Send($obj) {
    [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress))
    [Console]::Out.Flush()
}

try {
    Add-Type -AssemblyName System.Drawing
    Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;

public static class TfDrag
{
    [ComImport, Guid("00000121-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IDropSource
    {
        [PreserveSig] int QueryContinueDrag([MarshalAs(UnmanagedType.Bool)] bool fEscapePressed, int grfKeyState);
        [PreserveSig] int GiveFeedback(int dwEffect);
    }

    [ComImport, Guid("DE5BF786-477A-11D2-839D-00C04FD918D0"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IDragSourceHelper
    {
        [PreserveSig] int InitializeFromBitmap(ref SHDRAGIMAGE pshdi, IDataObject pDataObject);
        [PreserveSig] int InitializeFromWindow(IntPtr hwnd, IntPtr ppt, IDataObject pDataObject);
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct SHDRAGIMAGE
    {
        public int cx;
        public int cy;
        public int ox;
        public int oy;
        public IntPtr hbmpDragImage;
        public int crColorKey;
    }

    [ComImport, Guid("4657278A-411B-11D2-839A-00C04FD918D0")]
    public class DragDropHelper { }

    public class DropSource : IDropSource
    {
        public int QueryContinueDrag(bool fEscapePressed, int grfKeyState)
        {
            if (fEscapePressed) return 0x00040101;                 // DRAGDROP_S_CANCEL
            // physical button state: this process never saw the mouse-down, so grfKeyState can't be trusted
            int vk = GetSystemMetrics(23) != 0 ? 0x02 : 0x01;       // SM_SWAPBUTTON -> VK_RBUTTON / VK_LBUTTON
            if ((GetAsyncKeyState(vk) & 0x8000) == 0) return 0x00040100; // DRAGDROP_S_DROP
            return 0;                                               // S_OK, keep dragging
        }
        public int GiveFeedback(int dwEffect) { return 0x00040102; } // DRAGDROP_S_USEDEFAULTCURSORS
    }

    [DllImport("ole32.dll")] static extern int OleInitialize(IntPtr pvReserved);
    [DllImport("ole32.dll")] static extern int DoDragDrop(IDataObject pDataObj, IDropSource pDropSource, int dwOKEffects, out int pdwEffect);
    [DllImport("shell32.dll")] static extern int SHCreateDataObject(IntPtr pidlFolder, uint cidl, IntPtr apidl, IDataObject pdtInner, ref Guid riid, out IDataObject ppv);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vKey);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int nIndex);
    [DllImport("kernel32.dll")] static extern IntPtr GlobalAlloc(uint uFlags, UIntPtr dwBytes);
    [DllImport("kernel32.dll")] static extern IntPtr GlobalLock(IntPtr hMem);
    [DllImport("kernel32.dll")] static extern bool GlobalUnlock(IntPtr hMem);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr hObject);

    static void SetFileDrop(IDataObject data, string[] files)
    {
        var sb = new StringBuilder();
        foreach (var f in files) { sb.Append(f); sb.Append('\0'); }
        sb.Append('\0');
        byte[] names = Encoding.Unicode.GetBytes(sb.ToString());
        IntPtr h = GlobalAlloc(0x0042, (UIntPtr)(uint)(20 + names.Length)); // GHND
        IntPtr p = GlobalLock(h);
        Marshal.WriteInt32(p, 0, 20);  // DROPFILES.pFiles
        Marshal.WriteInt32(p, 4, 0);   // pt.x
        Marshal.WriteInt32(p, 8, 0);   // pt.y
        Marshal.WriteInt32(p, 12, 0);  // fNC
        Marshal.WriteInt32(p, 16, 1);  // fWide
        Marshal.Copy(names, 0, IntPtr.Add(p, 20), names.Length);
        GlobalUnlock(h);
        var fmt = new FORMATETC { cfFormat = 15, ptd = IntPtr.Zero, dwAspect = DVASPECT.DVASPECT_CONTENT, lindex = -1, tymed = TYMED.TYMED_HGLOBAL };
        var med = new STGMEDIUM { tymed = TYMED.TYMED_HGLOBAL, unionmember = h, pUnkForRelease = null };
        data.SetData(ref fmt, ref med, true);
    }

    static void SetDragImage(IDataObject data, string imagePath)
    {
        if (string.IsNullOrEmpty(imagePath) || !System.IO.File.Exists(imagePath)) return;
        try
        {
            using (var src = Image.FromFile(imagePath))
            {
                const int max = 200;
                int w = max, h = (int)Math.Round((double)max * src.Height / Math.Max(1, src.Width));
                if (h > max) { h = max; w = (int)Math.Round((double)max * src.Width / Math.Max(1, src.Height)); }
                w = Math.Max(16, w); h = Math.Max(16, h);
                using (var bmp = new Bitmap(w, h, PixelFormat.Format32bppArgb))
                {
                    using (var g = Graphics.FromImage(bmp))
                    {
                        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                        g.Clear(Color.FromArgb(255, 27, 28, 31));
                        g.DrawImage(src, 0, 0, w, h);
                        using (var pen = new Pen(Color.FromArgb(255, 196, 242, 64), 2)) g.DrawRectangle(pen, 1, 1, w - 2, h - 2);
                    }
                    var img = new SHDRAGIMAGE { cx = w, cy = h, ox = w / 2, oy = h / 2, hbmpDragImage = bmp.GetHbitmap(Color.Magenta), crColorKey = 0x00FF00FF };
                    var helper = (IDragSourceHelper)new DragDropHelper();
                    if (helper.InitializeFromBitmap(ref img, data) != 0) DeleteObject(img.hbmpDragImage); // on success the helper owns it
                }
            }
        }
        catch { /* no drag image - the drag still works */ }
    }

    public static int Drag(string[] files, string image)
    {
        OleInitialize(IntPtr.Zero);
        Guid iid = new Guid("0000010e-0000-0000-C000-000000000046"); // IID_IDataObject
        IDataObject data;
        int hr = SHCreateDataObject(IntPtr.Zero, 0, IntPtr.Zero, null, ref iid, out data);
        if (hr != 0 || data == null) throw new Exception("SHCreateDataObject failed (" + hr + ")");
        SetFileDrop(data, files);
        SetDragImage(data, image);
        int effect;
        DoDragDrop(data, new DropSource(), 1, out effect); // DROPEFFECT_COPY
        return effect;
    }
}
'@
} catch {
    Send @{ ev = 'error'; message = 'helper start: ' + $_.Exception.Message }
    exit 1
}

Send @{ ev = 'ready' }

while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }          # panel closed -> stdin closed -> quit
    if (-not $line.Trim()) { continue }
    try {
        $c = $line | ConvertFrom-Json
        if ($c.cmd -eq 'drag') {
            $sw = [Diagnostics.Stopwatch]::StartNew()
            $files = [string[]]@($c.files)
            $effect = [TfDrag]::Drag($files, [string]$c.image)
            Send @{ ev = 'done'; effect = [int]$effect; ms = [int]$sw.ElapsedMilliseconds }
        } elseif ($c.cmd -eq 'ping') {
            Send @{ ev = 'pong' }
        } elseif ($c.cmd -eq 'quit') {
            break
        }
    } catch {
        Send @{ ev = 'error'; message = $_.Exception.Message }
    }
}
