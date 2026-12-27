// Stands in for the window the user is working in. It covers the target app and
// reports lost focus, a moved pointer, or typing that landed here by mistake.
using System; using System.IO; using System.Windows.Forms; using System.Drawing; using System.Runtime.InteropServices;
class GuardApp : Form {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
  static string dir; static bool beside; string lastReset = ""; TextBox box = new TextBox(); int lost, moved; Point pointer; bool armed;
  GuardApp() {
    Text = "User window"; StartPosition = FormStartPosition.Manual; Bounds = beside ? new Rectangle(790, 140, 220, 520) : new Rectangle(100, 100, 760, 620);
    box.Multiline = true; box.Dock = DockStyle.Fill; box.AccessibleName = "User text"; Controls.Add(box);
    var timer = new Timer(); timer.Interval = 15; timer.Tick += delegate { Tick(); }; timer.Start();
  }
  void Tick() {
    try { var r = File.ReadAllText(Path.Combine(dir, "reset")); if (r != lastReset) {
      lastReset = r; armed = false; keybd_event(0x87, 0, 0, UIntPtr.Zero); keybd_event(0x87, 0, 2, UIntPtr.Zero);
      WindowState = FormWindowState.Normal; BringToFront(); SetForegroundWindow(Handle); box.Focus(); box.Text = ""; lost = moved = 0; pointer = Cursor.Position; } } catch { }
    if (beside && File.Exists(Path.Combine(dir, "cover"))) { beside = false; Bounds = new Rectangle(100, 100, 760, 620); }
    bool front = GetForegroundWindow() == Handle;
    if (front && !armed) { armed = true; lost = 0; pointer = Cursor.Position; }
    if (armed && !front) lost++;
    if (armed && Cursor.Position != pointer) { moved++; pointer = Cursor.Position; }
    try { File.WriteAllText(Path.Combine(dir, "state.json"), "{\"nonce\":\"" + lastReset + "\",\"armed\":" + (armed ? "true" : "false") + ",\"front\":" + (front ? "true" : "false") + ",\"lost\":" + lost + ",\"moved\":" + moved + ",\"leaked\":" + box.TextLength + "}"); } catch { }
  }
  [STAThread] static void Main(string[] a) { dir = a[0]; beside = a.Length > 1 && a[1] != "covered"; Directory.CreateDirectory(dir); Application.Run(new GuardApp()); }
}
