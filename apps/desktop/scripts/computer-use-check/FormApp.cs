// A classic Windows form that records what actually happened to it.
using System; using System.IO; using System.Windows.Forms; using System.Drawing;
class FormApp : Form {
  static string dir; string lastReset = "";
  int clicks, enters, rights, doubles, saves;
  CheckBox urgent = new CheckBox(); TextBox customer = new TextBox(); TextBox notes = new TextBox();
  ComboBox priority = new ComboBox(); ListBox orders = new ListBox();
  protected override bool ShowWithoutActivation { get { return true; } }
  FormApp() {
    Text = "Order Form"; StartPosition = FormStartPosition.Manual; Bounds = new Rectangle(140, 140, 640, 520);
    var menu = new MenuStrip(); var file = new ToolStripMenuItem("File"); var save = new ToolStripMenuItem("Save");
    save.Click += delegate { saves++; }; file.DropDownItems.Add(save); menu.Items.Add(file);
    var add = new Button(); add.Text = "Add item"; add.SetBounds(20, 40, 120, 30); add.Click += delegate { clicks++; };
    urgent.Text = "Urgent"; urgent.SetBounds(160, 40, 120, 30);
    customer.AccessibleName = "Customer"; customer.SetBounds(20, 90, 260, 24);
    customer.KeyDown += (s, e) => { if (e.KeyCode == Keys.Enter) { enters++; e.SuppressKeyPress = true; } };
    notes.AccessibleName = "Notes"; notes.SetBounds(20, 130, 260, 24);
    priority.AccessibleName = "Priority"; priority.DropDownStyle = ComboBoxStyle.DropDownList;
    priority.Items.AddRange(new object[] { "Low", "Medium", "High" }); priority.SetBounds(20, 170, 160, 24);
    orders.AccessibleName = "Orders"; orders.SetBounds(20, 210, 260, 180);
    for (int i = 1; i <= 200; i++) orders.Items.Add("Order " + i);
    var row = new Button(); row.Text = "Row actions"; row.SetBounds(320, 90, 160, 40);
    row.MouseUp += (s, e) => { if (e.Button == MouseButtons.Right) rights++; };
    var open = new ListBox(); open.AccessibleName = "Open order"; open.Items.Add("Invoice 7"); open.SetBounds(320, 150, 160, 40);
    open.DoubleClick += delegate { doubles++; };
    Controls.AddRange(new Control[] { customer, add, urgent, notes, priority, orders, row, open, menu }); MainMenuStrip = menu;
    ActiveControl = customer; Reset();
    var timer = new Timer(); timer.Interval = 50; timer.Tick += delegate { Tick(); }; timer.Start();
  }
  void Reset() { clicks = enters = rights = doubles = saves = 0; urgent.Checked = false; customer.Text = ""; notes.Text = "hello "; priority.SelectedIndex = 0; orders.TopIndex = 0; }
  void Tick() {
    try { var r = File.ReadAllText(Path.Combine(dir, "reset")); if (r != lastReset) { lastReset = r; Reset(); } } catch { }
    Func<string, string> q = s => "\"" + s.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"";
    var json = "{\"nonce\":" + q(lastReset) + ",\"clicks\":" + clicks + ",\"checked\":" + (urgent.Checked ? "true" : "false") + ",\"customer\":" + q(customer.Text) + ",\"notes\":" + q(notes.Text) + ",\"enters\":" + enters + ",\"priority\":" + q(priority.Text) + ",\"scroll\":" + orders.TopIndex + ",\"rights\":" + rights + ",\"doubles\":" + doubles + ",\"saves\":" + saves + "}";
    try { File.WriteAllText(Path.Combine(dir, "state.json"), json); } catch { }
  }
  [STAThread] static void Main(string[] a) { dir = a[0]; Directory.CreateDirectory(dir); Application.EnableVisualStyles(); Application.Run(new FormApp()); }
}
