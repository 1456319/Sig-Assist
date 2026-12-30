// Synthetic provider modeled on the diagnostic's control structure. No patient data.
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Automation.Peers;
using System.Windows.Automation.Provider;
using System.Windows.Controls;
using System.Windows.Threading;

public class View : StackPanel {
    public string ProviderClass;
    public bool HiddenPage;
    protected override AutomationPeer OnCreateAutomationPeer() { return new ViewPeer(this); }
}
public class ViewPeer : FrameworkElementAutomationPeer {
    View view;
    public ViewPeer(View owner) : base(owner) { view = owner; }
    protected override string GetClassNameCore() { return view.ProviderClass; }
    protected override AutomationControlType GetAutomationControlTypeCore() { return AutomationControlType.Custom; }
    protected override bool IsOffscreenCore() { return view.HiddenPage; }
}
// A custom host wraps the visible ERxGrid. It may project the very same
// cells, misdirect just one indexed read, or lack grid support entirely.
public class GridHost : View {
    public DetailGrid Inner;
    public GridHostPeer Peer;
    public bool Checking;
    public bool Refreshed;
    protected override AutomationPeer OnCreateAutomationPeer() { Peer = new GridHostPeer(this); return Peer; }
}
public class GridHostPeer : ViewPeer, IGridProvider {
    GridHost host;
    public GridHostPeer(GridHost owner) : base(owner) { host = owner; }
    protected override bool IsOffscreenCore() {
        return host.Checking && (host.Inner.OwnerMode == "phase-owner-state-hidden" ||
            (!host.Refreshed && (host.Inner.OwnerMode == "phase-owner-state-transient" ||
             host.Inner.OwnerMode == "phase-owner-state-recycled")));
    }
    protected override bool IsEnabledCore() {
        return !host.Checking || host.Inner.OwnerMode != "phase-owner-state-disabled";
    }
    public override object GetPattern(PatternInterface pattern) {
        if (pattern == PatternInterface.Grid && host.Inner.OwnerMode != "phase-owner-no-pattern") return this;
        return base.GetPattern(pattern);
    }
    public int RowCount { get { return host.Inner.RowCount; } }
    public int ColumnCount { get { return 2; } }
    public IRawElementProviderSimple GetItem(int row, int column) {
        if (host.Inner.OwnerMode == "phase-owner-wrong-cell" && row == 10 && column == 1) row = 9;
        return host.Inner.Peer.GetItem(row, column);
    }
}
public class DetailGrid : FrameworkElement {
    public GridHost Host;
    public string Folder, Pon;
    public bool ScrollOnly, FailScroll, RawOnly, Empty, NoAnchor, IndexedVisible, PointOnly, PointConnected, Ready = true;
    public bool AutoScrollNull, DelayedIndex, ZeroCount, InteriorOnly, StalePage;
    public bool AccessibilityTest, ScreenReaderRequired, AccessibilityFault;
    public bool PhaseOne, PartialPeers, MissingIndexedCell, MisdirectedCell;
    public string OwnerMode;
    public Action OnIdentityRead;
    public int RequestedRow = -1, PonRow = -1;
    public int IndexedRow = -1;
    public int RowCount = 80;
    public int Start, ScrollCalls, GetCalls;
    public DetailGridPeer Peer;
    DispatcherTimer renderTimer;
    DispatcherTimer accessibilityTimer;
    public bool CellsUnavailable { get { return Empty || !Ready || (ScreenReaderRequired && !ScreenReader.Get()); } }
    public DetailGrid(string folder, string pon, bool scrollOnly) {
        Folder = folder; Pon = pon; ScrollOnly = scrollOnly; Width = 440; Height = 100;
        Start = scrollOnly ? 10 : 0;
        AutomationProperties.SetAutomationId(this, "ERxGrid");
        renderTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(450) };
        renderTimer.Tick += delegate { renderTimer.Stop(); Ready = true; if (Peer != null) Peer.Refresh(); };
        bool lastUnavailable = false;
        accessibilityTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(100) };
        accessibilityTimer.Tick += delegate {
            if (!AccessibilityTest) return;
            if (File.Exists(Path.Combine(Folder, "lose-cells"))) ScreenReaderRequired = true;
            bool unavailable = CellsUnavailable;
            if (unavailable != lastUnavailable) { lastUnavailable = unavailable; if (Peer != null) Peer.Refresh(); }
        };
        accessibilityTimer.Start();
    }
    public void Rendering() { IndexedRow = -1; PointConnected = false; if (!RawOnly && !DelayedIndex) return; Ready = false; renderTimer.Stop(); renderTimer.Start(); }
    public void Save() { File.WriteAllText(Path.Combine(Folder, "state"), Start + "," + ScrollCalls + "," + GetCalls); }
    protected override AutomationPeer OnCreateAutomationPeer() { Peer = new DetailGridPeer(this); return Peer; }
}
public class DetailGridPeer : FrameworkElementAutomationPeer, IGridProvider, IScrollProvider {
    DetailGrid grid;
    CellPeer[,] cells;
    public DetailGridPeer(DetailGrid owner) : base(owner) {
        grid = owner;
        cells = new CellPeer[grid.RowCount, 2];
        for (int row = 0; row < grid.RowCount; row++) for (int col = 0; col < 2; col++) cells[row, col] = new CellPeer(grid, row, col);
    }
    protected override string GetClassNameCore() { return ""; }
    protected override AutomationControlType GetAutomationControlTypeCore() { return AutomationControlType.DataGrid; }
    // Simulate the detail screen disappearing between its initial read and the
    // recovery refresh. Throwing from GetPattern merely removes that pattern;
    // other successful read methods can (correctly) still find its PON.
    protected override bool IsOffscreenCore() { return grid.AccessibilityFault && ScreenReader.Get(); }
    protected override List<AutomationPeer> GetChildrenCore() {
        var result = new List<AutomationPeer>();
        if (grid.CellsUnavailable) return result;
        if (grid.PointOnly && !grid.PointConnected) return result;
        if (grid.StalePage) {
            // Keep the old tree while indexed access follows the real viewport.
            for (int row = 0; row < 30; row++) { result.Add(cells[row, 0]); result.Add(cells[row, 1]); }
            if (grid.IndexedRow >= 30) { result.Add(cells[grid.IndexedRow, 0]); result.Add(cells[grid.IndexedRow, 1]); }
            return result;
        }
        if (grid.IndexedVisible) {
            if (grid.IndexedRow >= 0) { result.Add(cells[grid.IndexedRow, 0]); result.Add(cells[grid.IndexedRow, 1]); }
            return result;
        }
        // Indexed mode exposes connected offscreen peers. Scroll-only mode
        // virtualizes them entirely, matching the observed 30-row provider.
        int first = grid.ScrollOnly ? grid.Start : 0, last = grid.ScrollOnly ? Math.Min(grid.RowCount, grid.Start + 30) : grid.RowCount;
        for (int row = first; row < last; row++) for (int col = 0; col < 2; col++) result.Add(cells[row, col]);
        return result;
    }
    public override object GetPattern(PatternInterface pattern) {
        if (pattern == PatternInterface.Grid || pattern == PatternInterface.Scroll) return this;
        return base.GetPattern(pattern);
    }
    public int RowCount { get { return grid.ZeroCount ? 0 : grid.RowCount; } }
    public int ColumnCount { get { return 2; } }
    public IRawElementProviderSimple GetItem(int row, int column) {
        grid.GetCalls++; grid.Save();
        // Only a repeat of the first bound coordinate can clear the
        // transient state. One case deliberately returns a different peer.
        if (grid.Host != null && grid.Host.Checking && row == 8 && column == 0) {
            grid.Host.Refreshed = true;
            if (grid.OwnerMode == "phase-owner-state-recycled") return ProviderFromPeer(cells[9, 0]);
        }
        // The live viewport has all three matching rows. Only the indexed
        // Message ID value points to the wrong row on recheck.
        if (grid.MisdirectedCell && row == 8 && column == 1) return ProviderFromPeer(cells[9, 1]);
        if (grid.MissingIndexedCell && row == 9 && column == 1) return null;
        if (row == 10 && column == 1 && grid.OnIdentityRead != null) grid.OnIdentityRead();
        if (grid.AutoScrollNull || grid.DelayedIndex) {
            if (grid.RequestedRow != row) {
                grid.RequestedRow = row; grid.Start = Math.Max(0, Math.Min(grid.RowCount - 30, row));
                grid.Save(); grid.Rendering(); Refresh();
            }
            if (grid.AutoScrollNull || !grid.Ready) return null;
            GetChildren();
        }
        if (grid.RawOnly || grid.CellsUnavailable || grid.PointOnly) return null;
        if (row < 0 || row >= grid.RowCount || column < 0 || column > 1) throw new ArgumentOutOfRangeException();
        if (grid.IndexedVisible) {
            if (row < grid.Start || row >= grid.Start + 30) return null;
            if (grid.InteriorOnly && row < grid.Start + 3) return null;
            grid.IndexedRow = row; Refresh(); GetChildren();
        }
        if (grid.ScrollOnly && (row < grid.Start || row >= grid.Start + 30)) throw new InvalidOperationException("Row is not realized.");
        return ProviderFromPeer(cells[row, column]);
    }
    public bool HorizontallyScrollable { get { return false; } }
    public bool VerticallyScrollable { get { return true; } }
    public double HorizontalScrollPercent { get { return -1; } }
    public double VerticalScrollPercent { get { return grid.Start * 100.0 / (grid.RowCount - 30); } }
    public double HorizontalViewSize { get { return 100; } }
    public double VerticalViewSize { get { return 3000.0 / grid.RowCount; } }
    public void Refresh() { ResetChildrenCache(); RaiseAutomationEvent(AutomationEvents.StructureChanged); }
    protected override AutomationPeer GetPeerFromPointCore(Point point) {
        if (!grid.PointOnly) return base.GetPeerFromPointCore(point);
        var local = grid.PointFromScreen(point);
        if (local.X < 0 || local.X >= grid.ActualWidth || local.Y < 0 || local.Y >= grid.ActualHeight) return null;
        grid.PointConnected = true; Refresh(); GetChildren();
        int row = grid.Start + Math.Min(29, (int)(local.Y / (grid.ActualHeight / 30)));
        return cells[row, local.X < grid.ActualWidth * 0.35 ? 0 : 1];
    }
    public void SetScrollPercent(double horizontal, double vertical) {
        if (vertical >= 0) grid.Start = Math.Max(0, Math.Min(grid.RowCount - 30, (int)Math.Round(vertical * (grid.RowCount - 30) / 100.0)));
        grid.ScrollCalls++; grid.Save(); grid.Rendering(); Refresh();
    }
    public void Scroll(ScrollAmount horizontal, ScrollAmount vertical) {
        if (grid.FailScroll) throw new InvalidOperationException("Synthetic scroll failure");
        if (vertical == ScrollAmount.LargeIncrement) SetScrollPercent(-1, Math.Min(100, VerticalScrollPercent + 2500.0 / (grid.RowCount - 30)));
        if (vertical == ScrollAmount.SmallDecrement) SetScrollPercent(-1, Math.Max(0, VerticalScrollPercent - 200.0 / (grid.RowCount - 30)));
    }
}
public class CellPeer : FrameworkElementAutomationPeer, IValueProvider, IGridItemProvider {
    DetailGrid grid;
    int row, col;
    public CellPeer(DetailGrid owner, int rowIndex, int columnIndex) : base(new TextBlock()) { grid = owner; row = rowIndex; col = columnIndex; }
    string TextValue { get {
        if (grid.PhaseOne && row == 8) return col == 0 ? "Message ID" : "SYN-MESSAGE";
        if (grid.PhaseOne && row == 9) return col == 0 ? "Sender ID" : "SYN-SENDER";
        if (row == (grid.PonRow >= 0 ? grid.PonRow : grid.RowCount - 13)) return col == 0 ? "Prescriber Order Number" : grid.Pon;
        if (row == grid.RowCount - 42 && !grid.NoAnchor) return col == 0 ? "RxFill Indicator" : "All Fill Statuses";
        if (row == grid.RowCount - 41) return col == 0 ? "Directions" : "Synthetic SIG";
        if (row == grid.RowCount - 40 || row == grid.RowCount - 39) return col == 0 ? "Facility Hours of Administration" : "0900";
        return col == 0 ? "Detail " + row : "Synthetic value " + row;
    } }
    protected override string GetNameCore() { return "Row " + row + ", Column " + col + ": " + TextValue; }
    protected override string GetAutomationIdCore() { return col == 0 ? "Title" : "Value"; }
    protected override string GetClassNameCore() { return "SyntheticCell"; }
    protected override AutomationControlType GetAutomationControlTypeCore() { return AutomationControlType.Custom; }
    protected override bool IsOffscreenCore() { return !(grid.StalePage && row < 30) && (row < grid.Start || row >= grid.Start + 30); }
    protected override Rect GetBoundingRectangleCore() {
        if (!grid.PointOnly) return base.GetBoundingRectangleCore();
        var point = grid.PointToScreen(new Point(col == 0 ? 0 : grid.ActualWidth * 0.35, (row - grid.Start) * grid.ActualHeight / 30));
        return new Rect(point.X, point.Y, grid.ActualWidth * (col == 0 ? 0.35 : 0.65), grid.ActualHeight / 30);
    }
    protected override bool IsControlElementCore() { return !grid.RawOnly && !(grid.PartialPeers && row == grid.PonRow); }
    protected override bool IsContentElementCore() { return !grid.RawOnly && !(grid.PartialPeers && row == grid.PonRow); }
    protected override bool IsEnabledCore() {
        return grid.OwnerMode != "phase-owner-state-cell" || row != 8 || col != 0;
    }
    public override object GetPattern(PatternInterface pattern) {
        if (pattern == PatternInterface.GridItem && grid.OwnerMode != null) return this;
        return pattern == PatternInterface.Value ? this : null;
    }
    public int Row { get { return row; } }
    public int Column { get { return col; } }
    public int RowSpan { get { return grid.OwnerMode == "phase-owner-span" ? 2 : 1; } }
    public int ColumnSpan { get { return 1; } }
    public IRawElementProviderSimple ContainingGrid {
        get {
            if (grid.Host != null) {
                if (grid.OwnerMode == "phase-owner-mixed" && row == 9) return ProviderFromPeer(grid.Peer);
                if (grid.OwnerMode.StartsWith("phase-owner-state-") && row == 8 && col == 0) grid.Host.Checking = true;
                return ProviderFromPeer(grid.Host.Peer);
            }
            if (grid.OwnerMode == "phase-owner-match") return ProviderFromPeer(grid.Peer);
            // A contradictory provider points back to the cell rather than
            // the grid. Raw ancestry and all three visible rows still match.
            if (grid.OwnerMode == "phase-owner-conflict") return ProviderFromPeer(this);
            return null;
        }
    }
    public bool IsReadOnly { get { return true; } }
    public string Value { get { return grid.PartialPeers && row == grid.PonRow ? "" : TextValue; } }
    public void SetValue(string value) { throw new InvalidOperationException("Read only"); }
}
public static class ScreenReader {
    [DllImport("user32.dll", EntryPoint = "SystemParametersInfoW", SetLastError = true)]
    static extern bool GetParameter(uint action, uint parameter, out int value, uint flags);
    [DllImport("user32.dll", EntryPoint = "SystemParametersInfoW", SetLastError = true)]
    static extern bool SetParameter(uint action, uint parameter, IntPtr value, uint flags);
    public static bool Get() { int value; if (!GetParameter(0x46, 0, out value, 0)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error()); return value != 0; }
    public static void Set(bool value) { if (!SetParameter(0x47, value ? 1u : 0u, IntPtr.Zero, 2)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error()); }
}
public static class Fixture {
    static TextBox TextField(string name, string value) {
        var field = new TextBox { Text = value, Width = 400, Height = 25 };
        AutomationProperties.SetName(field, name); return field;
    }
    [STAThread] public static void Main(string[] args) {
        if (args.Length == 2 && args[0] == "--screen-reader") {
            if (args[1] != "get") ScreenReader.Set(args[1] == "on");
            Console.WriteLine(ScreenReader.Get() ? "on" : "off"); return;
        }
        var folder = args[0]; var role = args[1]; var mode = args.Length > 2 ? args[2] : "grid";
        var app = new Application();
        var window = new Window { Title = "Synthetic Framework " + role, Width = 500, Height = 400 };
        var root = new StackPanel(); window.Content = root;
        DetailGrid grid = null;
        if (role.StartsWith("open")) {
            bool request = mode.StartsWith("mdi-");
            var wizard = new View { ProviderClass = request ? (mode == "mdi-decoy" ? "RxEntryView" : "ErxRequestView") : "ERxWorkQueueWizardView" }; root.Children.Add(wizard);
            var page = new View { ProviderClass = request ? "ERxGridView" : "ERxWorkQueueView" }; wizard.Children.Add(page);
            grid = new DetailGrid(folder, role == "open-second" ? "SYNTHETIC-SECOND" : "SYNTHETIC-OPEN", mode != "grid");
            if (request) grid.ScrollOnly = false;
            grid.FailScroll = mode == "fail"; grid.RawOnly = mode == "raw-delay"; grid.Empty = mode == "empty" || mode == "point-overlay"; grid.NoAnchor = mode == "noanchor";
            if (mode == "zero-count") { grid.ZeroCount = true; grid.Empty = true; }
            grid.IndexedVisible = mode == "indexed-visible"; grid.PointOnly = mode == "point-only" || mode == "point-narrow";
            if (mode == "stale-page") {
                grid.StalePage = true; grid.IndexedVisible = true;
                grid.RowCount = 122; grid.Start = 0; grid.PonRow = 40;
            }
            if (mode == "interior-only") {
                // The grid has no cell children until a realized row is requested.
                // At every scroll position the first three rows return null.
                grid.IndexedVisible = true; grid.InteriorOnly = true;
                grid.RowCount = 127; grid.Start = 97; grid.PonRow = 64;
            }
            if (mode.StartsWith("accessibility")) {
                grid.AccessibilityTest = true;
                grid.ScreenReaderRequired = mode != "accessibility-lost";
                grid.AccessibilityFault = mode == "accessibility-fault";
                grid.RowCount = 95; grid.Start = 65;
            }
            if (grid.PointOnly) { grid.Height = 300; window.Height = 500; }
            if (mode == "point-narrow") { grid.Width = 260; window.Width = 320; }
            if (grid.RawOnly || grid.Empty) grid.RowCount = 106;
            if (mode == "compound-pon") { grid.RowCount = 114; grid.PonRow = 113; grid.Pon = "123456789:0000123456"; grid.ScrollOnly = false; }
            if (mode == "auto-scroll-empty" || mode == "auto-scroll-delayed") {
                grid.RowCount = 139; grid.Start = 109;
                grid.AutoScrollNull = mode == "auto-scroll-empty"; grid.Empty = grid.AutoScrollNull;
                grid.DelayedIndex = mode == "auto-scroll-delayed"; grid.Ready = !grid.DelayedIndex;
            }
            if (mode == "opaque-received") {
                grid.Empty = true;
                page.Children.Add(TextField("MessageReceivedTextbox", "12/14/2026 14:51:16"));
                page.Children.Add(TextField("MessageTypeTextbox", "New Prescription Request"));
                page.Children.Add(TextField("CurrentFolder", "Process - 02"));
            }
            if (mode.StartsWith("phase-")) {
                if (mode.StartsWith("phase-owner-")) grid.OwnerMode = mode;
                grid.MisdirectedCell = mode == "phase-row-binding";
                grid.MissingIndexedCell = mode == "phase-missing-cell";
                grid.PhaseOne = true; grid.ScrollOnly = false; grid.Start = 0; grid.PonRow = mode == "phase-indexed" ? 67 : 10;
                AutomationProperties.SetAutomationId(page, "WorkQueueView");
                page.Children.Add(TextField("MessageReceivedTextbox", "12/14/2026 14:51:16"));
                page.Children.Add(TextField("MessageTypeTextbox", "New Prescription Request"));
                page.Children.Add(TextField("CurrentFolder", mode == "phase-advance" ? "Sweep - 02" : mode == "phase-folder" ? "Pending - 02" : "Process - 69B"));
                if (mode == "phase-control") page.Children.Add(TextField("EPCSMessageTextbox", "Warning"));
                Action overlay = delegate {
                    var sibling = new View { ProviderClass = "ERxSelectFolderModalView" };
                    sibling.Children.Add(TextField("Synthetic", "Blocked")); root.Children.Add(sibling);
                };
                if (mode == "phase-overlay") overlay();
                if (mode == "phase-late") grid.OnIdentityRead = delegate {
                    if (File.Exists(Path.Combine(folder, "mutate"))) {
                        grid.OnIdentityRead = null;
                        grid.Dispatcher.BeginInvoke(overlay);
                    }
                };
                foreach (var key in new[] { "BackButton", "NextButton", "CancelButton" }) {
                    string name = key;
                    var label = name == "BackButton" ? (mode == "phase-denial" ? "Process Denial" : "Process Request") :
                        name == "NextButton" ? "Refuse Request" : "Quit";
                    var button = new Button { Content = new TextBlock { Text = label }, Width = 150, Height = 24 };
                    AutomationProperties.SetName(button, name); wizard.Children.Add(button);
                    if (mode == "phase-disabled" && name == "BackButton") button.IsEnabled = false;
                    button.Click += delegate {
                        File.AppendAllText(Path.Combine(folder, "invocations"), name + "\n");
                        if (name != "BackButton" || mode == "phase-stuck") return;
                        button.Content = new TextBlock { Text = "Back" };
                        if (mode != "phase-shell") wizard.Children.Remove(page);
                        bool directions = mode == "phase-directions" || mode == "phase-duplicate";
                        var destination = new View { ProviderClass = directions ? "ERxWorkQueueDirectionsView" : "PatientSelectionView" };
                        if (directions) {
                            destination.Children.Add(new DetailGrid(folder, "SYNTHETIC-OPEN", false) { PhaseOne = true, PonRow = 10 });
                            destination.Children.Add(TextField("SIG", "SYNTHETIC"));
                            if (mode == "phase-duplicate") destination.Children.Add(TextField("SIG", "OTHER"));
                            destination.Children.Add(TextField("Administration Times", "0900"));
                        }
                        destination.Children.Add(TextField("Synthetic", "Select"));
                        if (mode == "phase-wrong") destination.Children.Add(new DetailGrid(folder, "OTHER", false) { PonRow = 8 });
                        if (mode == "phase-shell") page.Children.Add(destination);
                        else wizard.Children.Add(destination);
                    };
                }
            }
            if (!grid.DelayedIndex) grid.Rendering();
            if (mode == "hidden-layout") {
                grid.PartialPeers = true; grid.ScrollOnly = false; grid.Start = 0; grid.PonRow = 3;
                var wrapper = new View { ProviderClass = "ContentPresenter", HiddenPage = true };
                page.Children.Add(wrapper); wrapper.Children.Add(grid);
                var timer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(75) };
                timer.Tick += delegate {
                    if (!File.Exists(Path.Combine(folder, "next-order"))) return;
                    grid.Pon = "SYNTHETIC-NEXT"; grid.Peer.Refresh(); timer.Stop();
                    File.WriteAllText(Path.Combine(folder, "next-ready"), "ready");
                }; timer.Start();
            } else if (mode == "phase-owner-wrapper" || mode == "phase-owner-wrong-cell" ||
                mode == "phase-owner-no-pattern" || mode == "phase-owner-mixed" || mode.StartsWith("phase-owner-state-")) {
                grid.Host = new GridHost { Inner = grid, ProviderClass = "SyntheticHost" };
                if (!mode.StartsWith("phase-owner-state-")) AutomationProperties.SetAutomationId(grid.Host, "ERxGridView");
                page.Children.Add(grid.Host); grid.Host.Children.Add(grid);
            } else page.Children.Add(grid);
            page.Children.Add(TextField("SIG", "OLD OPEN SIG"));
            var stale = new View { ProviderClass = "ERxWorkQueueDirectionsView", HiddenPage = true };
            stale.Children.Add(TextField("PON", "STALE-HIDDEN-PON"));
            stale.Children.Add(TextField("SIG", "STALE HIDDEN SIG")); wizard.Children.Add(stale);
            if (mode == "point-overlay") {
                // Convincing row/cell labels from the same PID, but outside the
                // selected grid. Screen hits must not turn them into a PON.
                window.Content = null;
                var layers = new Grid(); layers.Children.Add(root); window.Content = layers;
                var overlay = new StackPanel { Background = System.Windows.Media.Brushes.White, Height = 120, VerticalAlignment = VerticalAlignment.Top };
                foreach (var name in new[] { "Row 1, Column 0: Prescriber Order Number", "Row 1, Column 1: WRONG-OVERLAY-PON" }) {
                    var text = new TextBlock { Text = name, Height = 50 }; AutomationProperties.SetName(text, name); overlay.Children.Add(text);
                }
                layers.Children.Add(overlay);
            }
        } else if (role == "triage") {
            var triage = new View { ProviderClass = "ERxTriageManagerView" }; root.Children.Add(triage);
            // An exact label too: even this must not compete with the open wizard.
            triage.Children.Add(TextField("PON", "QUEUE-PON"));
            for (int i = 0; i < 5; i++) { var field = TextField("Row " + i + ", Column 10: QUEUE-" + i, "QUEUE-" + i); AutomationProperties.SetAutomationId(field, "PrescriberOrderNumber"); triage.Children.Add(field); }
            triage.Children.Add(new DetailGrid(folder, "QUEUE-GRID-PON", false));
        } else root.Children.Add(TextField("SIG", "IDLE SIG"));
        window.ContentRendered += delegate { if (mode.StartsWith("phase-")) window.Activate(); if (grid != null) grid.Save(); File.WriteAllText(Path.Combine(folder, "ready"), "ready"); };
        app.Run(window);
    }
}
