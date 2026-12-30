// Standalone .NET Framework helper. No vendor code, PowerShell, keystrokes or clipboard.
// UI Automation providers vary by Framework release: unsupported controls fail closed.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using System.Windows.Automation.Text;
using Accessibility;

public sealed class ControlInfo {
    public string id, parentId, automationId, name, label, value, type, className;
    public int depth;
    public bool offscreen, hidden, enabled, writable, inOpenErx, inTriage;
    public string[] supportedPatterns;
    public string toggleState;
    [ScriptIgnore] public AutomationElement element;
}
public sealed class WindowInfo {
    public int pid, handle;
    public string process, started, id, title;
    public bool incomplete, openErx;
    public List<ControlInfo> controls = new List<ControlInfo>();
    public List<GridInfo> grids = new List<GridInfo>();
}
public sealed class EntryWindow {
    public int pid, handle;
    public string started, id, title;
}
public sealed class GridRow {
    public int index;
    public string title, value;
}
public sealed class GridInfo {
    public string id, method = "visible rows";
    public string[] patterns = new string[0];
    public int rowCount = -1, columnCount = -1, pages, initialRows, nullCells, rowFailures;
    public int gridSweepRowsAttempted, staleGridPages;
    public bool complete, expanded, anchorVisible, ponFound;
    public string stopReason = "not-expanded";
    public string reviewPosition = "unchanged";
    public double finalVerticalPercent = -1;
    public string activation = "not-needed";
    public List<GridRow> rows = new List<GridRow>();
    public List<string> issues = new List<string>();
    public List<GridViewport> viewports = new List<GridViewport>();
    public List<object> ponCandidates = new List<object>();
    public AccessibilityRecovery accessibility = new AccessibilityRecovery();
}
public sealed class AccessibilityRecovery {
    public string status = "not-needed", cleanup = "not-needed", error = "", refreshedGridId = "", focus = "not-requested";
    public bool? before, active, after;
    public bool rowsRecovered;
}
// DevExpress may discard its UIA peers unless the Windows screen-reader flag is
// active. A separate, short-lived owner restores the flag even if this reader is
// killed by the connector timeout. No registry persistence or Narrator launch.
sealed class AccessibilityLease : IDisposable {
    [DllImport("user32.dll", EntryPoint = "SystemParametersInfoW", SetLastError = true)]
    static extern bool GetParameter(uint action, uint parameter, out int value, uint flags);
    [DllImport("user32.dll", EntryPoint = "SystemParametersInfoW", SetLastError = true)]
    static extern bool SetParameter(uint action, uint parameter, IntPtr value, uint flags);
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    Process guard;
    AccessibilityRecovery info;
    static bool Get() {
        int value;
        if (!GetParameter(0x46, 0, out value, 0)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
        return value != 0;
    }
    static void Set(bool value) {
        // SPIF_SENDCHANGE, deliberately WITHOUT SPIF_UPDATEINIFILE.
        if (!SetParameter(0x47, value ? 1u : 0u, IntPtr.Zero, 2)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
    }
    public static int Own(int pid, string started) {
        var state = new AccessibilityRecovery { status = "unavailable" };
        bool owned = false, changed = false;
        using (var mutex = new System.Threading.Mutex(false, @"Local\SigAssist.FrameworkDesktop.Accessibility." + Process.GetCurrentProcess().SessionId)) {
            try {
                using (var parent = Process.GetProcessById(pid)) {
                    if (parent.SessionId != Process.GetCurrentProcess().SessionId || parent.StartTime.ToUniversalTime().Ticks.ToString() != started)
                        throw new InvalidOperationException("Accessibility lease parent was replaced.");
                    try { owned = mutex.WaitOne(0); } catch (System.Threading.AbandonedMutexException) { owned = true; }
                    if (!owned) { state.status = "busy"; throw new InvalidOperationException("Another Sig-Assist accessibility recovery is running."); }
                    state.before = Get();
                    if (state.before == false) { changed = true; Set(true); }
                    state.active = Get();
                    if (state.active != true) throw new InvalidOperationException("Windows did not enable accessibility support.");
                    state.status = changed ? "enabled-temporarily" : "already-enabled";
                    state.cleanup = changed ? "pending" : "unchanged";
                    Console.WriteLine(Json.Serialize(state)); Console.Out.Flush();
                    // Console.In's synchronized reader can implement ReadLineAsync
                    // synchronously on .NET Framework. Keep EOF waiting off the
                    // watchdog thread so a killed/hung parent still releases us.
                    using (var stop = new System.Threading.ManualResetEvent(false)) {
                        var input = new System.Threading.Thread(delegate() {
                            try { Console.In.ReadLine(); } catch { }
                            finally { try { stop.Set(); } catch (ObjectDisposedException) { } }
                        }) { IsBackground = true };
                        input.Start(); var clock = Stopwatch.StartNew();
                        while (!stop.WaitOne(100) && !parent.HasExited && clock.ElapsedMilliseconds < 40000) { }
                    }
                }
            } catch (Exception error) { state.error = error.GetType().Name + ": " + error.Message; }
            finally {
                try {
                    if (changed) Set(false);
                    if (owned) state.after = Get();
                    state.cleanup = changed ? (state.after == state.before ? "restored" : "restore-failed") : "unchanged";
                } catch (Exception error) { state.cleanup = "restore-failed"; state.error += " " + error.GetType().Name + ": " + error.Message; }
                if (owned) mutex.ReleaseMutex();
                Console.WriteLine(Json.Serialize(state)); Console.Out.Flush();
            }
        }
        return 0;
    }
    public static AccessibilityLease Start(AccessibilityRecovery info) {
        var lease = new AccessibilityLease { info = info };
        try {
            using (var parent = Process.GetCurrentProcess()) {
                lease.guard = Process.Start(new ProcessStartInfo(parent.MainModule.FileName,
                    "--accessibility-lease " + parent.Id + " " + parent.StartTime.ToUniversalTime().Ticks) {
                    UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true, RedirectStandardOutput = true
                });
            }
            var ready = lease.guard.StandardOutput.ReadLineAsync();
            if (!ready.Wait(4000)) throw new TimeoutException("Accessibility recovery did not become ready.");
            var state = Json.Deserialize<AccessibilityRecovery>(ready.Result);
            if (state == null) throw new InvalidOperationException("Accessibility recovery returned no status.");
            info.status = state.status; info.before = state.before; info.active = state.active;
            info.after = state.after; info.cleanup = state.cleanup; info.error = state.error;
        } catch (Exception error) { info.status = "unavailable"; info.error = error.GetType().Name + ": " + error.Message; }
        return lease;
    }
    public void Dispose() {
        if (guard == null) return;
        try {
            guard.StandardInput.Close(); // EOF also releases the lease.
            var ended = guard.StandardOutput.ReadToEndAsync();
            if (!ended.Wait(3000)) { info.cleanup = "guardian-pending"; return; }
            var line = ended.Result.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries).LastOrDefault();
            if (line != null) {
                var state = Json.Deserialize<AccessibilityRecovery>(line);
                info.after = state.after; info.cleanup = state.cleanup;
                if (state.error != "") info.error = state.error;
            }
            if (info.cleanup == "pending") {
                info.cleanup = "restore-failed";
                info.error = "The accessibility owner exited without confirming restoration.";
            }
        } catch (Exception error) { info.cleanup = "guardian-pending"; info.error += " " + error.GetType().Name + ": " + error.Message; }
        finally { guard.Dispose(); }
    }
}
public sealed class GridViewport {
    public string stage, view, error = "";
    public int nodes, cells, rows, attempt, elapsedMs;
    public int probes, rejected, nullCells;
    public int retries;
    public double verticalAfterProbe = -1, verticalAfterRecovery = -1;
    public string viewportRestore = "not-needed";
    public object bounds;
    public double horizontalPercent = -1, verticalViewSize = -1;
    public int[] visibleRows = new int[0];
    public double verticalPercent = -1;
    public bool anchorVisible, limited;
    public List<object> sample = new List<object>();
}
sealed class ScanNode {
    public AutomationElement element;
    public string parentId;
    public int depth;
    public bool throughLayout, inOpenErx, inTriage, requestParent, requestGridParent;
}
sealed class ObservationNode {
    public AutomationElement element, firstSibling;
    public string parentId, siblingStartId;
    public int depth, siblingCount;
    public bool siblingWrapped, priority, deferChildren;
}
public sealed class DesktopSnapshot {
    public string format = "sig-assist-framework-desktop";
    public int schemaVersion = 7;
    public string scanMode;
    public int windowsScanned;
    public EntryWindow entryWindow;
    public bool entryUnavailable;
    public List<WindowInfo> windows = new List<WindowInfo>();
    public List<string> issues = new List<string>();
}
public static class FrameworkDesktop {
    [DllImport("user32.dll")] static extern IntPtr GetTopWindow(IntPtr parent);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr window, uint command);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    // Passive readers check responsiveness without sending Framework a message.
    // A UI Automation call against a hung window blocks until the connector
    // kills this helper, which then holds the shared helper for every poll.
    [DllImport("user32.dll")] static extern bool IsHungAppWindow(IntPtr window);
    static bool NotResponding(EntryWindow entry, string testProcess) {
        try {
            if (entry == null || entry.handle == 0) return false;
            using (var process = Process.GetProcessById(entry.pid)) {
                if (!FrameworkProcess(process, testProcess) || process.StartTime.ToUniversalTime().Ticks.ToString() != entry.started) return false;
            }
            uint owner;
            if (GetWindowThreadProcessId(new IntPtr(entry.handle), out owner) == 0 || owner != entry.pid) return false;
            return IsHungAppWindow(new IntPtr(entry.handle));
        } catch { return false; } // Optional hint: the normal bounded reader remains the fallback.
    }
    static bool writeAttempted;
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 4 * 1024 * 1024 };
    static readonly Regex PonLabel = new Regex(@"^(?:PON|Prescriber Order (?:Number|No\.?))\s*:?$", RegexOptions.IgnoreCase);
    static readonly Regex PonInline = new Regex(@"^(?:PON|Prescriber Order (?:Number|No\.?))\s*[:#]\s*([A-Za-z0-9][A-Za-z0-9_.:/\-]{0,99})\s*$", RegexOptions.IgnoreCase);
    static readonly Regex GridCellName = new Regex(@"^Row (\d+), Column (\d+):\s*(.*)$", RegexOptions.Singleline);
    static string Text(object value) { return value == null ? "" : Convert.ToString(value); }
    static string Id(AutomationElement element) { return String.Join(".", element.GetRuntimeId().Select(x => x.ToString()).ToArray()); }
    static string Trim(string value) { return (value ?? "").Trim(); }
    static string Label(ControlInfo control) { return Trim(String.IsNullOrWhiteSpace(control.label) ? control.name : control.label).TrimEnd(':').Trim(); }
    // PONs are opaque identifiers. Preserve compound values (including colons)
    // verbatim through detection, lookup and transfer; never split off a suffix.
    static bool ValidPon(string value) { return Regex.IsMatch(value ?? "", @"^[A-Za-z0-9][A-Za-z0-9_.:/\-]{0,99}$") && value != "PON"; }
    static string Pon(ControlInfo control) {
        if (PonLabel.IsMatch(Label(control)) && ValidPon(Trim(control.value))) return Trim(control.value);
        var match = PonInline.Match(Trim(control.name));
        return match.Success ? match.Groups[1].Value : "";
    }
    static bool Field(ControlInfo control, string field) {
        if (control.hidden || control.offscreen || !control.enabled || !control.writable || control.type != "ControlType.Edit") return false;
        var label = Label(control);
        // Do not infer from a substring such as Original SIG, Linked SIG or SIG Preview.
        return field == "sig" ? Regex.IsMatch(label, @"^(?:SIG|Prescription SIG|SIG code)$", RegexOptions.IgnoreCase)
            : Regex.IsMatch(label, @"^(?:Administration times|Admin times)$", RegexOptions.IgnoreCase);
    }
    static ControlInfo Read(AutomationElement element, bool inspectPatterns = false) {
        if (element == null) return null;
        var current = element.Current;
        if (current.IsPassword) return null;
        var item = new ControlInfo { element = element, id = Id(element), automationId = current.AutomationId,
            name = current.Name, className = current.ClassName, type = current.ControlType.ProgrammaticName,
            offscreen = current.IsOffscreen, enabled = current.IsEnabled, label = "", value = "" };
        if (current.LabeledBy != null) item.label = current.LabeledBy.Current.Name;
        object pattern;
        if (element.TryGetCurrentPattern(ValuePattern.Pattern, out pattern)) {
            var value = (ValuePattern)pattern;
            item.value = value.Current.Value;
            item.writable = !value.Current.IsReadOnly;
        }
        if (inspectPatterns && !item.offscreen && (item.type == "ControlType.Edit" || item.type == "ControlType.Document" ||
            item.type == "ControlType.ComboBox" || item.type == "ControlType.CheckBox" || item.type == "ControlType.DataGrid" ||
            item.type == "ControlType.ListItem")) {
            item.supportedPatterns = element.GetSupportedPatterns().Select(supported => supported.ProgrammaticName).ToArray();
            if (element.TryGetCurrentPattern(TogglePattern.Pattern, out pattern))
                item.toggleState = ((TogglePattern)pattern).Current.ToggleState.ToString();
        }
        return item;
    }
    static bool OpenView(ControlInfo control) {
        return new[] { "ERxWorkQueueWizardView", "ERxWorkQueueView" }.Contains(control.className)
            || control.automationId == "ERxWorkQueueWizardView";
    }
    // Some WPF layout peers report offscreen even while their children are on screen.
    // Only unnamed layout containers are transparent. A hidden wizard page, editor,
    // triage view or grid remains a boundary even if a child claims to be visible.
    static bool TransparentLayout(ControlInfo item) {
        if (!item.offscreen || !item.enabled || Trim(item.automationId) != "" || Trim(item.name) != "") return false;
        return (item.type == "ControlType.Pane" || item.type == "ControlType.Group" || item.type == "ControlType.Custom") &&
            (item.className == "Grid" || item.className == "StackPanel" || item.className == "Border" ||
             item.className == "ContentPresenter" || item.className == "LayoutControl");
    }
    static bool DetailGrid(ControlInfo item) {
        return item.type == "ControlType.DataGrid" && item.automationId == "ERxGrid";
    }
    static bool VisibleClass(ControlInfo item, string name) {
        return !item.offscreen && item.enabled && item.className == name;
    }
    static bool FrameworkProcess(Process process, string testProcess) {
        return process.SessionId == Process.GetCurrentProcess().SessionId && (testProcess == null
            ? new[] { "FrameworkLTC", "SoftWriters.FrameworkLtc" }.Contains(process.ProcessName, StringComparer.OrdinalIgnoreCase)
            : process.ProcessName == testProcess);
    }
    static EntryWindow Identity(WindowInfo window) {
        return new EntryWindow { pid = window.pid, handle = window.handle, started = window.started, id = window.id, title = window.title };
    }
    static EntryWindow InputWindow(object value) { return value == null ? null : Json.Deserialize<EntryWindow>(Json.Serialize(value)); }
    static AutomationElement RememberedRoot(EntryWindow entry, string testProcess) {
        using (var process = Process.GetProcessById(entry.pid)) {
            if (!FrameworkProcess(process, testProcess) || process.StartTime.ToUniversalTime().Ticks.ToString() != entry.started || entry.handle == 0)
                throw new Exception("The entry window's process was closed or replaced.");
        }
        var root = AutomationElement.FromHandle(new IntPtr(entry.handle));
        if (root == null || root.Current.ProcessId != entry.pid || Id(root) != entry.id) throw new Exception("The entry window was closed or replaced.");
        if (root.Current.IsOffscreen) throw new Exception("The entry window is minimized or not visible.");
        return root;
    }
    static int ZOrder(AutomationElement root, Dictionary<int, int> order) {
        try { int handle = root.Current.NativeWindowHandle; return order.ContainsKey(handle) ? order[handle] : Int32.MaxValue; }
        catch { return Int32.MaxValue; }
    }
    static DesktopSnapshot Scan(string testProcess, bool expandGrids = false, bool positionReview = false, EntryWindow entry = null, bool inspectPatterns = false, bool noActivation = false, bool detectLayout = false, bool preferReceived = false) {
        var result = new DesktopSnapshot { scanMode = entry == null ? "discover-entry" : "remembered-entry", entryWindow = entry };
        var processes = new Dictionary<int, Process>();
        AutomationElement[] roots;
        if (entry != null) {
            // Fast path: no process enumeration, desktop tree walk or other
            // Framework windows. Validate the remembered handle directly.
            try { roots = new[] { RememberedRoot(entry, testProcess) }; processes.Add(entry.pid, Process.GetProcessById(entry.pid)); }
            catch (Exception error) {
                result.entryUnavailable = true;
                result.issues.Add("Remembered Framework entry window is unavailable. Restore it or use Choose entry window. " + error.Message);
                return result;
            }
        } else {
            foreach (var process in Process.GetProcesses()) {
                try { if (FrameworkProcess(process, testProcess)) processes.Add(process.Id, process); } catch { }
            }
            if (processes.Count == 0) { result.issues.Add("Framework is not running in this Windows session. Start the connector inside the same Citrix session as Framework."); return result; }
            // First discovery prefers the frontmost Framework window. The web
            // browser may now be foreground, so use desktop Z order, not focus.
            var order = new Dictionary<int, int>(); var handle = GetTopWindow(IntPtr.Zero);
            while (handle != IntPtr.Zero && order.Count < 1024) {
                int key = unchecked((int)handle.ToInt64()); if (order.ContainsKey(key)) break;
                order[key] = order.Count; handle = GetWindow(handle, 2); // GW_HWNDNEXT
            }
            roots = AutomationElement.RootElement.FindAll(TreeScope.Children, Condition.TrueCondition).Cast<AutomationElement>().OrderBy(root => ZOrder(root, order)).ToArray();
        }
        foreach (AutomationElement root in roots) {
            int pid;
            try { pid = root.Current.ProcessId; } catch { continue; }
            if (!processes.ContainsKey(pid)) continue;
            WindowInfo window;
            try {
                window = new WindowInfo { pid = pid, handle = root.Current.NativeWindowHandle, process = processes[pid].ProcessName, started = processes[pid].StartTime.ToUniversalTime().Ticks.ToString(), id = Id(root), title = root.Current.Name };
                if (root.Current.IsOffscreen) continue;
            } catch { result.issues.Add("A Framework window could not be inspected."); continue; }
            result.windows.Add(window);
            result.windowsScanned++;
            var pending = new Stack<ScanNode>();
            pending.Push(new ScanNode { element = root, parentId = "" });
            int visited = 0;
            while (pending.Count > 0) {
                if (++visited > 1800) { window.incomplete = true; break; }
                var next = pending.Pop();
                try {
                    var item = Read(next.element, inspectPatterns);
                    // Do not traverse password controls or their children.
                    if (item == null) continue;
                    item.parentId = next.parentId; item.depth = next.depth;
                    item.hidden = item.offscreen;
                    if (next.throughLayout) item.writable = false;
                    item.inTriage = next.inTriage || item.className == "ERxTriageManagerView" || item.automationId == "ERxTriageManagerView";
                    // The MDI Rx Entry screen hosts its read-only details beside the prescription editor.
                    // Only the grid inside ErxRequestView > ERxGridView is order evidence.
                    bool requestGrid = next.requestGridParent && DetailGrid(item);
                    item.inOpenErx = !item.inTriage && (next.inOpenErx || (!item.hidden && item.enabled && (OpenView(item) || requestGrid)));
                    if (item.inOpenErx && !item.hidden) window.openErx = true;
                    window.controls.Add(item);
                    bool layout = detectLayout && next.inOpenErx && !item.inTriage && TransparentLayout(item);
                    if (item.hidden && !layout) continue;
                    // ERxGrid is the read-only Title/Value table. Its bulk reader
                    // below owns its cells. Avoid a second, per-property UIA walk.
                    if (detectLayout && !inspectPatterns && item.inOpenErx && item.enabled &&
                        DetailGrid(item)) continue;
                    var child = TreeWalker.ControlViewWalker.GetFirstChild(next.element);
                    if (next.depth >= 24 && child != null) { window.incomplete = true; continue; }
                    int siblings = 0;
                    while (child != null) {
                        if (++siblings > 1800) { window.incomplete = true; break; }
                        pending.Push(new ScanNode { element = child, parentId = item.id, depth = next.depth + 1, throughLayout = next.throughLayout || layout, inOpenErx = item.inOpenErx, inTriage = item.inTriage,
                            requestParent = VisibleClass(item, "ErxRequestView"), requestGridParent = next.requestParent && VisibleClass(item, "ERxGridView") });
                        child = TreeWalker.ControlViewWalker.GetNextSibling(child);
                    }
                } catch { window.incomplete = true; }
            }
            if (entry != null || window.openErx || window.controls.Any(c => !c.hidden && !c.inTriage && Pon(c) != "")) {
                result.entryWindow = Identity(window);
                // Discard discovery candidates and stop before inspecting the
                // remaining instances, including unrelated open E-Rx windows.
                result.windows.Clear(); result.windows.Add(window); break;
            }
        }
        // Only the visible detail grids of an opened wizard are expanded. Triage
        // rows and hidden cached wizard pages belong to other orders.
        var budget = Stopwatch.StartNew();
        foreach (var window in result.windows.Where(w => w.openErx)) {
            var active = ActiveControls(window);
            var grids = active.Where(c => c.enabled && DetailGrid(c)).ToArray();
            var receivedControls = active.Where(c => MatchesName(c, "MessageReceivedTextbox") && Trim(c.value) != "").ToArray();
            bool fallback = false;
            if (preferReceived && !positionReview && !window.incomplete && receivedControls.Length > 0 &&
                grids.Length == 1 && active.Count(c => VisibleClass(c, "ERxWorkQueueView")) == 1) {
                try {
                    fallback = QueueField(active, "MessageReceivedTextbox").Length > 0 &&
                        QueueField(active, "MessageTypeTextbox") == "New Prescription Request" &&
                        Regex.IsMatch(QueueField(active, "CurrentFolder"), @"^(?:Inbound|Process(?:\s*-\s*[A-Za-z0-9]+)?|Sweep\s*-\s*[A-Za-z0-9]{1,12})$", RegexOptions.IgnoreCase);
                } catch (InvalidOperationException) { /* missing or conflicting header */ }
                catch (FormatException) { /* unsupported timestamp */ }
            }
            foreach (var grid in grids) {
                window.grids.Add(ReadGrid(grid, expandGrids, positionReview, budget, window, noActivation, fallback));
            }
            if (detectLayout && receivedControls.Length > 0) {
                try {
                    if (receivedControls.Any(c => {
                        var fresh = Read(c.element);
                        return fresh == null || fresh.offscreen || fresh.id != c.id || fresh.value != c.value;
                    })) throw new InvalidOperationException();
                } catch {
                    throw new InvalidOperationException("The current E-Rx changed during detection. Detect the new order again.");
                }
            }
        }
        if (result.windows.Count == 0) {
            result.entryUnavailable = entry != null;
            result.issues.Add(entry != null ? "The remembered Framework entry window could not be read. Restore it or use Choose entry window."
                : "No accessible Framework window is open. A remote Citrix picture on a local desktop cannot expose the remote fields.");
        }
        return result;
    }
    static bool PonTitle(string title) {
        // Title/value detail rows, not PrescriberOrderNumber columns in a queue.
        return Regex.IsMatch(Regex.Replace(title ?? "", @"[\s_:#.\-]", ""), @"^(?:PON|PrescriberOrder(?:Number|No))$", RegexOptions.IgnoreCase);
    }
    static string CellText(AutomationElement cell) {
        if (cell == null) throw new InvalidOperationException("The grid provider returned a null cell.");
        var item = Read(cell);
        if (item == null) return "";
        if (!String.IsNullOrWhiteSpace(item.value)) return Trim(item.value);
        var match = GridCellName.Match(item.name ?? "");
        if (match.Success) return Trim(match.Groups[3].Value);
        object pattern;
        if (cell.TryGetCurrentPattern(TextPattern.Pattern, out pattern)) return Trim(((TextPattern)pattern).DocumentRange.GetText(2000));
        return Trim(item.name);
    }
    static void AddRow(GridInfo info, int index, string title, string value) {
        if (index < 0 || index >= 512) return;
        var row = info.rows.FirstOrDefault(r => r.index == index);
        if (row == null) { row = new GridRow { index = index }; info.rows.Add(row); }
        row.title = title; row.value = value;
    }
    static object Cached(AutomationElement element, AutomationProperty property) {
        var value = element.GetCachedPropertyValue(property, true);
        return value == AutomationElement.NotSupported ? null : value;
    }
    static bool FillAnchor(GridRow row) {
        return Regex.Replace(row.title ?? "", @"\s+", "").Equals("RxFillIndicator", StringComparison.OrdinalIgnoreCase)
            && Regex.Replace(Trim(row.value), @"\s+", " ").Equals("All Fill Statuses", StringComparison.OrdinalIgnoreCase);
    }
    static List<GridRow> VisibleRows(AutomationElement grid, GridInfo info, string stage, bool raw, int attempt, Stopwatch budget, int deadline) {
        // Bulk snapshots avoid hundreds of individual cross-process property reads.
        // Refresh after every scroll. Raw view includes layout/cell peers omitted
        // from Control view by some DevExpress versions; never leave this grid.
        var viewport = new GridViewport { stage = stage, view = raw ? "raw" : "control", attempt = attempt, elapsedMs = (int)budget.ElapsedMilliseconds };
        info.viewports.Add(viewport);
        var cells = new Dictionary<int, Dictionary<int, string>>();
        try {
            var request = new CacheRequest { TreeScope = TreeScope.Subtree, TreeFilter = raw ? Automation.RawViewCondition : Automation.ControlViewCondition, AutomationElementMode = AutomationElementMode.None };
            foreach (var property in new[] { AutomationElement.NameProperty, AutomationElement.AutomationIdProperty, AutomationElement.ClassNameProperty,
                AutomationElement.ControlTypeProperty, AutomationElement.IsOffscreenProperty, AutomationElement.IsPasswordProperty,
                ValuePattern.ValueProperty, GridItemPattern.RowProperty, GridItemPattern.ColumnProperty }) request.Add(property);
            var pending = new Stack<KeyValuePair<AutomationElement, int>>();
            pending.Push(new KeyValuePair<AutomationElement, int>(grid.GetUpdatedCache(request), 0));
            while (pending.Count > 0 && viewport.nodes < 3000 && budget.ElapsedMilliseconds < deadline) {
                var next = pending.Pop(); viewport.nodes++;
                var element = next.Key;
                if (Object.Equals(Cached(element, AutomationElement.IsPasswordProperty), true)) continue;
                bool offscreen = Object.Equals(Cached(element, AutomationElement.IsOffscreenProperty), true);
                string name = Text(Cached(element, AutomationElement.NameProperty)), automationId = Text(Cached(element, AutomationElement.AutomationIdProperty));
                var type = Cached(element, AutomationElement.ControlTypeProperty) as ControlType;
                // Preserve a bounded sample even when there are no readable cells.
                if (viewport.sample.Count < 16) viewport.sample.Add(new { depth = next.Value, name = name, automationId = automationId,
                    className = Text(Cached(element, AutomationElement.ClassNameProperty)), type = type == null ? "" : type.ProgrammaticName, offscreen = offscreen });
                // Hidden search panels/other pages are excluded. Raw layout wrappers
                // may be offscreen even when their children are visible, so descend
                // through unlabelled panes but accept only visible cell values.
                if (offscreen && (automationId == "SearchPanel" || type == ControlType.DataGrid)) continue;
                if (!offscreen) {
                    var match = GridCellName.Match(name);
                    object rowProperty = Cached(element, GridItemPattern.RowProperty), columnProperty = Cached(element, GridItemPattern.ColumnProperty);
                    int row = -1, col = -1;
                    if (match.Success) { Int32.TryParse(match.Groups[1].Value, out row); Int32.TryParse(match.Groups[2].Value, out col); }
                    else if (rowProperty is int && columnProperty is int) { row = (int)rowProperty; col = (int)columnProperty; }
                    if (row >= 0 && row < 512 && col >= 0 && col < 2) {
                        viewport.cells++;
                        if (!cells.ContainsKey(row)) cells[row] = new Dictionary<int, string>();
                        if (!cells[row].ContainsKey(col) || automationId == "Title" || automationId == "Value") {
                            var value = Cached(element, ValuePattern.ValueProperty);
                            var cellValue = Trim(Text(value));
                            cells[row][col] = cellValue.Length > 0 ? cellValue : match.Success ? Trim(match.Groups[3].Value) : value == null ? Trim(name) : "";
                        }
                    }
                }
                var children = element.CachedChildren;
                if (next.Value >= 18) { if (children != null && children.Count > 0) viewport.limited = true; continue; }
                if (children != null) foreach (AutomationElement child in children) pending.Push(new KeyValuePair<AutomationElement, int>(child, next.Value + 1));
            }
            if (pending.Count > 0) viewport.limited = true;
        } catch (Exception error) { viewport.error = error.GetType().Name + ": " + error.Message; }
        var rows = cells.Where(r => r.Value.ContainsKey(0) && r.Value.ContainsKey(1))
            .Select(r => new GridRow { index = r.Key, title = r.Value[0], value = r.Value[1] }).OrderBy(r => r.index).ToList();
        foreach (var row in rows) AddRow(info, row.index, row.title, row.value);
        viewport.rows = rows.Count; viewport.visibleRows = rows.Select(r => r.index).ToArray(); viewport.anchorVisible = rows.Any(FillAnchor);
        return rows;
    }
    static List<GridRow> CaptureRows(AutomationElement grid, GridInfo info, ScrollPattern scroll, string stage, Stopwatch budget, int deadline, bool retry) {
        var rows = new List<GridRow>();
        // Up to 800ms for controls that rebuild peers asynchronously after scrolling.
        for (int attempt = 0; attempt < (retry ? 3 : 1) && budget.ElapsedMilliseconds < deadline; attempt++) {
            if (attempt > 0) Pause(budget, deadline, 400);
            rows = VisibleRows(grid, info, stage, false, attempt, budget, deadline);
            if ((rows.Count == 0 || (stage == "initial" && !HasPon(info))) && budget.ElapsedMilliseconds < deadline) {
                // A partially populated control view can omit just the PON row.
                var rawRows = VisibleRows(grid, info, stage, true, attempt, budget, deadline);
                if (rawRows.Count > 0) rows = rawRows;
            }
            if (scroll != null) foreach (var viewport in info.viewports.Where(v => v.stage == stage && v.attempt == attempt)) {
                try { viewport.verticalPercent = scroll.Current.VerticalScrollPercent; } catch { }
            }
            if (rows.Count > 0) break;
        }
        return rows;
    }
    static void Pause(Stopwatch budget, int deadline, int milliseconds) {
        int remaining = deadline - (int)budget.ElapsedMilliseconds;
        if (remaining > 0) System.Threading.Thread.Sleep(Math.Min(milliseconds, remaining));
    }
    static ScrollPattern GridScroll(AutomationElement grid) {
        object pattern;
        if (grid.TryGetCurrentPattern(ScrollPattern.Pattern, out pattern)) return (ScrollPattern)pattern;
        // Some providers put scrolling on a child viewer. Never scroll an
        // ancestor/queue, which could change the selected order.
        var children = grid.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.IsScrollPatternAvailableProperty, true));
        foreach (AutomationElement child in children) if (!child.Current.IsOffscreen && child.TryGetCurrentPattern(ScrollPattern.Pattern, out pattern)) return (ScrollPattern)pattern;
        return null;
    }
    static bool CompleteGrid(GridInfo info) {
        // An empty provider gives no evidence that all detail rows were read.
        return info.rowCount > 0 && info.rowCount <= 512 && info.rows.Count == info.rowCount;
    }
    static bool HasPon(GridInfo info) { return info.rows.Any(r => PonTitle(r.title) && ValidPon(r.value)); }
    static void DescribeViewport(GridViewport view, AutomationElement element, ScrollPattern scroll) {
        try {
            var rect = element.Current.BoundingRectangle;
            if (!rect.IsEmpty) view.bounds = new { x = rect.X, y = rect.Y, width = rect.Width, height = rect.Height };
            if (scroll != null) {
                view.verticalPercent = scroll.Current.VerticalScrollPercent;
                view.horizontalPercent = scroll.Current.HorizontalScrollPercent;
                view.verticalViewSize = scroll.Current.VerticalViewSize;
            }
        } catch (Exception error) { view.error = error.GetType().Name + ": " + error.Message; }
    }
    static IEnumerable<int> ViewportRows(int count, double percent, double size) {
        if (count <= 0) yield break;
        // The two-row margin can be entirely virtualized. Starting there
        // spends the three-miss allowance before reaching the first full row.
        // Probe the interior first, then expand to both edges of this page.
        bool measured = size > 0 && size <= 100;
        double visible = measured ? count * size / 100 : Math.Min(count, 32);
        double top = percent >= 0 && percent <= 100 ? (count - visible) * percent / 100 : 0;
        int first = Math.Max(0, (int)Math.Floor(top) - 2);
        int end = Math.Min(count, (int)Math.Ceiling(top + visible) + 2);
        int center = Math.Min(count - 1, (int)Math.Floor(top + visible / 2));
        yield return center;
        for (int offset = 1; center - offset >= first || center + offset < end; offset++) {
            if (center - offset >= first) yield return center - offset;
            if (center + offset < end) yield return center + offset;
        }
    }
    static void IndexedViewport(AutomationElement element, GridInfo info, ScrollPattern scroll, string stage, Stopwatch budget, int deadline) {
        // Retry AFTER scrolling. Some providers expose neither tree children nor
        // offscreen indexed cells. Do not abandon them because rows 0..2 were
        // unreadable while the viewport was at the bottom.
        var view = new GridViewport { stage = stage, view = "indexed-viewport", elapsedMs = (int)budget.ElapsedMilliseconds };
        info.viewports.Add(view); DescribeViewport(view, element, scroll);
        var found = new List<int>(); object pattern;
        try {
            if (!element.TryGetCurrentPattern(GridPattern.Pattern, out pattern)) return;
            var grid = (GridPattern)pattern;
            int count = Math.Min(grid.Current.RowCount, 512);
            if (grid.Current.ColumnCount != 2) return;
            // GetItem itself can scroll DevExpress grids, even when it returns
            // null. Probe only near this viewport, allow realization to settle,
            // and stop after three misses instead of racing through every row.
            int failures = 0;
            foreach (int row in ViewportRows(count, view.verticalPercent, view.verticalViewSize)) {
                if (HasPon(info) || budget.ElapsedMilliseconds >= deadline) break;
                view.probes++;
                try {
                    var title = grid.GetItem(row, 0); var value = grid.GetItem(row, 1);
                    if (title == null || value == null) {
                        int missing = (title == null ? 1 : 0) + (value == null ? 1 : 0); view.nullCells += missing; info.nullCells += missing;
                        Pause(budget, deadline, 500); view.retries++;
                        // Refresh peers after the provider's implicit scroll;
                        // this can also recover the PON from a newly drawn row.
                        CaptureRows(element, info, scroll, stage + "-settled-" + row, budget, deadline, false);
                        if (HasPon(info) || budget.ElapsedMilliseconds >= deadline) break;
                        title = grid.GetItem(row, 0); value = grid.GetItem(row, 1);
                        if (title == null || value == null) {
                            missing = (title == null ? 1 : 0) + (value == null ? 1 : 0); view.nullCells += missing; info.nullCells += missing;
                            if (++failures >= 3) break;
                            continue;
                        }
                    }
                    // An indexed provider may realize offscreen rows as a side
                    // effect. The row index still comes from GetItem, not pixels.
                    AddRow(info, row, CellText(title), CellText(value)); found.Add(row); view.cells += 2; failures = 0;
                } catch (Exception error) { info.rowFailures++; if (view.error == "") view.error = error.GetType().Name + ": " + error.Message; if (++failures >= 3) break; }
            }
        } catch (Exception error) { view.error = error.GetType().Name + ": " + error.Message; }
        finally {
            view.rows = found.Count; view.visibleRows = found.ToArray(); view.limited = budget.ElapsedMilliseconds >= deadline;
            try { if (scroll != null) view.verticalAfterProbe = scroll.Current.VerticalScrollPercent; } catch { }
        }
    }
    static ControlInfo PointCell(AutomationElement hit, string gridId, int pid) {
        ControlInfo cell = null;
        // A screen point can hit an overlay or another Framework window. Require
        // the exact grid in its ancestor chain, not just a matching process/label.
        for (int depth = 0; hit != null && depth < 24; depth++) {
            if (hit.Current.ProcessId != pid || hit.Current.IsPassword) return null;
            if (Id(hit) == gridId) return cell;
            var item = Read(hit);
            if (item != null && !item.offscreen && GridCellName.IsMatch(item.name ?? "")) cell = item;
            hit = TreeWalker.RawViewWalker.GetParent(hit);
        }
        return null;
    }
    static void PointViewport(AutomationElement element, GridInfo info, ScrollPattern scroll, string stage, Stopwatch budget, int deadline) {
        var view = new GridViewport { stage = stage, view = "point", elapsedMs = (int)budget.ElapsedMilliseconds };
        info.viewports.Add(view); DescribeViewport(view, element, scroll);
        var cells = new Dictionary<int, Dictionary<int, string>>(); var seen = new HashSet<string>(); var hits = new HashSet<string>();
        try {
            var bounds = element.Current.BoundingRectangle; int pid = element.Current.ProcessId; string gridId = Id(element);
            if (bounds.IsEmpty || bounds.Width < 4 || bounds.Height < 4 || element.Current.IsOffscreen) { view.error = "The selected detail grid has no visible screen area."; return; }
            // Read-only hit testing, never mouse input/OCR. Recompute bounds on
            // each viewport so moves/resizes and display scaling are respected.
            // Sampling both sides of the grid tolerates uneven column widths.
            double[] columns = { 0.08, 0.25, 0.45, 0.65, 0.85, 0.96 };
            for (double y = bounds.Top + 4; y < bounds.Bottom - 2 && view.probes < 900 && !HasPon(info) && budget.ElapsedMilliseconds < deadline; y += 8) {
                foreach (double fraction in columns) {
                    if (budget.ElapsedMilliseconds >= deadline || view.probes >= 900) break;
                    view.probes++;
                    var hit = AutomationElement.FromPoint(new System.Windows.Point(bounds.Left + bounds.Width * fraction, y));
                    if (hit == null || !hits.Add(Id(hit))) continue;
                    var cell = PointCell(hit, gridId, pid);
                    if (cell == null) {
                        view.rejected++;
                        // Log the rejected shape to distinguish an empty data
                        // presenter from occlusion, without reading another PID.
                        if (view.sample.Count < 16) {
                            bool sameProcess = hit.Current.ProcessId == pid;
                            var rejected = sameProcess ? Read(hit) : null;
                            view.sample.Add(new { accepted = false, sameProcess = sameProcess, name = rejected == null ? "" : rejected.name,
                                automationId = rejected == null ? "" : rejected.automationId, type = rejected == null ? "" : rejected.type });
                        }
                        continue;
                    }
                    if (!seen.Add(cell.id)) continue;
                    var match = GridCellName.Match(cell.name ?? ""); int row, col;
                    if (!Int32.TryParse(match.Groups[1].Value, out row) || !Int32.TryParse(match.Groups[2].Value, out col) || row < 0 || row >= Math.Min(info.rowCount, 512) || col < 0 || col > 1) continue;
                    string value = String.IsNullOrWhiteSpace(cell.value) ? Trim(match.Groups[3].Value) : Trim(cell.value);
                    if (!cells.ContainsKey(row)) cells[row] = new Dictionary<int, string>();
                    cells[row][col] = value; view.cells++;
                    if (view.sample.Count < 16) view.sample.Add(new { row = row, column = col, name = cell.name, automationId = cell.automationId });
                    if (cells[row].ContainsKey(0) && cells[row].ContainsKey(1)) AddRow(info, row, cells[row][0], cells[row][1]);
                }
            }
        } catch (Exception error) { view.error = error.GetType().Name + ": " + error.Message; }
        finally {
            view.visibleRows = cells.Where(c => c.Value.ContainsKey(0) && c.Value.ContainsKey(1)).Select(c => c.Key).OrderBy(i => i).ToArray();
            view.rows = view.visibleRows.Length; view.limited = view.probes >= 900 || budget.ElapsedMilliseconds >= deadline;
        }
    }
    static void RecoverViewport(AutomationElement element, GridInfo info, ScrollPattern scroll, string stage, Stopwatch budget, int deadline, int handle) {
        int before = info.rows.Count;
        IndexedViewport(element, info, scroll, stage, budget, Math.Min(deadline, (int)budget.ElapsedMilliseconds + 2200));
        var indexed = info.viewports.Last(v => v.stage == stage && v.view == "indexed-viewport");
        if (HasPon(info)) return;
        // Keep page progression anchored to the viewport being inspected. A
        // failed GetItem call must not skip the remaining pages by leaving the
        // provider at the bottom, as observed in the eOrder diagnostic.
        if (scroll != null && indexed.verticalPercent >= 0) {
            try {
                if (Math.Abs(scroll.Current.VerticalScrollPercent - indexed.verticalPercent) > 0.001) {
                    scroll.SetScrollPercent(ScrollPattern.NoScroll, indexed.verticalPercent);
                    Pause(budget, deadline, 400); indexed.viewportRestore = "restored";
                }
                indexed.verticalAfterRecovery = scroll.Current.VerticalScrollPercent;
                if (Math.Abs(indexed.verticalAfterRecovery - indexed.verticalPercent) > 0.1) throw new InvalidOperationException("The detail grid did not return to the page being inspected.");
            } catch (Exception error) { indexed.viewportRestore = "failed"; throw new InvalidOperationException("Could not restore the scan page after indexed reads: " + error.Message); }
        }
        if (info.rows.Count > before || budget.ElapsedMilliseconds >= deadline) return;
        if (info.activation == "not-needed") {
            info.activation = SetForegroundWindow(new IntPtr(handle)) ? "foreground-request-accepted" : "foreground-request-denied";
            Pause(budget, deadline, 250);
        }
        PointViewport(element, info, scroll, stage, budget, Math.Min(deadline, (int)budget.ElapsedMilliseconds + 2200));
    }
    static void ReviewPosition(AutomationElement element, GridInfo info, ScrollPattern scroll, Stopwatch budget, int deadline) {
        if (scroll == null || !scroll.Current.VerticallyScrollable) return;
        // The technician wants the useful section left visible, not a restoration
        // to the starting viewport. Only move this already identified detail grid.
        try {
            scroll.SetScrollPercent(ScrollPattern.NoScroll, 100);
            Pause(budget, deadline, 500);
            for (int step = 0; step <= 24 && budget.ElapsedMilliseconds < deadline; step++) {
                var visible = CaptureRows(element, info, scroll, "review-" + step, budget, deadline, step == 0);
                if (visible.Any(FillAnchor)) {
                    info.anchorVisible = true; info.reviewPosition = "rxfill-visible"; return;
                }
                double before = scroll.Current.VerticalScrollPercent;
                if (before <= 0 || step == 24) break;
                scroll.Scroll(ScrollAmount.NoAmount, ScrollAmount.SmallDecrement);
                Pause(budget, deadline, 500);
                if (Math.Abs(scroll.Current.VerticalScrollPercent - before) < 0.001) break;
            }
        } catch (Exception error) { info.issues.Add("Review-position scan: " + error.GetType().Name + ": " + error.Message); }
        // If the anchor is absent/unreadable, bottom is an acceptable fallback.
        try {
            scroll.SetScrollPercent(ScrollPattern.NoScroll, 100);
            Pause(budget, deadline, 350);
            info.reviewPosition = scroll.Current.VerticalScrollPercent >= 99.9 ? "bottom" : "unconfirmed";
        } catch (Exception error) { info.reviewPosition = "unconfirmed"; info.issues.Add("Could not leave the details at the bottom: " + error.GetType().Name); }
    }
    static AutomationElement RefreshGrid(WindowInfo window) {
        // Reacquire only inside the remembered top-level window. UIA peers can
        // have new runtime IDs after a provider rebuild; don't reuse the old one
        // or accept hidden wizard pages/triage grids with the same automation ID.
        using (var process = Process.GetProcessById(window.pid)) {
            if (process.StartTime.ToUniversalTime().Ticks.ToString() != window.started) throw new InvalidOperationException("Entry process was replaced during recovery.");
        }
        var root = AutomationElement.FromHandle(new IntPtr(window.handle));
        if (root == null || root.Current.ProcessId != window.pid || Id(root) != window.id || root.Current.IsOffscreen)
            throw new InvalidOperationException("Entry window changed during recovery.");
        var matches = new List<AutomationElement>();
        var candidates = root.FindAll(TreeScope.Descendants, new AndCondition(
            new PropertyCondition(AutomationElement.AutomationIdProperty, "ERxGrid"),
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.DataGrid)));
        foreach (AutomationElement candidate in candidates) {
            var next = candidate; bool open = false, reachedRoot = false, requestGridView = false;
            for (int depth = 0; next != null && depth < 32; depth++) {
                var item = Read(next);
                if (item == null || (item.offscreen && !TransparentLayout(item)) || !item.enabled || next.Current.ProcessId != window.pid || item.className == "ERxTriageManagerView" || item.automationId == "ERxTriageManagerView") break;
                if (depth == 1) requestGridView = VisibleClass(item, "ERxGridView");
                open |= OpenView(item) || (depth == 2 && requestGridView && VisibleClass(item, "ErxRequestView"));
                if (item.id == window.id) { reachedRoot = true; break; }
                next = TreeWalker.ControlViewWalker.GetParent(next);
            }
            if (open && reachedRoot) matches.Add(candidate);
        }
        if (matches.Count != 1) throw new InvalidOperationException("Recovery found " + matches.Count + " visible E-Rx detail grids in the entry window. Keep only the intended detail screen open.");
        return matches[0];
    }
    static GridInfo ReadGrid(ControlInfo control, bool expand, bool positionReview, Stopwatch budget, WindowInfo window, bool noActivation, bool fallback) {
        var info = new GridInfo { id = control.id, expanded = expand };
        ScrollPattern scroll = null;
        AccessibilityLease lease = null;
        // A one-shot request must never take focus back from a technician.
        // Keep bounded grid discovery but skip activation and focus recovery.
        int handle = window.handle;
        bool receivedOnly = false;
        if (noActivation) info.activation = "suppressed";
        int readDeadline = Math.Min(26000, (int)budget.ElapsedMilliseconds + 22000);
        int reviewDeadline = Math.Min(34000, readDeadline + 8000);
        try {
            info.patterns = control.element.GetSupportedPatterns().Select(p => p.ProgrammaticName).ToArray();
            object pattern;
            GridPattern grid = control.element.TryGetCurrentPattern(GridPattern.Pattern, out pattern) ? (GridPattern)pattern : null;
            if (grid != null) { info.rowCount = grid.Current.RowCount; info.columnCount = grid.Current.ColumnCount; }
            scroll = GridScroll(control.element);
            CaptureRows(control.element, info, scroll, "initial", budget, readDeadline, expand); info.initialRows = info.rows.Count;
            if (!expand) return info;
            if (fallback && info.initialRows == 0 && info.columnCount == 2) {
                // Opaque provider with a usable current queue header. Start the
                // read-only time lookup now. Explicit window selection retains
                // the full PON recovery, as does the one-shot processing path.
                receivedOnly = true;
                return info;
            }
            if (!noActivation && info.initialRows == 0 && info.rowCount > 0 && info.columnCount == 2) {
                // Only an empty provider needs this fallback; normal fast scans
                // don't change accessibility settings or start an extra process.
                lease = AccessibilityLease.Start(info.accessibility);
                if (info.accessibility.active == true) {
                    info.method += " + accessibility refresh";
                    info.activation = SetForegroundWindow(new IntPtr(handle)) ? "foreground-request-accepted" : "foreground-request-denied";
                    Pause(budget, readDeadline, 350);
                    control.element = RefreshGrid(window);
                    info.accessibility.refreshedGridId = Id(control.element);
                    try {
                        if (control.element.Current.IsKeyboardFocusable) { control.element.SetFocus(); info.accessibility.focus = "requested"; }
                        else info.accessibility.focus = "not-focusable";
                    } catch (Exception error) { info.accessibility.focus = "unavailable: " + error.GetType().Name; }
                    scroll = GridScroll(control.element);
                    grid = control.element.TryGetCurrentPattern(GridPattern.Pattern, out pattern) ? (GridPattern)pattern : null;
                    if (grid != null) { info.rowCount = grid.Current.RowCount; info.columnCount = grid.Current.ColumnCount; }
                    CaptureRows(control.element, info, scroll, "accessibility-refresh", budget, readDeadline, true);
                }
            }
            if (info.rows.Count == 0) {
                info.method += " + viewport recovery";
                RecoverViewport(control.element, info, scroll, "initial-recovery", budget, readDeadline, handle);
            }
            // The pattern fetched right after accessibility refresh can be
            // momentarily unavailable while the provider rebuilds (Dec 11
            // captures on build 2b692172: patterns+columnCount from the
            // initial element, refreshedGridId set, yet the sweep never ran).
            // Requery even a non-null pattern after a completely empty
            // read. Only replace it with a pattern from this same element.
            if (!HasPon(info) && (grid == null || info.rows.Count == 0) && budget.ElapsedMilliseconds < readDeadline) {
                if (control.element.TryGetCurrentPattern(GridPattern.Pattern, out pattern)) {
                    grid = (GridPattern)pattern;
                    info.rowCount = grid.Current.RowCount; info.columnCount = grid.Current.ColumnCount;
                }
            }
            // Direct GridPattern enumeration must also run when tree/point
            // recovery found ZERO rows: that is exactly the phenotype where
            // cells exist only through the provider (Dec 11 captures: 86-96
            // advertised rows, 0 extracted, 60 null cells). Gating this on
            // rows>0 made the sweep dead code in the failing case. The loop
            // stays bounded by readDeadline and the consecutive-failure cap.
            if (!HasPon(info) && grid != null && info.columnCount == 2) {
                int consecutiveFailures = 0;
                for (int row = 0; row < Math.Min(info.rowCount, 512) && !HasPon(info) && budget.ElapsedMilliseconds < readDeadline; row++) {
                    try {
                        AutomationElement title = null, value = null;
                        for (int attempt = 0; attempt < 2 && budget.ElapsedMilliseconds < readDeadline; attempt++) {
                            // Count actual probes, including throws. A skipped
                            // loop or a retry must not claim another row.
                            if (attempt == 0) {
                                info.gridSweepRowsAttempted++;
                                if (info.gridSweepRowsAttempted == 1) info.method += " + GridPattern + refreshed accessibility snapshots";
                            }
                            title = grid.GetItem(row, 0); value = grid.GetItem(row, 1);
                            if (title != null && value != null) break;
                            info.nullCells += (title == null ? 1 : 0) + (value == null ? 1 : 0);
                            Pause(budget, readDeadline, 200);
                        }
                        if (title == null || value == null) throw new InvalidOperationException("GridPattern returned no cell after retry at row " + row + ".");
                        foreach (var cell in new[] { title, value }) {
                            if (cell.TryGetCurrentPattern(VirtualizedItemPattern.Pattern, out pattern)) ((VirtualizedItemPattern)pattern).Realize();
                        }
                        AddRow(info, row, CellText(title), CellText(value)); consecutiveFailures = 0;
                    } catch (Exception error) {
                        info.rowFailures++;
                        if (++consecutiveFailures == 1) info.issues.Add("GridPattern row " + row + ": " + error.GetType().Name + ": " + error.Message);
                        if (consecutiveFailures >= 3) break;
                    }
                }
            }
            // Preserve the no-scroll behavior for an explicitly empty provider.
            if (!HasPon(info) && info.rowCount != 0 && !CompleteGrid(info) && scroll != null && scroll.Current.VerticallyScrollable && budget.ElapsedMilliseconds < readDeadline) {
                info.method += " + settled scroll";
                scroll.SetScrollPercent(ScrollPattern.NoScroll, 0);
                Pause(budget, readDeadline, 350);
                for (int page = 0; page < 40 && !HasPon(info) && budget.ElapsedMilliseconds < readDeadline; page++) {
                    int previousRowCount = info.rows.Count;
                    var visible = CaptureRows(control.element, info, scroll, "page-" + page, budget, readDeadline, true); info.pages++;
                    // A scroll can advance while the accessibility tree keeps
                    // returning the first page. Try the current viewport directly.
                    bool stale = page > 0 && visible.Count > 0 && previousRowCount == info.rows.Count && !CompleteGrid(info) && !HasPon(info);
                    if (stale) info.staleGridPages++;
                    if ((visible.Count == 0 || stale) && !HasPon(info)) RecoverViewport(control.element, info, scroll, "page-" + page + "-recovery", budget, readDeadline, handle);
                    if (HasPon(info)) break;
                    double before = scroll.Current.VerticalScrollPercent;
                    if (before >= 99.99) break;
                    scroll.Scroll(ScrollAmount.NoAmount, ScrollAmount.LargeIncrement);
                    Pause(budget, readDeadline, 350);
                    if (Math.Abs(scroll.Current.VerticalScrollPercent - before) < 0.001) { info.issues.Add("Detail grid did not advance when scrolled."); break; }
                }
            }
        } catch (Exception error) { info.issues.Add("Detail grid inspection failed: " + error.GetType().Name + ": " + error.Message); }
        finally {
            if (expand && positionReview) {
                try { ReviewPosition(control.element, info, scroll, budget, reviewDeadline); }
                catch (Exception error) { info.issues.Add("Review-position unavailable: " + error.GetType().Name); }
            }
            try { if (scroll != null) info.finalVerticalPercent = scroll.Current.VerticalScrollPercent; } catch { }
            if (lease != null) {
                info.accessibility.rowsRecovered = info.rows.Count > 0 && info.accessibility.active == true;
                lease.Dispose();
                if (info.accessibility.cleanup == "restore-failed" || info.accessibility.cleanup == "guardian-pending")
                    info.issues.Add("Temporary accessibility setting cleanup: " + info.accessibility.cleanup + ". " + info.accessibility.error);
            }
            info.complete = CompleteGrid(info);
            info.ponFound = HasPon(info);
            info.ponCandidates = info.rows.Where(r => PonTitle(r.title)).Select(r => (object)new { index = r.index, title = r.title, value = r.value,
                accepted = ValidPon(r.value), reason = ValidPon(r.value) ? "accepted" : String.IsNullOrWhiteSpace(r.value) ? "empty-value" : "unsupported-identifier-format" }).ToList();
            info.stopReason = receivedOnly ? "received-time-lookup" : info.ponFound ? "pon-found" : !expand ? "not-expanded" : info.complete ? "all-rows-read-no-pon" : "provider-or-scan-limit";
            if (expand && !info.ponFound && !info.complete) info.issues.Add("PON not found. Read " + info.rows.Count + " of " + info.rowCount + " advertised detail rows; see viewport samples, null-cell counts and provider errors.");
            info.rows = info.rows.OrderBy(r => r.index).ToList();
        }
        return info;
    }
    static object FieldInfo(WindowInfo window, ControlInfo control, bool manual) {
        return new { id = control.id, value = control.value, label = Label(control), pid = window.pid,
            started = window.started, window = window.id, handle = window.handle, manual = manual };
    }
    // One explicit, foreground-only NewRx transition. Never use focus, keyboard
    // shortcuts, mouse coordinates or the wizard's NextButton to advance.
    public sealed class QueueBinding {
        public string wizard, wizardParent, page, grid, button, folder, received, pon, messageId, sender, facility;
        public int ponRow, messageRow, senderRow;
    }
    static bool QueueChild(ControlInfo node, string ancestor, Dictionary<string, ControlInfo> nodes) {
        for (int i = 0; i < 32 && node != null && !node.hidden && !node.inTriage && !node.offscreen; i++) {
            if (node.id == ancestor) return true;
            if (!nodes.TryGetValue(node.parentId, out node)) break;
        }
        return false;
    }
    static ControlInfo[] ActiveControls(WindowInfo window) {
        return window.controls.Where(c => !c.hidden && !c.offscreen && !c.inTriage && c.inOpenErx).ToArray();
    }
    static bool QueueWizard(ControlInfo c) {
        return c.className == "ERxWorkQueueWizardView" || c.automationId == "ERxWorkQueueWizardView";
    }
    static string QueueField(IEnumerable<ControlInfo> controls, string name) {
        var values = controls.Where(c => MatchesName(c, name)).Select(c => Trim(c.value)).Where(v => v.Length > 0);
        if (name == "MessageReceivedTextbox") {
            values = values.Select(v => DateTime.ParseExact(v, new[] { "M/d/yyyy H:mm:ss", "M/d/yyyy h:mm:ss tt" },
                CultureInfo.InvariantCulture, DateTimeStyles.AllowWhiteSpaces).ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture));
        }
        return values.Distinct().Single();
    }
    static bool QueueCaption(ControlInfo button, string name, string caption, EntryWindow entry, string wizard) {
        var element = button.element;
        var current = element.Current;
        if (current.ControlType != ControlType.Button || current.Name != name || current.IsOffscreen ||
            !WorkflowWithin(element, wizard, entry) || WizardButtonText(element, entry) != "_" + caption) return false;
        // An unexpected second visible caption must not be ignored by the
        // observer's fixed-label allowlist.
        var text = element.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Text));
        foreach (AutomationElement child in text) {
            if (!child.Current.IsOffscreen && Trim(child.Current.Name).TrimStart('_') != caption) return false;
        }
        return true;
    }
    static bool QueueUnobstructed(EntryWindow entry, string testProcess) {
        if (entry == null || GetForegroundWindow() != new IntPtr(entry.handle) || NotResponding(entry, testProcess)) return false;
        var root = RememberedRoot(entry, testProcess);
        return root.Current.IsEnabled && Text(Map(Json.DeserializeObject(Serialize(OrdinaryPreview(entry))))["code"]) == "NONE";
    }
    // WPF can host a modal alongside the wizard in the same HWND. An owned
    // top-level dialog check alone misses these and visible warning banners.
    // The VB6 MDI host exposes ordinary child forms as UIA Windows. Only
    // recognize the direct host of the one visible wizard and its optional
    // inert background form. Never exempt a subtree, a caption or all MDI windows.
    static bool MatchesQueueHost(WindowInfo window, ControlInfo[] visible, ControlInfo[] nested) {
        if (window.incomplete || nested.Length > 2) return false;
        var roots = visible.Where(c => c.id == window.id).ToArray();
        if (roots.Length != 1 || roots[0].className != "ThunderRT6MDIForm" || roots[0].type != "ControlType.Window" || !roots[0].enabled) return false;
        var clients = visible.Where(c => c.className == "MDIClient").ToArray();
        if (clients.Length != 1 || clients[0].type != "ControlType.Pane" || clients[0].parentId != window.id || !clients[0].enabled) return false;
        var wizards = visible.Where(QueueWizard).ToArray();
        if (wizards.Length != 1 || !wizards[0].enabled || !wizards[0].inOpenErx || wizards[0].inTriage || wizards[0].type != "ControlType.Custom") return false;
        var forms = visible.Where(c => c.parentId == clients[0].id).ToArray();
        if (forms.Length != nested.Length || nested.Any(c => c.parentId != clients[0].id ||
            c.className != "ThunderRT6FormDC" || c.inTriage || c.inOpenErx)) return false;
        if (nested.Count(c => c.enabled) != 1 || nested.Single(c => c.enabled).id != wizards[0].parentId) return false;
        foreach (var form in nested) {
            var children = visible.Where(c => c.parentId == form.id).ToArray();
            if (form.enabled) {
                if (children.Length != 2 || children.Count(c => c.type == "ControlType.TitleBar") != 1) return false;
            } else {
                if (children.Length != 2 || children.Any(c => c.enabled || c.type != "ControlType.Pane" ||
                    c.className != "ThunderRT6PictureBoxDC" || visible.Any(d => d.parentId == c.id))) return false;
            }
        }
        return true;
    }
    // A fixed category can be shared. Never put UI text into a hold reason.
    public static string QueueBlocker(WindowInfo window) {
        var visible = window.controls.Where(c => !c.hidden && !c.offscreen).ToArray();
        var children = visible.Where(c => c.id != window.id).ToArray();
        const string dialogs = @"(?:Modal|Dialog|MessageBox|ERxRefuseRequestView|ConfirmPrinterView|FrameworkEcmPopup)";
        foreach (var c in children) {
            if (MatchesName(c, "EPCSMessageTextbox")) return "EPCS_WARNING";
            if (MatchesName(c, "HL7WarningTextbox")) return "HL7_WARNING";
            if (Regex.IsMatch(c.className ?? "", dialogs, RegexOptions.IgnoreCase) ||
                Regex.IsMatch(c.automationId ?? "", dialogs, RegexOptions.IgnoreCase)) return "DIALOG";
        }
        var nested = children.Where(c => c.type == "ControlType.Window").ToArray();
        if (nested.Length == 0) return null;
        if (visible.Any(c => String.IsNullOrEmpty(c.id)) || visible.Select(c => c.id).Distinct().Count() != visible.Length ||
            !MatchesQueueHost(window, visible, nested)) return "NESTED_WINDOW";
        return null;
    }
    static bool QueueBlocked(WindowInfo window) { return QueueBlocker(window) != null; }
    static bool ContradictsQueue(WindowInfo window, QueueBinding expected) {
        return ActiveControls(window).Any(c => Pon(c) != "" && Pon(c) != expected.pon) ||
            window.grids.SelectMany(g => g.rows).Any(row =>
                (PonTitle(row.title) && Trim(row.value) != expected.pon) ||
                (Trim(row.title) == "Message ID" && Trim(row.value) != expected.messageId) ||
                (Trim(row.title) == "Sender ID" && Trim(row.value) != expected.sender) ||
                (expected.facility != null && Trim(row.title) == "Facility ID" && Trim(row.value) != expected.facility));
    }
    static QueueBinding BindQueue(DesktopSnapshot snapshot, string pon, string testProcess, out ControlInfo process, out string hold) {
        process = null;
        hold = "FOCUS_REQUIRED";
        try {
            var entry = snapshot.entryWindow;
            if (!ValidPon(pon) || snapshot.entryUnavailable || !QueueUnobstructed(entry, testProcess)) return null;
            hold = "WINDOW_CHANGED";
            var window = snapshot.windows.Single();
            if (!window.openErx || window.incomplete || window.id != entry.id || window.handle != entry.handle || window.pid != entry.pid) return null;
            hold = "QUEUE_LAYOUT";
            var active = ActiveControls(window);
            var nodes = active.ToDictionary(c => c.id);
            var wizard = active.Single(QueueWizard);
            var page = active.Single(c => WorkflowPage(c.automationId, c.name, c.className) != "");
            if (!wizard.enabled || !page.enabled || page.parentId != wizard.id || page.className != "ERxWorkQueueView" ||
                page.automationId != "WorkQueueView" || !WorkflowWithin(wizard.element, entry.id, entry)) return null;
            hold = "QUEUE_WARNING";
            if (QueueBlocked(window)) return null;
            hold = "QUEUE_FOLDER";
            var fields = active.Where(c => QueueChild(c, page.id, nodes)).ToArray();
            string folder = QueueField(fields, "CurrentFolder");
            if (!Regex.IsMatch(folder, @"^(?:Process|Sweep)\s*-\s*[A-Za-z0-9]{1,12}$")) return null;
            hold = "NOT_NEWRX";
            if (QueueField(fields, "MessageTypeTextbox") != "New Prescription Request") return null;
            hold = "QUEUE_BUTTONS";
            var buttons = active.Where(c => c.type == "ControlType.Button" && c.parentId == wizard.id).ToArray();
            if (buttons.Length != 3) return null;
            var back = buttons.Single(c => c.name == "BackButton");
            if (!back.enabled || !QueueCaption(back, "BackButton", "Process Request", entry, wizard.id) ||
                !QueueCaption(buttons.Single(c => c.name == "NextButton"), "NextButton", "Refuse Request", entry, wizard.id) ||
                !QueueCaption(buttons.Single(c => c.name == "CancelButton"), "CancelButton", "Quit", entry, wizard.id)) return null;
            object pattern;
            if (!back.element.TryGetCurrentPattern(InvokePattern.Pattern, out pattern) || !(pattern is InvokePattern)) return null;
            hold = "QUEUE_GRID";
            var grid = window.grids.Single();
            if (grid.columnCount != 2 || grid.rowCount <= 0 || grid.rowCount > 512 ||
                grid.accessibility.cleanup == "restore-failed" || grid.accessibility.cleanup == "guardian-pending") return null;
            var table = fields.Single(c => c.enabled && c.id == grid.id && c.automationId == "ERxGrid" && c.type == "ControlType.DataGrid");
            if (!WorkflowWithin(table.element, page.id, entry)) return null;
            hold = "QUEUE_IDENTITY";
            var number = grid.rows.Single(r => PonTitle(r.title));
            var message = grid.rows.Single(r => Trim(r.title) == "Message ID");
            var sender = grid.rows.Single(r => Trim(r.title) == "Sender ID");
            if (Trim(number.value) != pon || Trim(message.value) == "" || Trim(sender.value) == "" ||
                active.Any(c => Pon(c) != "" && Pon(c) != pon)) return null;
            hold = "QUEUE_HEADER";
            process = back;
            return new QueueBinding { wizard = wizard.id, wizardParent = wizard.parentId, page = page.id, grid = table.id, button = back.id, folder = folder,
                received = QueueField(fields, "MessageReceivedTextbox"), pon = pon, ponRow = number.index, messageRow = message.index,
                senderRow = sender.index, messageId = Trim(message.value), sender = Trim(sender.value),
                facility = grid.rows.Where(r => Trim(r.title) == "Facility ID").Select(r => Trim(r.value)).Distinct().SingleOrDefault() };
        } catch { return null; }
    }
    // Distinguish inaccessible metadata from contradictory evidence. Never
    // forward cell text, grid IDs, process IDs, names or exception messages.
    // A provider can expose GridPattern on both a view and its grid. Treat
    // distinct IDs as a conflict unless BOTH providers independently resolve
    // ALL six coordinates to identical elements on the same raw tree path.
    // This state lives for one recheck only and is never serialized.
    sealed class GridProof {
        public string owner, relation;
        public int verified;
        public bool refreshed;
    }
    // Read failures are distinct from a provider explicitly reporting false.
    // Do not inspect a foreign or protected provider for diagnostics.
    static string GridState(AutomationElement cell, AutomationElement owner, EntryWindow entry, QueueRecheck held) {
        held.cellCheck = "OWNER_STATE_READ";
        var state = owner.Current;
        if (state.ProcessId != entry.pid) return "OWNER_PROCESS";
        if (state.IsPassword || state.ClassName == "ERxTriageManagerView" ||
            state.AutomationId == "ERxTriageManagerView") return "OWNER_PROTECTED";
        var type = state.ControlType;
        var id = state.AutomationId;
        held.ownerRole = id == "ERxTableView" ? "ERX_TABLE_VIEW" :
            id == "ERxGrid" ? "ERX_GRID" : id == "ERxGridView" ? "ERX_GRID_VIEW" :
            type == ControlType.DataGrid ? "GRID" : type == ControlType.Table ? "TABLE" :
            type == ControlType.DataItem ? "ITEM" : type == ControlType.Custom ? "CUSTOM" :
            type == ControlType.Pane ? "PANE" : "OTHER";
        if (held.visibleIdentity != "ALL_MATCH") return "OWNER_IDENTITY";
        if (!state.IsEnabled) return "OWNER_DISABLED";
        bool hidden = state.IsOffscreen;
        held.cellCheck = "CELL_STATE_READ";
        var item = cell.Current;
        if (item.ProcessId != entry.pid) return "CELL_PROCESS";
        if (item.IsPassword || item.ClassName == "ERxTriageManagerView" ||
            item.AutomationId == "ERxTriageManagerView") return "CELL_PROTECTED";
        if (!item.IsEnabled) return "CELL_DISABLED";
        if (item.IsOffscreen) return "CELL_OFFSCREEN";
        return hidden ? "OWNER_OFFSCREEN" : null;
    }
    static bool SameGridView(AutomationElement cell, AutomationElement owner, string ownerId,
        QueueBinding bound, GridPattern source, int row, int column, EntryWindow entry, QueueRecheck held, GridProof proof) {
        held.cellCheck = "OWNER_MISMATCH";
        if (ownerId == Id(cell)) { held.ownerPath = "SELF"; return false; }
        var failure = GridState(cell, owner, entry, held);
        // Some virtualized peers can still be settling after GetItem. Allow
        // one read-only refresh per request, never a second invocation. Both
        // runtime identities, the coordinate and unit spans must survive it.
        if (!proof.refreshed && held.ownerRole == "CUSTOM" &&
            (failure == "OWNER_OFFSCREEN" || failure == "CELL_OFFSCREEN")) {
            proof.refreshed = true;
            held.cellCheck = "OWNER_REFRESH";
            var fresh = source.GetItem(row, column);
            if (fresh == null || !Automation.Compare(fresh, cell)) return false;
            var item = ((GridItemPattern)fresh.GetCurrentPattern(GridItemPattern.Pattern)).Current;
            var parent = item.ContainingGrid;
            if (parent == null || !Automation.Compare(parent, owner) || item.Row != row || item.Column != column ||
                item.RowSpan != 1 || item.ColumnSpan != 1) return false;
            cell = fresh;
            owner = parent;
            failure = GridState(cell, owner, entry, held);
        }
        if (failure != null) {
            held.cellCheck = failure;
            // An unavailable peer is never proof of ownership. Record only
            // fixed structural hints before returning the original hold.
            if (failure == "OWNER_DISABLED" || failure == "OWNER_OFFSCREEN" ||
                failure == "CELL_DISABLED" || failure == "CELL_OFFSCREEN") {
                try {
                    object available = owner.GetCurrentPropertyValue(AutomationElement.IsGridPatternAvailableProperty, true);
                    if (available is bool) held.ownerGrid = (bool)available ? "YES" : "NO";
                    bool pastGrid = false;
                    var cursor = cell;
                    for (int depth = 0; cursor != null && depth < 24; depth++, cursor = TreeWalker.RawViewWalker.GetParent(cursor)) {
                        var cur = cursor.Current;
                        if (cur.ProcessId != entry.pid || cur.IsPassword || cur.ClassName == "ERxTriageManagerView" ||
                            cur.AutomationId == "ERxTriageManagerView") break;
                        var key = Id(cursor);
                        if (key == bound.page) { held.ownerPath = "SEPARATE"; break; }
                        if (key == ownerId) { held.ownerPath = pastGrid ? "OUTER" : "INNER"; break; }
                        if (key == bound.grid) pastGrid = true;
                    }
                } catch { /* optional hints must not replace the hold */ }
            }
            return false;
        }
        held.cellCheck = "OWNER_PATH";
        bool seenGrid = false, seenOwner = false, seenPage = false;
        var node = cell;
        for (int depth = 0; node != null && depth < 24; depth++, node = TreeWalker.RawViewWalker.GetParent(node)) {
            var c = node.Current;
            if (c.ProcessId != entry.pid || c.IsPassword || c.ClassName == "ERxTriageManagerView") return false;
            var id = Id(node);
            if (id == bound.page) { seenPage = true; break; }
            if (id == bound.grid) {
                if (seenGrid || c.ControlType != ControlType.DataGrid || c.AutomationId != "ERxGrid" ||
                    !c.IsEnabled || c.IsOffscreen) return false;
                seenGrid = true;
            } else if (id == ownerId) {
                if (seenOwner) return false;
                seenOwner = true;
                held.ownerPath = seenGrid ? "OUTER" : "INNER";
            } else if (depth > 0 && (c.ControlType == ControlType.DataGrid || c.ControlType == ControlType.Table ||
                Object.Equals(node.GetCurrentPropertyValue(AutomationElement.IsGridPatternAvailableProperty), true))) {
                held.ownerPath = "EXTRA_GRID"; return false;
            }
        }
        if (!seenGrid || !seenOwner || !seenPage) {
            held.ownerPath = !seenGrid ? "NO_TARGET" : !seenOwner ? "SEPARATE" : "NO_PAGE";
            return false;
        }
        held.cellCheck = "OWNER_SET";
        if (proof.owner == null) { proof.owner = ownerId; proof.relation = held.ownerPath; }
        if (proof.owner != ownerId || proof.relation != held.ownerPath) return false;
        held.cellCheck = "OWNER_PATTERN";
        object pattern;
        if (!owner.TryGetCurrentPattern(GridPattern.Pattern, out pattern)) return false;
        var view = (GridPattern)pattern;
        held.cellCheck = "OWNER_SHAPE";
        if (view.Current.ColumnCount != 2 || view.Current.RowCount != source.Current.RowCount) return false;
        held.cellCheck = "OWNER_CELL";
        var paired = view.GetItem(row, column);
        if (paired == null || !Automation.Compare(cell, paired)) return false;
        held.cellCheck = "OWNER_REPEAT";
        var again = source.GetItem(row, column);
        if (again == null || !Automation.Compare(again, paired) || again.Current.ProcessId != entry.pid ||
            again.Current.IsPassword || again.Current.IsOffscreen || !again.Current.IsEnabled) return false;
        var check = ((GridItemPattern)again.GetCurrentPattern(GridItemPattern.Pattern)).Current;
        if (check.Row != row || check.Column != column || check.RowSpan != 1 || check.ColumnSpan != 1 ||
            !Automation.Compare(check.ContainingGrid, owner)) return false;
        if (proof.refreshed) {
            failure = GridState(again, owner, entry, held);
            if (failure != null) { held.cellCheck = failure; return false; }
        }
        proof.verified++;
        held.ownerPath = held.ownerRole = null;
        return true;
    }
    static bool BoundCell(AutomationElement cell, QueueBinding bound, GridPattern source, int row, int column, EntryWindow entry, QueueRecheck held, GridProof proof) {
        string grid = bound.grid;
        bool missingOwner = false;
        var indexed = cell;
        held.cellColumn = column == 0 ? "TITLE" : "VALUE";
        held.cellCheck = "PATTERN_READ";
        object item;
        if (cell.TryGetCurrentPattern(GridItemPattern.Pattern, out item)) {
            held.cellCheck = "COORDINATES";
            var p = ((GridItemPattern)item).Current;
            if (p.Row != row || p.Column != column) return false;
            // Distinguish an omitted provider property from a conflicting owner.
            // Never treat a conflicting reference as missing.
            held.cellCheck = "OWNER_READ";
            var owner = p.ContainingGrid;
            missingOwner = owner == null;
            if (!missingOwner) {
                held.cellCheck = "OWNER_ID";
                var ownerId = Id(owner);
                held.cellCheck = "OWNER_MISMATCH";
                if (ownerId != grid) {
                    if (p.RowSpan != 1 || p.ColumnSpan != 1 ||
                        !SameGridView(cell, owner, ownerId, bound, source, row, column, entry, held, proof)) return false;
                }
            } else {
                // The selected grid must independently prove this exact visible
                // cell. Never substitute visible text for an indexed read.
                held.cellCheck = "OWNER_MISSING";
                if (held.visibleIdentity != "ALL_MATCH" || cell.Current.IsOffscreen ||
                    !cell.Current.IsEnabled || p.RowSpan != 1 || p.ColumnSpan != 1) return false;
                var name = GridCellName.Match(cell.Current.Name ?? "");
                if (name.Success && (name.Groups[1].Value != row.ToString() ||
                    name.Groups[2].Value != column.ToString())) return false;
            }
        } else {
            held.cellCheck = "NAME_FORMAT";
            var match = GridCellName.Match(cell.Current.Name ?? "");
            if (!match.Success) return false;
            held.cellCheck = "NAME_COORDINATES";
            if (match.Groups[1].Value != row.ToString() || match.Groups[2].Value != column.ToString()) return false;
        }
        for (int depth = 0; cell != null && depth < 24; depth++) {
            held.cellCheck = "PROCESS";
            var current = cell.Current;
            if (current.ProcessId != entry.pid) return false;
            held.cellCheck = "PROTECTED_OR_TRIAGE";
            if (current.IsPassword || current.ClassName == "ERxTriageManagerView") return false;
            held.cellCheck = "ANCESTRY";
            if (Id(cell) == grid) {
                held.cellCheck = "GRID_STATE";
                if (current.IsOffscreen || !current.IsEnabled) return false;
                if (missingOwner) {
                    held.cellCheck = "OWNER_RECHECK";
                    if (depth == 0 || current.ControlType != ControlType.DataGrid ||
                        current.AutomationId != "ERxGrid") return false;
                    // Reacquire through the same grid after walking the raw
                    // parent chain. Reject recycling, even with identical text.
                    var again = source.GetItem(row, column);
                    if (again == null || !Automation.Compare(indexed, again)) return false;
                    var check = ((GridItemPattern)again.GetCurrentPattern(GridItemPattern.Pattern)).Current;
                    if (check.Row != row || check.Column != column || check.RowSpan != 1 || check.ColumnSpan != 1 ||
                        again.Current.IsOffscreen || !again.Current.IsEnabled || again.Current.IsPassword ||
                        again.Current.ProcessId != entry.pid) return false;
                    var secondOwner = check.ContainingGrid;
                    if (secondOwner != null && Id(secondOwner) != grid) return false;
                }
                held.cellCheck = held.cellColumn = null;
                return true;
            }
            if (missingOwner) {
                held.cellCheck = "OWNER_NESTED";
                if (current.ControlType == ControlType.DataGrid || current.ControlType == ControlType.Table ||
                    Object.Equals(cell.GetCurrentPropertyValue(AutomationElement.IsGridPatternAvailableProperty), true))
                    return false;
                held.cellCheck = "ANCESTRY";
            }
            cell = TreeWalker.RawViewWalker.GetParent(cell);
        }
        return false;
    }
    // Only fixed labels cross the helper boundary. Set the check before a UIA
    // call so a provider exception identifies the operation without its text.
    sealed class QueueRecheck {
        public bool ok = false, attempted = false, uncertain = false;
        public string code = "QUEUE_CHANGED", queueCheck = "BINDING_READ", queueRow, visibleIdentity, cellColumn, cellCheck, ownerPath, ownerRole, ownerGrid;
    }
    static bool FreshQueueRows(WindowInfo window, QueueBinding bound, EntryWindow entry, QueueRecheck held) {
        held.queueCheck = "GRID_BINDING";
        var table = window.controls.Single(c => c.id == bound.grid).element;
        if (!WorkflowWithin(table, bound.page, entry)) return false;
        // Read only the bound indices. Never rescan another window or advance
        // on the strength of stale rows collected before the network request.
        held.queueCheck = "GRID_PATTERN";
        var grid = (GridPattern)table.GetCurrentPattern(GridPattern.Pattern);
        if (grid.Current.ColumnCount != 2) return false;
        var info = window.grids.Single();
        // This describes the fresh viewport *before* indexed reads. Matching
        // visible text alone never authorizes an invocation.
        held.visibleIdentity = info.id == bound.grid &&
            info.rows.Any(r => r.index == bound.messageRow && Trim(r.title) == "Message ID" && Trim(r.value) == bound.messageId) &&
            info.rows.Any(r => r.index == bound.senderRow && Trim(r.title) == "Sender ID" && Trim(r.value) == bound.sender) &&
            info.rows.Any(r => r.index == bound.ponRow && PonTitle(r.title) && Trim(r.value) == bound.pon)
            ? "ALL_MATCH" : "NOT_CONFIRMED";
        var proof = new GridProof();
        foreach (int index in new[] { bound.messageRow, bound.senderRow, bound.ponRow }) {
            held.queueRow = index == bound.messageRow ? "MESSAGE" : index == bound.senderRow ? "SENDER" : "PON";
            held.queueCheck = "ROW_RANGE";
            if (index < 0 || index >= grid.Current.RowCount) return false;
            held.queueCheck = "ROW_LOOKUP";
            var title = grid.GetItem(index, 0);
            var value = grid.GetItem(index, 1);
            if (title == null || value == null) { held.queueCheck = "ROW_MISSING"; return false; }
            held.queueCheck = "ROW_BINDING";
            if (!BoundCell(title, bound, grid, index, 0, entry, held, proof) ||
                !BoundCell(value, bound, grid, index, 1, entry, held, proof)) return false;
            held.queueCheck = "ROW_READ";
            string label = CellText(title), content = CellText(value);
            held.queueCheck = "ROW_CONFLICT";
            if (info.rows.Any(r => r.index == index && (Trim(r.title) != label || Trim(r.value) != content))) return false;
            AddRow(info, index, label, content);
            held.queueCheck = "ROW_IDENTITY";
            if (index == bound.messageRow && (label != "Message ID" || content != bound.messageId) ||
                index == bound.senderRow && (label != "Sender ID" || content != bound.sender) ||
                index == bound.ponRow && (!PonTitle(label) || content != bound.pon)) return false;
        }
        held.queueRow = null;
        if (proof.owner != null && proof.verified != 6) {
            held.queueCheck = "ROW_BINDING"; held.cellCheck = "OWNER_SET"; return false;
        }
        return true;
    }
    // A stable wizard page proves navigation only. For field discovery require
    // all three source rows together *inside the successor*, never in a
    // retained Work Queue shell. Reuse the two existing scans without scrolling.
    sealed class DestinationRead {
        public string page, grid;
        public Dictionary<string, object> fields = new Dictionary<string, object>();
    }
    static DestinationRead ReadDestination(WindowInfo window, ControlInfo page, QueueBinding expected) {
        var result = new DestinationRead { page = page.id };
        if (window.grids.Count != 1) return result;
        var active = ActiveControls(window);
        var nodes = active.ToDictionary(c => c.id);
        var grid = window.grids[0];
        ControlInfo table;
        if (grid.columnCount != 2 || !nodes.TryGetValue(grid.id, out table) || !QueueChild(table, page.id, nodes) ||
            grid.rows.Count(r => PonTitle(r.title)) != 1 ||
            grid.rows.Count(r => Trim(r.title) == "Message ID") != 1 ||
            grid.rows.Count(r => Trim(r.title) == "Sender ID") != 1 ||
            ContradictsQueue(window, expected)) return result;
        result.grid = grid.id;
        if (WorkflowPage(page.automationId, "", page.className) != "directions") return result;
        foreach (string role in new[] { "sig", "times" }) {
            var matches = active.Where(c => Field(c, role)).ToArray();
            if (matches.Length == 1 && QueueChild(matches[0], page.id, nodes) &&
                SendScopeId(window, matches[0], expected.pon) != null)
                result.fields[role] = FieldInfo(window, matches[0], false);
        }
        return result;
    }
    static string AdvancedPage(EntryWindow entry, string testProcess, QueueBinding expected, out DestinationRead read) {
        read = null;
        if (!QueueUnobstructed(entry, testProcess)) return null;
        var window = Scan(testProcess, false, false, entry).windows.Single();
        if (window.incomplete || !window.openErx || QueueBlocked(window) || ContradictsQueue(window, expected)) return null;
        var active = ActiveControls(window);
        var wizard = active.Single(QueueWizard);
        if (wizard.id != expected.wizard || wizard.parentId != expected.wizardParent) return null;
        var pages = active.Where(c => WorkflowPage(c.automationId, c.name, c.className) != "").ToArray();
        // Some layouts retain WorkQueueView as a shell. Its Process action
        // must have disappeared or changed before a child counts as progress.
        if (active.Any(c => c.type == "ControlType.Button" && c.name == "BackButton" &&
            WizardButtonText(c.element, entry) != "_Back")) return "";
        pages = pages.Where(c => c.id != expected.page).ToArray();
        if (pages.Length != 1 || !pages[0].enabled || !WorkflowWithin(pages[0].element, expected.wizard, entry)) return "";
        var next = WorkflowPage(pages[0].automationId, "", pages[0].className);
        read = ReadDestination(window, pages[0], expected);
        if (new[] { "patient_selection", "patient_orders", "product_selection", "generic_substitution",
            "biosimilar_substitution", "house_stock", "directions" }.Contains(next) && QueueUnobstructed(entry, testProcess)) return next;
        return "";
    }
    static object ProcessQueueOnce(Dictionary<string, object> input, EntryWindow entry, string testProcess) {
        var held = new QueueRecheck();
        var uncertain = new { ok = false, attempted = true, uncertain = true, code = "CHECK_FRAMEWORK" };
        try {
            var expected = Json.Deserialize<QueueBinding>(Serialize(input["queueBinding"]));
            if (expected == null) return held;
            held.queueCheck = "INITIAL_FOCUS";
            if (!QueueUnobstructed(entry, testProcess)) return held;
            var clock = Stopwatch.StartNew();
            // Re-read just the three identified rows, never scroll the
            // queue or run accessibility recovery to make a click possible.
            held.queueCheck = "INITIAL_SCAN";
            var initial = Scan(testProcess, false, false, entry).windows.Single();
            if (initial.incomplete) return held;
            held.queueCheck = "INITIAL_WARNING";
            if (QueueBlocked(initial)) return held;
            held.queueCheck = "INITIAL_CONFLICT";
            if (ContradictsQueue(initial, expected) || !FreshQueueRows(initial, expected, entry, held)) return held;
            // GetItem can cause a provider refresh. Rebuild the entire shell
            // afterwards to catch a late modal, order change or disabled button.
            held.queueCheck = "FINAL_SCAN";
            var snapshot = Scan(testProcess, false, false, entry);
            var final = snapshot.windows.Single();
            if (final.incomplete) return held;
            held.queueCheck = "FINAL_WARNING";
            if (QueueBlocked(final)) return held;
            held.queueCheck = "FINAL_CONFLICT";
            if (ContradictsQueue(final, expected)) return held;
            held.queueCheck = "FINAL_GRID";
            var grid = final.grids.Single();
            if (grid.id != expected.grid) return held;
            held.queueCheck = "FINAL_ROWS";
            foreach (var row in initial.grids.Single().rows.Where(r =>
                r.index == expected.ponRow || r.index == expected.messageRow || r.index == expected.senderRow)) {
                if (grid.rows.Any(r => r.index == row.index && (r.title != row.title || r.value != row.value))) return held;
                AddRow(grid, row.index, row.title, row.value);
            }
            ControlInfo process;
            string hold;
            held.queueCheck = "FINAL_REBIND";
            var fresh = BindQueue(snapshot, expected.pon, testProcess, out process, out hold);
            if (fresh == null) { held.queueCheck = hold; return held; }
            held.queueCheck = "FACILITY_CHANGED";
            if (fresh.facility != null && expected.facility != null && expected.facility != fresh.facility) return held;
            // Facility is often above the scrolled viewport. All three stable
            // identifiers, their indices, the wizard, controls and header must match.
            fresh.facility = expected.facility;
            held.queueCheck = "BINDING_CHANGED";
            if (Serialize(fresh) != Serialize(expected)) return held;
            held.queueCheck = "BUTTON_PATTERN";
            var button = process.element;
            var invoke = (InvokePattern)button.GetCurrentPattern(InvokePattern.Pattern);
            held.queueCheck = "BUTTON_CAPTION";
            if (!QueueCaption(process, "BackButton", "Process Request", entry, expected.wizard)) return held;
            held.queueCheck = "FINAL_FOCUS";
            if (!QueueUnobstructed(entry, testProcess)) return held;
            held.queueCheck = "BUTTON_STATE";
            if (!WorkflowWithin(button, entry.id, entry) || !button.Current.IsEnabled || button.Current.IsOffscreen) return held;
            if (clock.ElapsedMilliseconds > 12000) { held.queueCheck = "RECHECK_TIMEOUT"; return held; }
            held.queueCheck = "FINAL_FOCUS";
            if (GetForegroundWindow() != new IntPtr(entry.handle)) return held;
            writeAttempted = true;
            invoke.Invoke();
            var wait = Stopwatch.StartNew();
            while (wait.ElapsedMilliseconds < 5000) {
                Thread.Sleep(200);
                DestinationRead first, second;
                var next = AdvancedPage(entry, testProcess, expected, out first);
                if (next == null) return uncertain;
                if (next == "") continue;
                var confirmation = AdvancedPage(entry, testProcess, expected, out second);
                if (confirmation == null) return uncertain;
                if (next == confirmation && first.page == second.page) {
                    bool matched = first.grid != null && first.grid == second.grid;
                    // Never return a replacement mapping for a moving or edited field.
                    var fields = new Dictionary<string, object>();
                    if (matched) foreach (var pair in second.fields)
                        if (first.fields.ContainsKey(pair.Key) && Serialize(first.fields[pair.Key]) == Serialize(pair.Value))
                            fields[pair.Key] = pair.Value;
                    return new { ok = true, attempted = true, verified = true, code = "ADVANCED", page = next,
                        destinationEvidence = matched ? "source_matched" : "page_only",
                        destinationPage = second.page, destinationGrid = second.grid, fields };
                }
            }
            return uncertain;
        } catch { if (writeAttempted) return uncertain; return held; }
    }

    static object Detect(DesktopSnapshot snapshot, string chosenId = null, string chosenField = null, bool armQueue = false, string testProcess = null) {
        if (snapshot.entryUnavailable) return new { ok = false, error = snapshot.issues.FirstOrDefault(), windowSelectionRequired = true, diagnostics = snapshot };
        var open = snapshot.windows.Where(w => w.openErx).ToArray();
        var scope = open.Length > 0 ? open : snapshot.windows.ToArray();
        var pons = scope.SelectMany(w => w.controls).Where(c => !c.hidden && !c.inTriage && (open.Length == 0 || c.inOpenErx)).Select(c => Pon(c))
            .Concat(scope.SelectMany(w => w.grids).SelectMany(g => g.rows).Where(r => PonTitle(r.title) && ValidPon(r.value)).Select(r => r.value))
            .Where(p => p != "").Distinct(StringComparer.Ordinal).OrderBy(p => p, StringComparer.Ordinal).ToArray();
        var warnings = new List<string>(snapshot.issues);
        if (pons.Length > 1) warnings.Add("Multiple PONs detected: " + String.Join(", ", pons) + ". Match the intended order before sending.");
        if (snapshot.windows.Any(w => w.incomplete)) warnings.Add("Some Framework controls could not be read. Verify the destination in Framework.");
        if (open.Any(w => w.grids.Any(g => g.expanded && !g.ponFound && !g.complete))) warnings.Add("The PON could not be read from an open E-Rx detail grid. Export desktop diagnostics if the order is missing.");
        if (open.Any(w => w.grids.Any(g => g.expanded && g.stopReason != "received-time-lookup" && g.rows.Count == 0 && g.rowCount > 0))) warnings.Add("The entry window was found, but Framework is not exposing its E-Rx cells after automatic recovery. Close and reopen the E-Rx detail screen in that same entry window, then detect again. If it persists, download the PON detection report.");
        if (open.Any(w => w.grids.Any(g => g.accessibility.cleanup == "restore-failed" || g.accessibility.cleanup == "guardian-pending"))) warnings.Add("The temporary accessibility setting's restoration could not be confirmed. Export desktop diagnostics.");
        var positions = open.SelectMany(w => w.grids).Where(g => g.expanded).Select(g => g.reviewPosition).ToArray();
        string viewportStatus = positions.Contains("rxfill-visible") ? "Framework details left at RxFill Indicator / All Fill Statuses. Check the SIG and administration times there."
            : positions.Contains("bottom") ? "Framework details left at the bottom. RxFill Indicator / All Fill Statuses could not be read; scroll up to it if needed."
            : positions.Contains("unconfirmed") ? "The final detail-grid position could not be confirmed. You can position it manually." : null;
        var fields = new Dictionary<string, object>();
        foreach (var field in new[] { "sig", "times" }) {
            var controls = snapshot.windows.SelectMany(w => w.controls.Select(c => new { window = w, control = c }))
                .Where(x => chosenField == field ? x.control.id == chosenId : Field(x.control, field) && !x.control.inTriage && (open.Length == 0 || x.control.inOpenErx)).ToArray();
            if (controls.Length == 1) fields[field] = FieldInfo(controls[0].window, controls[0].control, chosenField == field);
        }
        ControlInfo process;
        string hold = "PON_UNAVAILABLE";
        var queueBinding = armQueue && pons.Length == 1 ? BindQueue(snapshot, pons[0], testProcess, out process, out hold) : null;
        string queueWarning = null;
        if (armQueue && queueBinding == null && hold == "QUEUE_WARNING") {
            try { queueWarning = QueueBlocker(snapshot.windows.Single()); } catch { queueWarning = "CHECK_FAILED"; }
        }
        return new { ok = true, queueBinding, queueWarning, queueHold = armQueue && queueBinding == null ? hold : null, pon = pons.Length == 1 ? pons[0] : null, pons = pons, fields = fields, warnings = warnings,
            instances = snapshot.windows.Select(w => w.pid).Distinct().Count(), openErxWindows = open.Length, viewportStatus = viewportStatus,
            entryWindow = snapshot.entryWindow, scanMode = snapshot.scanMode, diagnostics = snapshot };
    }
    static string Serialize(object value) { return Json.Serialize(value); }
    static Dictionary<string, object> Map(object value) { return (Dictionary<string, object>)value; }
    static EntryWindow FocusedWindow(AutomationElement focused, string testProcess) {
        if (focused == null) throw new Exception("Click inside the Framework entry window and choose it again.");
        var root = focused; string desktopId = Id(AutomationElement.RootElement);
        for (int depth = 0; depth < 40; depth++) {
            var parent = TreeWalker.RawViewWalker.GetParent(root);
            if (parent == null || Id(parent) == desktopId) {
                using (var process = Process.GetProcessById(root.Current.ProcessId)) {
                    if (!FrameworkProcess(process, testProcess) || root.Current.NativeWindowHandle == 0)
                        throw new Exception("Click inside the Framework entry window in this Windows session and choose it again.");
                    return new EntryWindow { pid = process.Id, started = process.StartTime.ToUniversalTime().Ticks.ToString(),
                        handle = root.Current.NativeWindowHandle, id = Id(root), title = root.Current.Name };
                }
            }
            root = parent;
        }
        throw new Exception("The focused Framework window could not be identified. Choose it again.");
    }
    // Full Auto never accepts a browser-supplied handle or waits for a click.
    // Revalidate a server selection, or require a single visible Framework root.
    // Do not use ordinary Detect's first-in-Z-order fallback for an action.
    static object AutoQueueWindow(string testProcess, EntryWindow entry) {
        if (entry == null) {
            var pids = new List<int>();
            foreach (var process in Process.GetProcesses()) {
                using (process) {
                    try { if (FrameworkProcess(process, testProcess)) pids.Add(process.Id); } catch { }
                }
            }
            foreach (int pid in pids) {
                using (var process = Process.GetProcessById(pid)) {
                    var roots = AutomationElement.RootElement.FindAll(TreeScope.Children,
                        new PropertyCondition(AutomationElement.ProcessIdProperty, pid));
                    foreach (AutomationElement root in roots) {
                        if (root.Current.IsOffscreen || root.Current.NativeWindowHandle == 0) continue;
                        if (entry != null) throw new Exception("Multiple Framework windows are visible. Use Choose entry window to select one.");
                        entry = new EntryWindow { pid = pid, handle = root.Current.NativeWindowHandle, id = Id(root),
                            title = root.Current.Name, started = process.StartTime.ToUniversalTime().Ticks.ToString() };
                    }
                }
            }
        }
        if (entry == null) throw new Exception("Open a Framework Work Queue in this Windows session first.");
        var target = RememberedRoot(entry, testProcess);
        var handle = new IntPtr(entry.handle);
        if (!target.Current.IsEnabled || NotResponding(entry, testProcess))
            throw new Exception("Framework is blocked or not responding. No click attempted.");
        if (GetForegroundWindow() != handle) {
            SetForegroundWindow(handle);
            var wait = Stopwatch.StartNew();
            while (GetForegroundWindow() != handle && wait.ElapsedMilliseconds < 600) Pause(wait, 600, 40);
        }
        if (!QueueUnobstructed(entry, testProcess))
            throw new Exception("Framework could not come to the foreground or has a dialog open. No click attempted.");
        var snapshot = Scan(testProcess, true, false, entry, false, true, true);
        snapshot.scanMode = "auto-queue";
        return Detect(snapshot, null, null, true, testProcess);
    }
    static object ChooseEntryWindow(string testProcess, bool positionReview) {
        var watch = Stopwatch.StartNew();
        EntryWindow entry = null;
        while (watch.ElapsedMilliseconds < 8000) {
            try {
                var candidate = FocusedWindow(AutomationElement.FocusedElement, testProcess);
                if (GetForegroundWindow() == new IntPtr(candidate.handle)) { entry = candidate; break; }
            } catch (Exception) { /* The browser can still have focus while the technician selects Framework. */ }
            Pause(watch, 8000, 120);
        }
        if (entry == null) throw new Exception("Click inside the Framework entry window and choose it again.");
        var snapshot = Scan(testProcess, true, positionReview, entry, false, false, true); snapshot.scanMode = "chosen-entry";
        return Detect(snapshot);
    }
    static object ChooseTarget(string field, string testProcess) {
        if (field != "sig" && field != "times") throw new Exception("Unknown destination field.");
        // Read-only selection. The technician clicks a field during the countdown,
        // then sees its label/current text in Sig-Assist before a separate Send.
        System.Threading.Thread.Sleep(8000);
        var focused = AutomationElement.FocusedElement;
        var selected = Read(focused);
        if (selected == null || selected.offscreen || !selected.enabled || !selected.writable || selected.type != "ControlType.Edit") throw new Exception("The selected field is not an editable text field. Click directly inside the Framework field and choose it again.");
        var snapshot = Scan(testProcess, false, false, FocusedWindow(focused, testProcess));
        if (!snapshot.windows.Any(w => w.controls.Any(c => c.id == selected.id))) throw new Exception("The selected field is outside Framework in this Windows session.");
        return Detect(snapshot, selected.id, field);
    }
    // Shipped Rx Entry bindings. Write only to uniquely identified edit controls.
    static readonly string[] DraftFieldOrder = { "quantity", "daysSupply", "startDate", "deliveryDate" };
    static string DraftFieldLabel(string field) {
        switch (field) {
            case "quantity": return "Quantity";
            case "daysSupply": return "Days Supply";
            case "startDate": return "Start Date";
            case "deliveryDate": return "Delivery Date";
            default: throw new Exception("Unknown Rx Entry field.");
        }
    }
    static bool MatchesName(ControlInfo control, params string[] names) {
        return names.Contains(control.automationId) || names.Contains(control.name);
    }
    static bool IsRxEntry(ControlInfo control) {
        return MatchesName(control, "RxEntryViewControl", "RxEntryView") || control.className == "RxEntryView";
    }
    static bool DraftField(ControlInfo control, string field) {
        if (control.hidden || control.inTriage || control.offscreen || !control.enabled || !control.writable || control.type != "ControlType.Edit") return false;
        string label = Label(control);
        switch (field) {
            case "quantity": return MatchesName(control, "RxEntryPrescription_QtyEdit") || label.Equals("Quantity", StringComparison.OrdinalIgnoreCase);
            case "daysSupply": return MatchesName(control, "RxEntryPrescription_DaysSupplyEdit") || label.Equals("Days Supply", StringComparison.OrdinalIgnoreCase);
            case "startDate": return MatchesName(control, "RxEntryStartDate", "RxEntry_StartDate") || label.Equals("Start Date", StringComparison.OrdinalIgnoreCase);
            case "deliveryDate": return MatchesName(control, "RxEntryPrescription_DeliveryDate") || label.Equals("Delivery Date", StringComparison.OrdinalIgnoreCase);
            default: return false;
        }
    }
    static bool UnderControl(ControlInfo control, ControlInfo scope, Dictionary<string, ControlInfo> controls) {
        while (!String.IsNullOrEmpty(control.parentId) && controls.TryGetValue(control.parentId, out control))
            if (control.id == scope.id) return true;
        return false;
    }
    sealed class DraftBinding {
        public string scopeId, pon, patientId, facilityId;
        public Dictionary<string, object> fields = new Dictionary<string, object>();
        [ScriptIgnore] public Dictionary<string, ControlInfo> targets = new Dictionary<string, ControlInfo>();
    }
    static string UniqueValue(IEnumerable<ControlInfo> controls) {
        var values = controls.Select(control => Trim(control.value)).Where(value => value != "").Distinct(StringComparer.Ordinal).ToArray();
        return values.Length == 1 ? values[0] : null;
    }
    static DraftBinding BindDraft(DesktopSnapshot snapshot) {
        var binding = new DraftBinding();
        var window = snapshot.windows.SingleOrDefault();
        if (window == null || window.incomplete) return binding;
        var controls = window.controls.ToDictionary(control => control.id);
        var entries = window.controls.Where(control => !control.hidden && !control.inTriage && IsRxEntry(control)).ToArray();
        var scopes = entries.Where(entry => !entries.Any(other => UnderControl(other, entry, controls))).ToArray();
        if (scopes.Length != 1) return binding;
        var scope = scopes[0];
        binding.scopeId = scope.id;
        var children = window.controls.Where(control => !control.hidden && !control.inTriage && UnderControl(control, scope, controls)).ToArray();
        var childIds = new HashSet<string>(children.Select(control => control.id));
        var pons = children.Select(Pon).Concat(window.grids.Where(grid => childIds.Contains(grid.id))
            .SelectMany(grid => grid.rows).Where(row => PonTitle(row.title) && ValidPon(row.value)).Select(row => row.value))
            .Where(value => value != "").Distinct(StringComparer.Ordinal).ToArray();
        binding.pon = pons.Length == 1 ? pons[0] : null;
        binding.patientId = UniqueValue(children.Where(control => MatchesName(control, "RxEntry_PatientIdDisplay") ||
            Label(control).Equals("Patient ID", StringComparison.OrdinalIgnoreCase)));
        if (binding.patientId == null) {
            var patientDisplay = children.Where(control => control.automationId == "RxEntry_PatientIdDisplay" &&
                control.type == "ControlType.Text" && !String.IsNullOrWhiteSpace(control.name) && control.name != control.automationId).ToArray();
            if (patientDisplay.Length == 1) binding.patientId = Trim(patientDisplay[0].name);
        }
        binding.facilityId = UniqueValue(children.Where(control => Label(control).Equals("Facility ID", StringComparison.OrdinalIgnoreCase)));
        foreach (var field in DraftFieldOrder) {
            var candidates = children.Where(candidate => DraftField(candidate, field)).ToArray();
            if (candidates.Length != 1) continue;
            var control = candidates[0];
            binding.targets[field] = control;
            binding.fields[field] = new { id = control.id, label = DraftFieldLabel(field), value = control.value };
        }
        return binding;
    }
    static object InspectDraft(DesktopSnapshot snapshot) {
        var binding = BindDraft(snapshot);
        return new { ok = true, pon = binding.pon, pons = binding.pon == null ? new string[0] : new[] { binding.pon },
            entryWindow = snapshot.entryWindow, fields = binding.fields, draft = binding,
            draftReady = binding.pon != null && binding.patientId != null && binding.fields.Count > 0 };
    }
    static bool ValidDraftValue(string field, string value) {
        if (String.IsNullOrEmpty(value) || value.Length > 32) return false;
        if (field == "quantity" || field == "daysSupply")
            return Regex.IsMatch(value, @"^[0-9]+(?:[.,][0-9]+)?$");
        // Both date editors in the supplied Rx Entry view use MM/dd/yyyy.
        DateTime date;
        return DateTime.TryParseExact(value, "MM/dd/yyyy", CultureInfo.InvariantCulture, DateTimeStyles.None, out date);
    }
    static object FillDraft(Dictionary<string, object> input, EntryWindow entry, string testProcess) {
        var expected = Map(Map(input["expected"])["draft"]);
        var fields = Map(expected["fields"]);
        var values = Map(input["values"]);
        var pon = Text(input["pon"]);
        var completed = new List<string>();
        bool attempted = false;
        try {
            if (!ValidPon(pon) || pon != Text(expected["pon"]) || Text(expected["patientId"]) == "")
                throw new Exception("Read the exact PON and patient ID in Rx Entry before sending.");
            if (values.Count == 0 || values.Any(item => !DraftFieldOrder.Contains(item.Key) || !fields.ContainsKey(item.Key) ||
                !(item.Value is string) || !ValidDraftValue(item.Key, (string)item.Value)))
                throw new Exception("Select identified fields and enter values in the displayed Framework format.");
            foreach (var field in DraftFieldOrder.Where(values.ContainsKey)) {
                var current = BindDraft(Scan(testProcess, false, false, entry));
                if (current.scopeId != Text(expected["scopeId"]) || current.pon != pon || current.patientId != Text(expected["patientId"]) ||
                    Text(current.facilityId) != Text(expected["facilityId"]))
                    throw new Exception("The active Framework order changed or can no longer be verified.");
                // Preflight every pending target before the first write and detect
                // any Framework recalculation before replacing a later field.
                foreach (var pending in values.Keys.Where(key => !completed.Contains(key))) {
                    ControlInfo target;
                    var previous = Map(fields[pending]);
                    if (!current.targets.TryGetValue(pending, out target) || target.id != Text(previous["id"]) ||
                        target.value != Text(previous["value"]))
                        throw new Exception(DraftFieldLabel(pending) + " changed or can no longer be verified. Read the current draft again.");
                }
                var control = current.targets[field];
                var fresh = Read(control.element);
                if (fresh == null || fresh.id != control.id || !DraftField(fresh, field) || fresh.value != control.value)
                    throw new Exception(DraftFieldLabel(field) + " is no longer ready to receive a value.");
                string value = (string)values[field];
                if (fresh.value != value) {
                    writeAttempted = attempted = true;
                    ((ValuePattern)control.element.GetCurrentPattern(ValuePattern.Pattern)).SetValue(value);
                    var after = Read(control.element);
                    if (after == null || after.id != control.id || after.value != value)
                        throw new Exception(DraftFieldLabel(field) + " could not be read back exactly.");
                    attempted = false;
                }
                completed.Add(field);
            }
            var final = BindDraft(Scan(testProcess, false, false, entry));
            if (final.scopeId != Text(expected["scopeId"]) || final.pon != pon || final.patientId != Text(expected["patientId"]) ||
                Text(final.facilityId) != Text(expected["facilityId"]) || values.Any(item => !final.targets.ContainsKey(item.Key) ||
                    final.targets[item.Key].id != Text(Map(fields[item.Key])["id"]) || final.targets[item.Key].value != (string)item.Value))
                throw new Exception("The selected values or order changed after entry. Review the Framework draft.");
            return new { ok = true, verified = true, completed = completed };
        } catch (Exception error) {
            return new { ok = false, uncertain = attempted || writeAttempted, completed = completed, error = error.Message };
        }
    }
    static ControlInfo SendScope(ControlInfo control, Dictionary<string, ControlInfo> controls) {
        if (control.hidden || control.inTriage) return null;
        for (int depth = 0; depth < 32 && !String.IsNullOrEmpty(control.parentId); depth++) {
            if (!controls.TryGetValue(control.parentId, out control) || control.hidden || control.inTriage) return null;
            if (IsRxEntry(control) || OpenView(control)) return control;
        }
        return null;
    }
    static string SendScopeId(WindowInfo window, ControlInfo target, string pon) {
        if (window == null || window.incomplete || target == null) return null;
        var controls = window.controls.ToDictionary(control => control.id);
        var scope = SendScope(target, controls);
        if (scope == null) return null;
        var children = window.controls.Where(control => SendScope(control, controls) == scope).ToArray();
        var ids = new HashSet<string>(children.Select(control => control.id));
        var pons = children.Select(Pon).Concat(window.grids.Where(grid => ids.Contains(grid.id))
            .SelectMany(grid => grid.rows).Where(row => PonTitle(row.title) && ValidPon(row.value)).Select(row => row.value))
            .Where(value => value != "").Distinct(StringComparer.Ordinal).ToArray();
        return pons.Length == 1 && pons[0] == pon ? scope.id : null;
    }
    // A later technician-approved transfer must still refer to the same
    // wizard, Directions page, source grid and editor as the automated read.
    static bool SameDestination(Dictionary<string, object> expected, WindowInfo window, string field, string id) {
        if (!expected.ContainsKey("phaseOneSource")) return true;
        var source = Json.Deserialize<QueueBinding>(Serialize(expected["phaseOneSource"]));
        var active = ActiveControls(window);
        if (window.incomplete || QueueBlocked(window) || active.Single(QueueWizard).id != source.wizard || active.Single(QueueWizard).parentId != source.wizardParent) return false;
        var page = active.Single(c => c.id == Text(expected["destinationPage"]) && c.enabled &&
            WorkflowPage(c.automationId, "", c.className) == "directions");
        if (!QueueChild(page, source.wizard, active.ToDictionary(c => c.id))) return false;
        var read = ReadDestination(window, page, source);
        return read.grid != null && read.grid == Text(expected["destinationGrid"]) && read.fields.ContainsKey(field) &&
            active.Single(c => Field(c, field)).id == id;
    }
    static object Send(Dictionary<string, object> input, DesktopSnapshot snapshot, string testProcess) {
        var expected = Map(input["expected"]);
        string field = Text(input["field"]), value = Text(input["value"]), pon = Text(input["pon"]);
        var expectedPons = (System.Collections.IEnumerable)expected["pons"];
        if (!ValidPon(pon) || Text(expected["pon"]) != pon || !expectedPons.Cast<object>().Select(Text).SequenceEqual(new[] { pon }))
            throw new Exception("Direct transfer requires the exact PON in Framework. Detect the order again or enter the reviewed text manually.");
        if (field != "sig" && field != "times") throw new Exception("Unknown destination field.");
        if (String.IsNullOrWhiteSpace(value) || value.Length > (field == "sig" ? 4000 : 500) || value.Any(c => Char.IsControl(c) && c != '\n' && c != '\r')) throw new Exception("Invalid field text.");
        var fields = Map(expected["fields"]);
        if (!fields.ContainsKey(field)) throw new Exception("Choose the destination field in Framework first.");
        var info = Map(fields[field]);
        var window = snapshot.windows.SingleOrDefault(w => w.id == Text(info["window"]) && w.pid == Convert.ToInt32(info["pid"]) && w.started == Text(info["started"]));
        if (window == null) throw new Exception("The chosen Framework window is closed or was replaced. Choose the destination field again.");
        var control = window.controls.SingleOrDefault(c => c.id == Text(info["id"]));
        if (control == null) throw new Exception("The chosen field no longer exists. Choose the destination field again.");
        var fresh = Read(control.element);
        if (fresh == null || fresh.offscreen || !fresh.enabled || !fresh.writable || fresh.type != "ControlType.Edit") throw new Exception("The chosen field cannot currently accept text. Make it visible and editable in Framework.");
        var warnings = new List<string>();
        var current = Map(Json.DeserializeObject(Serialize(Detect(snapshot))));
        string scopeId = SendScopeId(window, control, pon);
        if (scopeId == null || Text(current["pon"]) != pon)
            throw new Exception("The destination PON changed or could not be verified. Detect the order again or enter the reviewed text manually.");
        if (!SameDestination(expected, window, field, control.id))
            throw new Exception("The Directions source or field changed. Detect the order again before sending.");
        if (fresh.value != Text(info["value"])) throw new Exception("The destination text changed since it was identified. Review the current Framework text before sending.");
        foreach (object warning in (System.Collections.IEnumerable)current["warnings"]) warnings.Add(Text(warning));
        writeAttempted = true;
        ((ValuePattern)control.element.GetCurrentPattern(ValuePattern.Pattern)).SetValue(value);
        var after = Read(control.element);
        if (after == null || after.id != fresh.id || after.value != value)
            return new { ok = false, uncertain = true, error = "A write was attempted but exact text read-back failed. Inspect Framework before sending again." };
        var refreshed = Scan(testProcess, false, false, Identity(window));
        var afterWindow = refreshed.windows.SingleOrDefault();
        var afterTarget = afterWindow == null ? null : afterWindow.controls.SingleOrDefault(item => item.id == fresh.id);
        var detected = Map(Json.DeserializeObject(Serialize(Detect(refreshed, fresh.id, field))));
        if (afterTarget == null || !SameDestination(expected, afterWindow, field, fresh.id) || afterTarget.value != value || SendScopeId(afterWindow, afterTarget, pon) != scopeId
            || !detected.ContainsKey("pon") || Text(detected["pon"]) != pon)
            return new { ok = false, uncertain = true, error = "A write was attempted but the destination order could not be reverified. Inspect Framework before sending again." };
        return new { ok = true, verified = true, field = field, warnings = warnings, detected = detected };
    }
    static bool Selected(AutomationElement element) {
        object pattern;
        return element.TryGetCurrentPattern(SelectionItemPattern.Pattern, out pattern)
            && ((SelectionItemPattern)pattern).Current.IsSelected;
    }
    delegate bool VisitWindow(IntPtr handle, IntPtr context);
    [DllImport("user32.dll")] static extern bool EnumWindows(VisitWindow visit, IntPtr context);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr handle, StringBuilder text, int count);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, VisitWindow visit, IntPtr context);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr handle);
    [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr handle);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr handle, out uint pid);
    [DllImport("oleacc.dll")] static extern int AccessibleObjectFromWindow(IntPtr handle, int objectId,
        ref Guid interfaceId, [MarshalAs(UnmanagedType.Interface)] out IAccessible client);
    static bool FolderControl(IntPtr handle, IntPtr root) {
        for (int depth = 0; depth < 3 && handle != IntPtr.Zero && handle != root; depth++) {
            var id = AutomationElement.FromHandle(handle).Current.AutomationId;
            if (id == "_searchFolderTree" || id == "SearchFolderTree") return true;
            handle = GetParent(handle);
        }
        return false;
    }
    static bool ActiveRichmondProcess(IAccessible tree) {
        const int outlineItem = 36, selected = 2, navigateLeft = 3;
        var active = tree.accSelection;
        var node = active as IAccessible;
        int child = 0;
        if (node == null && active is int && (int)active > 0) {
            child = (int)active;
            node = tree.get_accChild(child) as IAccessible;
            if (node == null) node = tree;
            else child = 0;
        }
        foreach (string expected in new[] { "Process", "Order Processing", "Richmond Pharmacy" }) {
            if (node == null || Convert.ToInt32(node.get_accRole(child)) != outlineItem ||
                !String.Equals(Trim(node.get_accName(child)), expected, StringComparison.OrdinalIgnoreCase)) return false;
            if (expected == "Process" && (Convert.ToInt32(node.get_accState(child)) & selected) == 0) return false;
            if (expected != "Richmond Pharmacy") {
                // Infragistics maps left navigation to the parent folder in this tree.
                node = node.accNavigate(navigateLeft, child) as IAccessible;
                child = 0;
            }
        }
        return true;
    }
    static bool NativeFolderSelected(AutomationElement workspace) {
        var root = new IntPtr(workspace.Current.NativeWindowHandle);
        int pid = workspace.Current.ProcessId, outlines = 0;
        bool selected = false, failed = false;
        if (root == IntPtr.Zero) return false;
        EnumChildWindows(root, delegate(IntPtr handle, IntPtr unused) {
            try {
                uint owner;
                GetWindowThreadProcessId(handle, out owner);
                if (owner != pid || !IsWindowVisible(handle) || !FolderControl(handle, root)) return true;
                var iid = typeof(IAccessible).GUID;
                IAccessible client;
                if (AccessibleObjectFromWindow(handle, -4, ref iid, out client) == 0 && client != null &&
                    Convert.ToInt32(client.get_accRole(0)) == 35) {
                    outlines++;
                    selected = ActiveRichmondProcess(client);
                }
                return outlines < 2;
            } catch (Exception) { failed = true; return false; }
        }, IntPtr.Zero);
        return !failed && outlines == 1 && selected;
    }
    static AutomationElement QueueScope(AutomationElement window) {
        var areas = window.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.AutomationIdProperty, "WorkflowWorkspace"))
            .Cast<AutomationElement>().Where(w => !w.Current.IsOffscreen).ToArray();
        if (areas.Length > 0) return areas.Length == 1 && NativeFolderSelected(areas[0]) ? areas[0] : null;
        return FolderSelected(window) ? window : null;
    }
    static bool FolderSelected(AutomationElement window) {
        var tabs = window.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.TabItem));
        if (!tabs.Cast<AutomationElement>().Any(tab => tab.Current.Name == "Folders" && !tab.Current.IsOffscreen && Selected(tab))) return false;
        var items = window.FindAll(TreeScope.Descendants, new AndCondition(
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.TreeItem),
            new PropertyCondition(AutomationElement.NameProperty, "Process")));
        foreach (AutomationElement item in items) {
            if (item.Current.IsOffscreen || !Selected(item)) continue;
            var names = new List<string>();
            for (var p = item; p != null && !Automation.Compare(p, window); p = TreeWalker.ControlViewWalker.GetParent(p)) {
                if (p.Current.ControlType == ControlType.TreeItem) names.Add(p.Current.Name.Trim());
            }
            if (names.Take(3).SequenceEqual(new[] { "Process", "Order Processing", "Richmond Pharmacy" }, StringComparer.OrdinalIgnoreCase)) return true;
        }
        return false;
    }
    static string[] QueueHeaders(AutomationElement element, int count) {
        object pattern;
        if (element.TryGetCurrentPattern(TablePattern.Pattern, out pattern)) {
            var headers = ((TablePattern)pattern).Current.GetColumnHeaders();
            if (headers.Length == count) return headers.Select(h => h.Current.Name.Trim()).ToArray();
        }
        var items = element.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.HeaderItem));
        return items.Count == count ? items.Cast<AutomationElement>().Select(h => h.Current.Name.Trim()).ToArray() : new string[0];
    }
    static bool QueueColumn(string name, params string[] choices) {
        return choices.Contains(name.Trim().TrimEnd(':'), StringComparer.OrdinalIgnoreCase);
    }
    static string QueueCellText(AutomationElement cell) {
        if (cell == null) throw new InvalidOperationException("The document grid returned a null cell.");
        object pattern;
        if (cell.TryGetCurrentPattern(ValuePattern.Pattern, out pattern)) return Trim(((ValuePattern)pattern).Current.Value);
        var text = cell.FindFirst(TreeScope.Children, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Text));
        return text == null ? CellText(cell) : Trim(text.Current.Name);
    }
    static AutomationElement[] Children(AutomationElement root, ControlType type) {
        return root.FindAll(TreeScope.Children, new PropertyCondition(AutomationElement.ControlTypeProperty, type))
            .Cast<AutomationElement>().ToArray();
    }
    static bool UnderResultsGrid(AutomationElement tree, AutomationElement scope) {
        for (var p = tree; p != null && !Automation.Compare(p, scope); p = TreeWalker.ControlViewWalker.GetParent(p))
            if (p.Current.AutomationId == "_resultsGrid") return true;
        return false;
    }
    static string[] TreeHeaders(AutomationElement tree) {
        var header = Children(tree, ControlType.Header);
        return header.Length == 1 ? Children(header[0], ControlType.HeaderItem).Select(h => Trim(h.Current.Name)).ToArray() : new string[0];
    }
    static string[] NamedTreeRow(AutomationElement row, string[] columns) {
        // The installed UltraGrid exposes the column caption as the cell's accessible name.
        // Bind by caption. Header and cell display order can differ after customization.
        var cells = row.FindAll(TreeScope.Children, Condition.TrueCondition).Cast<AutomationElement>()
            .Where(c => !c.Current.IsPassword && c.Current.ControlType == ControlType.Edit)
            .ToLookup(c => Trim(c.Current.Name), StringComparer.OrdinalIgnoreCase);
        var values = new List<string>();
        foreach (var column in columns) {
            var matching = cells[column].ToArray();
            object pat;
            if (matching.Length != 1 || !matching[0].TryGetCurrentPattern(ValuePattern.Pattern, out pat))
                throw new InvalidOperationException();
            values.Add(Trim(((ValuePattern)pat).Current.Value));
        }
        return values.ToArray();
    }
    static bool QueueTypeColumn(string h) { return QueueColumn(h, "Document Type", "Doc. Type", "Doc Type"); }
    static bool QueuePonColumn(string h) {
        return QueueColumn(h, "Text 3", "Custom Field 3", "PON", "E-Prescriber Order Number", "Prescriber Order Number");
    }
    static bool QueueReadColumn(string h) {
        return QueueTypeColumn(h) || QueuePonColumn(h) || QueueColumn(h, "Document Number","Document #","Document ID","DocumentID","Doc #","Doc. #","Facility ID","Facility","Source","Text 4","Custom Field 4","Resident Name","List 2","Priority","Route","Status");
    }
    static object ReadResultsTree(AutomationElement window, AutomationElement area) {
        var trees = area.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Tree))
            .Cast<AutomationElement>().Where(t => !t.Current.IsOffscreen && UnderResultsGrid(t, area) && Children(t, ControlType.Header).Length == 1).ToArray();
        var headers = trees.Length == 1 ? TreeHeaders(trees[0]) : new string[0];
        var columns = headers.Where(QueueReadColumn).ToArray();
        if (headers.Length > 100 || columns.Count(QueueTypeColumn) != 1 || columns.Count(QueuePonColumn) != 1 ||
            columns.Distinct(StringComparer.OrdinalIgnoreCase).Count() != columns.Length)
            return new { ok = false, error = "Process is selected. Show Doc. Type and Text 3 in one document list, or use Copy All Rows.",
                diagnostics = new { confirmedFolders = 1, resultTrees = trees.Length, exposedHeaders = headers.Length } };
        var tree = trees[0];
        var items = Children(tree, ControlType.DataItem);
        if (items.Length > 5000) throw new Exception("Filter the Process list to E-DC Order and refresh.");
        var rowIds = items.Select(Id).ToArray();
        var rows = new List<string[]>();
        int unreadable = 0;
        foreach (var item in items) {
            try {
                var values = NamedTreeRow(item, columns);
                if (!values.SequenceEqual(NamedTreeRow(item, columns))) throw new InvalidOperationException();
                rows.Add(values);
            } catch (ElementNotAvailableException) { unreadable++; }
              catch (InvalidOperationException) { unreadable++; }
              catch (COMException) { unreadable++; }
        }
        var finalArea = QueueScope(window);
        if (finalArea == null || !Automation.Compare(area, finalArea) || tree.Current.IsOffscreen ||
            !headers.SequenceEqual(TreeHeaders(tree)) || !rowIds.SequenceEqual(Children(tree, ControlType.DataItem).Select(Id)))
            throw new Exception("The Process selection or document list changed. Refresh and try again.");
        return new { ok = true, capture = new { headers = columns, rows, unreadable, exposedRowsOnly = true },
            diagnostics = new { confirmedFolders = 1, resultTrees = 1, exposedHeaders = headers.Length, rows = items.Length, unreadable } };
    }
    static object DocuTrackQueue(string testProcess) {
        var session = Process.GetCurrentProcess().SessionId;
        var pids = new HashSet<int>();
        foreach (var p in Process.GetProcessesByName(testProcess ?? "DocuTrack")) {
            using (p) { if (p.SessionId == session) pids.Add(p.Id); }
        }
        var windows = AutomationElement.RootElement.FindAll(TreeScope.Children, Condition.TrueCondition);
        var scoped = windows.Cast<AutomationElement>().Where(w => pids.Contains(w.Current.ProcessId)
            && !w.Current.IsOffscreen).Select(w => new { window = w, area = QueueScope(w) }).Where(w => w.area != null).ToList();
        if (scoped.Count != 1) return new { ok = false, error = "Open Folders > Richmond Pharmacy > Order Processing > Process in one visible DocuTrack window in this Windows session. Its selected folder must be readable.", diagnostics = new { processes = pids.Count, confirmedFolders = scoped.Count } };
        var window = scoped[0].window;
        if (!Automation.Compare(window, scoped[0].area)) return ReadResultsTree(window, scoped[0].area);
        var grids = window.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.IsGridPatternAvailableProperty, true));
        AutomationElement chosen = null;
        var shapes = new List<object>();
        string[] headers = null;
        foreach (AutomationElement element in grids) {
            if (element.Current.IsOffscreen) continue;
            var candidate = (GridPattern)element.GetCurrentPattern(GridPattern.Pattern);
            var columns = candidate.Current.ColumnCount;
            if (columns < 2 || columns > 100) continue;
            var names = QueueHeaders(element, columns);
            bool hasType = names.Any(QueueTypeColumn);
            bool hasPon = names.Any(QueuePonColumn);
            shapes.Add(new { columns, exposedHeaders = names.Length, hasType, hasPon });
            if (!hasType || !hasPon) continue;
            if (chosen != null) throw new Exception("Multiple document grids are exposed. Open just the Process folder and scan again.");
            chosen = element; headers = names;
        }
        if (chosen == null) return new { ok = false, error = "The folder is selected, but its document grid or column names could not be read. Show Document Type and Text 3 in Column Chooser, then refresh. You can also paste rows or document text.", diagnostics = new { confirmedFolders = 1, gridProviders = grids.Count, shapes } };
        var grid = (GridPattern)chosen.GetCurrentPattern(GridPattern.Pattern);
        int count = grid.Current.RowCount;
        if (count < 0 || count > 5000) throw new Exception("The provider did not expose a usable row count. Filter the Process grid to E-DC Order and refresh.");
        var cols = headers.Select((h,i) => new { h, i }).Where(c => QueueReadColumn(c.h)).ToArray();
        var rows = new List<string[]>(); int unreadable = 0;
        for (int r = 0; r < count; r++) {
            try {
                var row = cols.Select(c => QueueCellText(grid.GetItem(r, c.i))).ToArray();
                // A resort during a row read can combine identifiers from different documents.
                if (!row.SequenceEqual(cols.Select(c => QueueCellText(grid.GetItem(r, c.i))))) throw new InvalidOperationException();
                rows.Add(row);
            } catch (ElementNotAvailableException) { unreadable++; }
              catch (InvalidOperationException) { unreadable++; }
              catch (System.Runtime.InteropServices.COMException) { unreadable++; }
        }
        if (!FolderSelected(window) || grid.Current.RowCount != count || !headers.SequenceEqual(QueueHeaders(chosen, grid.Current.ColumnCount)))
            throw new Exception("The folder or grid changed during the read. Refresh the Process list again.");
        return new { ok = true, diagnostics = new { confirmedFolders = 1, gridProviders = grids.Count, shapes, rows = count, unreadable }, capture = new { headers = cols.Select(c => c.h).ToArray(), rows, unreadable } };
    }
    sealed class DatasetScope {
        public AutomationElement element;
        public string id;
        public List<AutomationElement> pons = new List<AutomationElement>(), sigs = new List<AutomationElement>(), grids = new List<AutomationElement>();
    }
    static object DatasetFailure(string code, bool partial = false) { return new { ok = false, code, partial }; }
    static bool DatasetView(string id) {
        return new[] { "ERxWorkQueueWizardView", "ERxWorkQueueView", "RxEntryViewControl", "RxEntryView" }.Contains(id);
    }
    static bool DatasetWithin(AutomationElement element, string ancestor, EntryWindow entry) {
        // Validate the entire live lineage, including hidden/password ancestors.
        // Never infer association merely from sharing a process or window.
        for (int depth = 0; element != null && depth < 32; depth++) {
            var current = element.Current;
            if (current.ProcessId != entry.pid || current.IsPassword || current.IsOffscreen
                || current.ClassName == "ERxTriageManagerView" || current.AutomationId == "ERxTriageManagerView") return false;
            if (Id(element) == ancestor) return true;
            element = TreeWalker.ControlViewWalker.GetParent(element);
        }
        return false;
    }
    static string DatasetLabel(AutomationElement element) {
        var current = element.Current;
        string label = current.Name;
        if (current.LabeledBy != null && current.LabeledBy.Current.ProcessId == current.ProcessId
            && !current.LabeledBy.Current.IsPassword && !current.LabeledBy.Current.IsOffscreen) label = current.LabeledBy.Current.Name;
        return NormalizeDatasetLabel(label);
    }
    static string NormalizeDatasetLabel(string label) {
        return Regex.Replace((label ?? "").Replace("&", "").Trim().TrimEnd(':').Trim(), @"\s+", " ");
    }
    static string DatasetDocumentText(TextPattern pattern, int limit, bool proveComplete) {
        // Rich-edit providers append a terminal paragraph marker. Read beyond
        // text plus marker before normalization; never accept a clipped prefix.
        var document = pattern.DocumentRange;
        string value = document.GetText(limit + 2);
        if (value == null || value.Length > limit + 1) throw new InvalidOperationException();
        if (proveComplete) {
            // An independent range must span the entire document, not merely
            // reproduce a provider-clipped prefix of the ValuePattern result.
            if (value.Length == 0) throw new InvalidOperationException();
            var matched = document.FindText(value, false, false);
            if (matched == null || matched.CompareEndpoints(TextPatternRangeEndpoint.Start, document, TextPatternRangeEndpoint.Start) != 0
                || matched.CompareEndpoints(TextPatternRangeEndpoint.End, document, TextPatternRangeEndpoint.End) != 0) throw new InvalidOperationException();
        }
        if (value.EndsWith("\r\n", StringComparison.Ordinal)) value = value.Substring(0, value.Length - 2);
        else if (value.EndsWith("\r", StringComparison.Ordinal) || value.EndsWith("\n", StringComparison.Ordinal)) value = value.Substring(0, value.Length - 1);
        if (value.Length > limit) throw new InvalidOperationException();
        return value;
    }
    static string DatasetText(AutomationElement element, DatasetScope scope, EntryWindow entry, int limit) {
        if (!DatasetWithin(element, scope.id, entry)) throw new InvalidOperationException();
        object pattern;
        string value;
        if (element.TryGetCurrentPattern(ValuePattern.Pattern, out pattern)) {
            value = ((ValuePattern)pattern).Current.Value;
            // Windows synthetic evidence establishes stable ValuePattern
            // clipping at 2000 characters for a longer plain edit. That boundary
            // is ambiguous unless an independent complete TextPattern is proven.
            if (value != null && value.Length >= 2000) {
                if (!element.TryGetCurrentPattern(TextPattern.Pattern, out pattern)) throw new InvalidOperationException();
                return DatasetDocumentText((TextPattern)pattern, limit, true);
            }
        }
        else if (element.TryGetCurrentPattern(TextPattern.Pattern, out pattern)) return DatasetDocumentText((TextPattern)pattern, limit, false);
        else throw new InvalidOperationException();
        if (value == null || value.Length > limit) throw new InvalidOperationException();
        return value;
    }
    static string[] DatasetPons(DatasetScope scope, EntryWindow entry, Stopwatch watch) {
        var values = new List<string>();
        foreach (var element in scope.pons) {
            if (watch.ElapsedMilliseconds >= 3000 || !DatasetWithin(element, scope.id, entry)) throw new InvalidOperationException();
            string label = DatasetLabel(element), value = "";
            var inline = PonInline.Match(Trim(element.Current.Name));
            if (inline.Success) value = inline.Groups[1].Value;
            else if (PonLabel.IsMatch(label)) value = Trim(DatasetText(element, scope, entry, 100));
            else throw new InvalidOperationException();
            if (ValidPon(value)) values.Add(value);
        }
        foreach (var grid in scope.grids) {
            if (watch.ElapsedMilliseconds >= 3000 || !DatasetWithin(grid, scope.id, entry)) throw new InvalidOperationException();
            var info = new GridInfo();
            // VisibleRows only snapshots exposed cells. No GridPattern.GetItem,
            // Realize, scrolling, activation or accessibility recovery is used.
            var rows = VisibleRows(grid, info, "dataset-visible", false, 0, watch, 3000);
            if (info.viewports.Any(v => v.limited || !String.IsNullOrEmpty(v.error))) throw new InvalidOperationException();
            values.AddRange(rows.Where(r => PonTitle(r.title) && ValidPon(r.value)).Select(r => r.value));
        }
        return values.Distinct(StringComparer.Ordinal).OrderBy(x => x, StringComparer.Ordinal).ToArray();
    }
    // Explicit local dataset capture, separate from privacy-preserving Observe.
    // This reports a currently exposed SIG observation, never a saved Rx or a
    // confirmed human final. Real-site value/label bindings still need validation.
    static object DatasetSnapshot(EntryWindow entry, string testProcess) {
        if (entry == null) return DatasetFailure("SELECTION_REQUIRED");
        if (NotResponding(entry, testProcess)) return DatasetFailure("FRAMEWORK_NOT_RESPONDING");
        AutomationElement root;
        try { root = RememberedRoot(entry, testProcess); }
        catch { return DatasetFailure("WINDOW_UNAVAILABLE"); }
        var watch = Stopwatch.StartNew();
        try {
            var names = new[] { "ERxWorkQueueWizardView", "ERxWorkQueueView", "RxEntryViewControl", "RxEntryView" };
            var conditions = names.SelectMany(n => new Condition[] {
                new PropertyCondition(AutomationElement.AutomationIdProperty, n), new PropertyCondition(AutomationElement.ClassNameProperty, n) }).ToArray();
            var candidates = root.FindAll(TreeScope.Descendants, new OrCondition(conditions)).Cast<AutomationElement>().Take(33).ToList();
            if (candidates.Count > 32 || watch.ElapsedMilliseconds >= 3000) return DatasetFailure("READ_LIMIT", true);
            if ((DatasetView(root.Current.AutomationId) || DatasetView(root.Current.ClassName))) candidates.Add(root);
            var visible = candidates.Where(e => DatasetWithin(e, entry.id, entry)).ToArray();
            // Prefer the smallest recognized order container. A broad work-queue
            // ancestor must never join a queue PON to a nested editor's SIG.
            // If identity is outside this scope, report it unavailable.
            var scopes = visible.Where(e => !visible.Any(other => Id(other) != Id(e) && DatasetWithin(other, Id(e), entry))).ToArray();
            if (scopes.Length == 0) return DatasetFailure("CURRENT_ORDER_UNAVAILABLE");
            if (scopes.Length != 1) return DatasetFailure("CURRENT_ORDER_AMBIGUOUS");
            var scope = new DatasetScope { element = scopes[0], id = Id(scopes[0]) };
            var request = ObservationIdentityRequest();
            var pending = new Stack<KeyValuePair<AutomationElement, int>>();
            pending.Push(new KeyValuePair<AutomationElement, int>(scope.element.GetUpdatedCache(request), 0));
            int visited = 0;
            while (pending.Count > 0) {
                if (++visited > 640 || watch.ElapsedMilliseconds >= 3000) return DatasetFailure("READ_LIMIT", true);
                var next = pending.Pop(); var element = next.Key;
                if (ObservationBoolean(element, AutomationElement.IsPasswordProperty) || ObservationBoolean(element, AutomationElement.IsOffscreenProperty)
                    || !Object.Equals(Cached(element, AutomationElement.ProcessIdProperty), entry.pid)) continue;
                string id = Text(Cached(element, AutomationElement.AutomationIdProperty)), cls = Text(Cached(element, AutomationElement.ClassNameProperty));
                if (id == "ERxTriageManagerView" || cls == "ERxTriageManagerView") continue;
                var type = Cached(element, AutomationElement.ControlTypeProperty) as ControlType;
                if (id == "ERxGrid" && type == ControlType.DataGrid) { scope.grids.Add(element); continue; }
                string label = DatasetLabel(element);
                if ((PonLabel.IsMatch(label) && Object.Equals(Cached(element, AutomationElement.IsValuePatternAvailableProperty), true))
                    || PonInline.IsMatch(Trim(Text(Cached(element, AutomationElement.NameProperty))))) scope.pons.Add(element);
                // Exact labels keep incoming/linked/preview directions distinct.
                // A familiar automation ID alone does not establish final SIG semantics.
                if ((type == ControlType.Edit || type == ControlType.Document)
                    && Regex.IsMatch(label, @"^(?:SIG|Prescription SIG|SIG code)$", RegexOptions.IgnoreCase)) scope.sigs.Add(element);
                var child = TreeWalker.ControlViewWalker.GetFirstChild(element, request);
                if (next.Value >= 24 && child != null) return DatasetFailure("READ_LIMIT", true);
                int siblings = 0;
                while (child != null) {
                    if (++siblings > 640 || watch.ElapsedMilliseconds >= 3000) return DatasetFailure("READ_LIMIT", true);
                    pending.Push(new KeyValuePair<AutomationElement, int>(child, next.Value + 1));
                    child = TreeWalker.ControlViewWalker.GetNextSibling(child, request);
                }
            }
            var before = DatasetPons(scope, entry, watch);
            if (before.Length == 0) return DatasetFailure("PON_UNAVAILABLE");
            if (before.Length != 1) return DatasetFailure("PON_AMBIGUOUS");
            if (scope.sigs.Count == 0) return DatasetFailure("SIG_UNAVAILABLE");
            if (scope.sigs.Count != 1) return DatasetFailure("SIG_AMBIGUOUS");
            var sigElement = scope.sigs[0];
            if (!Regex.IsMatch(DatasetLabel(sigElement), @"^(?:SIG|Prescription SIG|SIG code)$", RegexOptions.IgnoreCase)) return DatasetFailure("ORDER_CHANGED");
            string sig;
            try { sig = DatasetText(sigElement, scope, entry, 4000); }
            catch { return DatasetFailure("SIG_UNAVAILABLE"); }
            if (String.IsNullOrWhiteSpace(sig) || sig.Any(c => Char.IsControl(c) && c != '\n' && c != '\r' && c != '\t')) return DatasetFailure("SIG_UNAVAILABLE");
            var after = DatasetPons(scope, entry, watch);
            RememberedRoot(entry, testProcess);
            if (!DatasetWithin(scope.element, entry.id, entry) || !before.SequenceEqual(after)) return DatasetFailure("ORDER_CHANGED");
            return new { ok = true, code = "OK", pon = before[0], sig, partial = false };
        } catch { return DatasetFailure(watch.ElapsedMilliseconds >= 3000 ? "READ_LIMIT" : "DATASET_SNAPSHOT_FAILED", true); }
    }
    // TEMPORARY_INTENSIFIED_LOGGING_REMOVAL_PRIORITY_HIGH
    // Passive and separate from Scan/ReadGrid: never activate, focus, scroll,
    // realize a grid cell, enable accessibility recovery, invoke, or write.
    static CacheRequest ObservationIdentityRequest() {
        // Element scope is intentional: no whole-window/subtree provider call.
        // Identity and capability availability share one cross-process read.
        var request = new CacheRequest { TreeScope = TreeScope.Element, AutomationElementMode = AutomationElementMode.Full };
        foreach (var property in new[] { AutomationElement.RuntimeIdProperty, AutomationElement.AutomationIdProperty, AutomationElement.NameProperty,
            AutomationElement.ClassNameProperty, AutomationElement.ControlTypeProperty, AutomationElement.FrameworkIdProperty,
            AutomationElement.ProcessIdProperty, AutomationElement.IsPasswordProperty, AutomationElement.IsOffscreenProperty,
            AutomationElement.IsEnabledProperty, AutomationElement.HasKeyboardFocusProperty, AutomationElement.BoundingRectangleProperty,
            AutomationElement.IsValuePatternAvailableProperty, AutomationElement.IsTogglePatternAvailableProperty,
            AutomationElement.IsSelectionItemPatternAvailableProperty, AutomationElement.IsGridPatternAvailableProperty }) request.Add(property);
        return request;
    }
    static string ObservationId(AutomationElement element) {
        var runtimeId = Cached(element, AutomationElement.RuntimeIdProperty) as int[];
        return runtimeId != null && runtimeId.Length > 0 ? String.Join(".", runtimeId.Select(x => x.ToString()).ToArray()) : Id(element);
    }
    static bool ObservationBoolean(AutomationElement element, AutomationProperty property) {
        // Non-edit containers commonly omit IsPassword; UIA's standard default
        // is false, as exposed by Current.IsPassword. Cached(..., true) suppresses
        // that default and would incorrectly prune the root and focused parent.
        var value = element.GetCachedPropertyValue(property, false);
        if (!(value is bool)) throw new InvalidOperationException("UI Automation did not expose a Boolean observation property.");
        return (bool)value;
    }
    static int ObservationFieldPriority(AutomationElement element) {
        string id = Text(Cached(element, AutomationElement.AutomationIdProperty));
        string label = Regex.Replace(Text(Cached(element, AutomationElement.NameProperty)).Replace("&", "").Trim().TrimEnd(':').Trim(), @"\s+", " ").ToLowerInvariant();
        if (id == "RxEntryPrescription_QtyEdit" || label == "quantity" || label == "qty") return 0;
        if (id == "RxEntryPrescription_DaysSupplyEdit" || label == "days supply" || label == "days' supply") return 1;
        if (label == "package type") return 2;
        if (label == "start date") return 3;
        return 4;
    }
    static ObservationNode ObservationChildren(ObservationNode parent, string parentToken, CacheRequest request,
        int scanOffset, Stopwatch watch, ref int cacheReads, ref bool limited) {
        var first = TreeWalker.ControlViewWalker.GetFirstChild(parent.element, request); cacheReads++;
        if (first == null) return null;
        var prefix = new List<AutomationElement> { first }; var child = first;
        // Rotate the starting sibling, including wide groups. Do not eagerly
        // enumerate and push every sibling before reading the first field.
        for (int skip = 0; skip < scanOffset && watch.ElapsedMilliseconds < 1200; skip++) {
            var next = TreeWalker.ControlViewWalker.GetNextSibling(child, request); cacheReads++;
            if (next == null) { child = prefix[scanOffset % prefix.Count]; break; }
            prefix.Add(next); child = next;
        }
        if (watch.ElapsedMilliseconds >= 1200) { limited = true; return null; }
        return new ObservationNode { element = child, firstSibling = first, siblingStartId = ObservationId(child),
            parentId = parentToken, depth = parent.depth + 1, siblingCount = 1 };
    }
    static object Observe(EntryWindow entry, string secret, string testProcess, int scanOffset) {
        if (entry == null) return new { ok = false, code = "SELECTION_REQUIRED" };
        if (!Regex.IsMatch(secret ?? "", "^[a-f0-9]{64}$")) return new { ok = false, code = "OBSERVATION_FAILED" };
        if (NotResponding(entry, testProcess)) return new { ok = false, code = "FRAMEWORK_NOT_RESPONDING" };
        AutomationElement root;
        try { root = RememberedRoot(entry, testProcess); }
        catch { return new { ok = false, code = "WINDOW_UNAVAILABLE" }; }
        var known = new HashSet<string>(("ERxQueueButton ERxGrid ERxPatientOrderGrid FolderGridControl DirectionsView paneRichEdit RxEntryViewControl RxEntryPrescription_QtyEdit RxEntryPrescription_DaysSupplyEdit RxEntryPrescription_ProfileOnly ProductSelectionView CompoundAutoSuggestEdit RxBatch MoveRxBatchUserControl PatientViewControl chkPatientProfileReviewed WorkQueueView PART_Editor PART_OkButton PART_YesButton PART_NoButton PART_Item PART_GridControl PART_Content PART_DockLayoutManager Name Value Display Title CloseButton CancelButton OrderSigTextBox LinkedSigTextBox ERxWorkQueueWizardView ERxWorkQueueDirectionsView PrescriptionTabDirectionsView ERxWorkQueueView RxEntryView ERxTriageManagerView PatientOrdersView FrameworkEcmPopup PatientSelectionView FacilitySelectionView AdmitPatientView OrderSelectionView ChangePatientView GenericSubstitutionView GenericSubstitutionHL7View BiosimilarSubstitutionView HouseStockView EditButton AppendDefaultButton BackButton NextButton WrittenDrugTextEdit SelectedDrugTextEdit NdcLabel").Split(' '));
        byte[] key = Enumerable.Range(0, 32).Select(i => Convert.ToByte(secret.Substring(i * 2, 2), 16)).ToArray();
        var labels = new HashSet<string>(("sig|prescription sig|sig code|order sig|linked sig|directions|structured sig|preview sig|quantity|qty|days supply|days' supply|times/day|times per day|administration times|admin times|start date|delivery date|dispensed date|dispense date|effective date|expire date|status date|package type|profile only|cycle fill|unit dose|partial tablet|delivery id|rx batch|batch|product|drug|drug name|patient|patient id|facility|facility id|patient profile reviewed|allergies|no known allergies|allergy/adverse event information|refills|next|back|finish|cancel|ok|yes|no|save|continue saving|select compound/iv|search|accept|close|pon|prescriber order number").Split('|'));
        scanOffset = Math.Max(0, Math.Min(1599, scanOffset));
        var controls = new List<Dictionary<string, object>>(); int errors = 0, visited = 0, cacheReads = 0, prioritySeeds = 0;
        string focusSeedStatus = "unavailable";
        bool limited = false; var watch = Stopwatch.StartNew(); var pending = new Stack<ObservationNode>();
        var seen = new HashSet<string>(); var expanded = new HashSet<string>(); var identityRequest = ObservationIdentityRequest();
        var views = new HashSet<string>(("RxEntryViewControl RxEntryView DirectionsView PrescriptionTabDirectionsView ERxWorkQueueWizardView ERxWorkQueueDirectionsView ERxWorkQueueView ERxTriageManagerView PatientOrdersView ProductSelectionView WorkQueueView PatientSelectionView FacilitySelectionView AdmitPatientView OrderSelectionView ChangePatientView GenericSubstitutionView GenericSubstitutionHL7View BiosimilarSubstitutionView HouseStockView").Split(' '));
        using (var hmac = new HMACSHA256(key)) {
            Func<string, string> hash = value => BitConverter.ToString(hmac.ComputeHash(Encoding.UTF8.GetBytes(value ?? ""))).Replace("-", "").ToLowerInvariant().Substring(0, 32);
            try {
                root = root.GetUpdatedCache(identityRequest); cacheReads++;
                var focusWatch = Stopwatch.StartNew();
                Func<bool> focusBudget = () => focusWatch.ElapsedMilliseconds < 250 && watch.ElapsedMilliseconds < 1200;
                pending.Push(new ObservationNode { element = root, parentId = "", depth = 0 });
                // Establish ancestry first. Focus in another window must never
                // seed a read, even when it belongs to the same process.
                var focused = AutomationElement.FocusedElement;
                var lineage = new List<AutomationElement>(); bool inside = false;
                if (focused != null && Object.Equals(focused.GetCurrentPropertyValue(AutomationElement.ProcessIdProperty), entry.pid)) {
                    var cursor = focused;
                    for (int depth = 0; cursor != null && depth <= 24 && focusBudget(); depth++) {
                        if (Id(cursor) == entry.id) { inside = true; break; }
                        lineage.Add(cursor); cursor = TreeWalker.RawViewWalker.GetParent(cursor);
                    }
                }
                focusSeedStatus = !focusBudget() ? "budget_expired" : focused == null ? "unavailable" : inside ? "unavailable" : "outside_window";
                if (inside && focusBudget()) {
                    var cachedLineage = new List<AutomationElement>();
                    foreach (var element in lineage) {
                        if (!focusBudget()) break;
                        cachedLineage.Add(element.GetUpdatedCache(identityRequest)); cacheReads++;
                    }
                    if (!focusBudget()) focusSeedStatus = "budget_expired";
                    if (focusBudget() && cachedLineage.Count == lineage.Count && !cachedLineage.Any(e => ObservationBoolean(e, AutomationElement.IsPasswordProperty))) {
                        var seeds = new HashSet<int>();
                        for (int i = 0; i < cachedLineage.Count; i++) {
                            var element = cachedLineage[i];
                            if (views.Contains(Text(Cached(element, AutomationElement.AutomationIdProperty))) || views.Contains(Text(Cached(element, AutomationElement.ClassNameProperty)))) { seeds.Add(i); break; }
                        }
                        if (cachedLineage.Count > 1) seeds.Add(1);
                        if (cachedLineage.Count > 0) seeds.Add(0);
                        foreach (int i in seeds.OrderByDescending(i => i)) {
                            pending.Push(new ObservationNode { element = cachedLineage[i], depth = lineage.Count - i,
                                parentId = hash("control:" + (i + 1 < cachedLineage.Count ? ObservationId(cachedLineage[i + 1]) : entry.id)),
                                priority = i > 0, deferChildren = i == 0 }); prioritySeeds++;
                        }
                        if (prioritySeeds > 0) focusSeedStatus = "seeded";
                    }
                }
            } catch { errors++; }
            while (pending.Count > 0 && visited < 1600 && controls.Count < 800 && watch.ElapsedMilliseconds < 1200) {
                var node = pending.Pop(); visited++;
                try {
                    // A sibling continuation remains below this node's children.
                    // One complete wrap ends the group; no repeated root-first DFS.
                    if (node.firstSibling != null) {
                        var sibling = TreeWalker.ControlViewWalker.GetNextSibling(node.element, identityRequest); cacheReads++;
                        bool wrapped = node.siblingWrapped;
                        if (sibling == null && !wrapped) { sibling = node.firstSibling; wrapped = true; }
                        if (sibling != null && ObservationId(sibling) != node.siblingStartId) {
                            if (node.siblingCount >= 1600) limited = true;
                            else pending.Push(new ObservationNode { element = sibling, firstSibling = node.firstSibling,
                                siblingStartId = node.siblingStartId, siblingWrapped = wrapped, siblingCount = node.siblingCount + 1,
                                parentId = node.parentId, depth = node.depth });
                        }
                    }
                    string runtimeId = ObservationId(node.element);
                    bool capture = seen.Add(runtimeId);
                    if (!capture && (node.deferChildren || expanded.Contains(runtimeId))) continue;
                    // A protected control's descendants are not visited either.
                    if (ObservationBoolean(node.element, AutomationElement.IsPasswordProperty)
                        || !Object.Equals(Cached(node.element, AutomationElement.ProcessIdProperty), entry.pid)) continue;
                    bool offscreen = ObservationBoolean(node.element, AutomationElement.IsOffscreenProperty);
                    string id = Text(Cached(node.element, AutomationElement.AutomationIdProperty)), name = Text(Cached(node.element, AutomationElement.NameProperty)), cls = Text(Cached(node.element, AutomationElement.ClassNameProperty));
                    string controlToken = hash("control:" + runtimeId);
                    var type = Cached(node.element, AutomationElement.ControlTypeProperty) as ControlType;
                    // Offscreen layout wrappers can contain visible editors. Walk
                    // through them, but do not read or report their values.
                    if (!offscreen && capture) {
                    var item = new Dictionary<string, object> {
                        { "token", controlToken }, { "parent", node.parentId }, { "depth", node.depth },
                        { "idToken", hash("id:" + id) }, { "classToken", hash("class:" + cls) }, { "nameToken", hash("name:" + name) }, { "nameLength", name.Length },
                        { "type", type == null ? "" : type.ProgrammaticName }, { "enabled", Object.Equals(Cached(node.element, AutomationElement.IsEnabledProperty), true) },
                        { "offscreen", false }, { "focused", Object.Equals(Cached(node.element, AutomationElement.HasKeyboardFocusProperty), true) },
                        { "family", known.Contains(id) ? "known-view" : cls.StartsWith("WindowsForms") ? "winforms" : Text(Cached(node.element, AutomationElement.FrameworkIdProperty)) == "WPF" ? "wpf" : "other" }
                    };
                    if (known.Contains(id)) item["automationId"] = id;
                    if (known.Contains(cls)) item["view"] = cls;
                    string label = Regex.Replace(name.Replace("&", "").Trim().TrimEnd(':').Trim(), @"\s+", " ").ToLowerInvariant();
                    if (labels.Contains(label)) item["label"] = label;
                    var boundsValue = Cached(node.element, AutomationElement.BoundingRectangleProperty);
                    var bounds = boundsValue is System.Windows.Rect ? (System.Windows.Rect)boundsValue : System.Windows.Rect.Empty;
                    if (!bounds.IsEmpty && new[] { bounds.X, bounds.Y, bounds.Width, bounds.Height }.All(v => !Double.IsNaN(v) && !Double.IsInfinity(v))) {
                        item["x"] = Math.Round(bounds.X); item["y"] = Math.Round(bounds.Y);
                        item["width"] = Math.Round(bounds.Width); item["height"] = Math.Round(bounds.Height);
                    }
                    bool hasValue = Object.Equals(Cached(node.element, AutomationElement.IsValuePatternAvailableProperty), true),
                        hasToggle = Object.Equals(Cached(node.element, AutomationElement.IsTogglePatternAvailableProperty), true),
                        hasSelection = Object.Equals(Cached(node.element, AutomationElement.IsSelectionItemPatternAvailableProperty), true),
                        hasGrid = Object.Equals(Cached(node.element, AutomationElement.IsGridPatternAvailableProperty), true);
                    // These are the four surveyed capabilities, not a full UIA
                    // pattern inventory. Never call GetSupportedPatterns per node.
                    var patterns = new List<int>();
                    var freshRequest = new CacheRequest { TreeScope = TreeScope.Element, AutomationElementMode = AutomationElementMode.None };
                    if (hasValue) { patterns.Add(ValuePattern.Pattern.Id); freshRequest.Add(ValuePattern.ValueProperty); freshRequest.Add(ValuePattern.IsReadOnlyProperty); item["hasValue"] = true; item["valueReadable"] = false; }
                    if (hasToggle) { patterns.Add(TogglePattern.Pattern.Id); freshRequest.Add(TogglePattern.ToggleStateProperty); }
                    if (hasSelection) { patterns.Add(SelectionItemPattern.Pattern.Id); freshRequest.Add(SelectionItemPattern.IsSelectedProperty); }
                    if (hasGrid) { patterns.Add(GridPattern.Pattern.Id); freshRequest.Add(GridPattern.RowCountProperty); freshRequest.Add(GridPattern.ColumnCountProperty); }
                    item["patternCount"] = patterns.Count; item["patterns"] = patterns.ToArray();
                    if (patterns.Count > 0 && watch.ElapsedMilliseconds < 1200) {
                        try {
                            // Values are fetched freshly only after this element's
                            // password/process/visibility checks. No value cache
                            // survives this observation or includes descendants.
                            var fresh = node.element.GetUpdatedCache(freshRequest); cacheReads++;
                            var value = hasValue ? Cached(fresh, ValuePattern.ValueProperty) : null;
                            if (value is string) { item["valueLength"] = ((string)value).Length; item["valueToken"] = hash("value:" + (string)value); item["valueReadable"] = true; }
                            var readOnly = hasValue ? Cached(fresh, ValuePattern.IsReadOnlyProperty) : null;
                            if (readOnly is bool) item["writable"] = !(bool)readOnly;
                            var toggle = hasToggle ? Cached(fresh, TogglePattern.ToggleStateProperty) : null;
                            if (toggle is ToggleState) item["toggle"] = (int)(ToggleState)toggle;
                            var selected = hasSelection ? Cached(fresh, SelectionItemPattern.IsSelectedProperty) : null;
                            if (selected is bool) item["selected"] = (bool)selected;
                            var rows = hasGrid ? Cached(fresh, GridPattern.RowCountProperty) : null;
                            var columns = hasGrid ? Cached(fresh, GridPattern.ColumnCountProperty) : null;
                            if (rows is int) item["rows"] = (int)rows;
                            if (columns is int) item["columns"] = (int)columns;
                        } catch { errors++; }
                    }
                    controls.Add(item);
                    }
                    if (node.deferChildren || !expanded.Add(runtimeId)) continue;
                    if (node.depth >= 24) { errors++; continue; }
                    if (watch.ElapsedMilliseconds >= 1200) { limited = true; break; }
                    if (node.priority) {
                        try {
                            // Only the validated focused parent/known view gets a
                            // shallow identity batch. No values and no Subtree
                            // scope: avoid a provider round trip per sibling.
                            var childRequest = ObservationIdentityRequest();
                            childRequest.TreeScope = TreeScope.Element | TreeScope.Children;
                            childRequest.TreeFilter = Automation.ControlViewCondition;
                            var batch = node.element.GetUpdatedCache(childRequest); cacheReads++;
                            var cachedChildren = batch.CachedChildren;
                            var children = cachedChildren.Cast<AutomationElement>().Take(1600).ToArray();
                            if (cachedChildren.Count > children.Length) limited = true;
                            var ordered = Enumerable.Range(0, children.Length).Select(i => children[(i + scanOffset) % children.Length])
                                .OrderBy(ObservationFieldPriority).ToArray();
                            // Read critical sibling editors before descending
                            // into any one editor's provider children. Normal
                            // copies below retain eventual child traversal.
                            for (int i = ordered.Length - 1; i >= 0; i--) pending.Push(new ObservationNode {
                                element = ordered[i], parentId = controlToken, depth = node.depth + 1 });
                            for (int i = ordered.Length - 1; i >= 0; i--) if (ObservationFieldPriority(ordered[i]) < 4) pending.Push(new ObservationNode {
                                element = ordered[i], parentId = controlToken, depth = node.depth + 1, deferChildren = true });
                            continue;
                        } catch { errors++; }
                    }
                    var child = ObservationChildren(node, controlToken, identityRequest, scanOffset, watch, ref cacheReads, ref limited);
                    if (child != null) pending.Push(child);
                } catch { errors++; }
            }
        }
        return new { ok = true, code = "OK", controls, nodeCount = controls.Count, visitedCount = visited, errors, scanOffset, cacheReads, prioritySeeds, focusSeedStatus,
            elapsedMs = watch.ElapsedMilliseconds, partial = limited || errors > 0 || pending.Count > 0 };
    }
    // Read-only automatic workflow capture. Names below come from the shipped
    // XAML; Name and AutomationId are deliberately checked separately.
    static readonly Dictionary<string, string> WorkflowFields = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) {
        { "MessageDirectionsTextEdit", "message_sig" }, { "OrderSigTextBox", "order_sig" },
        { "DirectionsSigTextEdit", "draft_sig" }, { "LinkedSigTextBox", "linked_sig" },
        { "DefaultDirectionsTextEdit", "default_sig" }, { "StructuredSigTextEdit", "structured_sig" },
        { "RxEntryPrescription_QtyEdit", "quantity" }, { "RxEntryPrescription_DaysSupplyEdit", "days_supply" },
        { "RxEntryStartDate", "start_date" }, { "RxEntry_StartDate", "start_date" },
        { "RxEntryPrescription_DeliveryDate", "delivery_date" }, { "RxEntryPrescription_DeliveryId", "delivery_id" },
        { "NewBatchLookupEdit", "batch" }, { "RxBatch", "batch" }, { "DrugInfoTextEdit", "drug" },
        { "RxEntryPrescription_PackageType", "package_type" },
        { "RxEntryPrescription_ProfileOnly", "profileOnly" },
        { "WrittenDrugTextEdit", "writtenDrug" }, { "SelectedDrugTextEdit", "selectedDrug" }, { "NdcLabel", "ndc" },
        { "BackButton", "backButtonText" }, { "NextButton", "nextButtonText" }, { "CancelButton", "cancelButtonText" }
    };
    static string WorkflowPage(string id, string name, string cls) {
        foreach (string value in new[] { id, name, cls }) {
            if (value == "DirectionsView" || value == "ERxWorkQueueDirectionsView") return "directions";
            if (value == "ProductSelectionView" || value == "ERxWorkQueueProductSelectionView" || value == "ERxWorkQueueProductSelectionHL7View") return "product_selection";
            if (value == "ERxWorkQueueView" || value == "WorkQueueView") return "work_queue";
            if (value == "PatientOrdersView" || value == "ERxWorkQueuePatientOrdersView") return "patient_orders";
            if (value == "RxEntryViewControl" || value == "RxEntryView") return "rx_entry";
            if (value == "PatientSelectionView") return "patient_selection";
            if (value == "FacilitySelectionView") return "facility_selection";
            if (value == "AdmitPatientView") return "admit_patient";
            if (value == "OrderSelectionView") return "order_selection";
            if (value == "ChangePatientView") return "change_patient";
            if (value == "GenericSubstitutionView" || value == "GenericSubstitutionHL7View") return "generic_substitution";
            if (value == "BiosimilarSubstitutionView") return "biosimilar_substitution";
            if (value == "HouseStockView") return "house_stock";
        }
        return "";
    }
    static bool WorkflowWithin(AutomationElement element, string ancestor, EntryWindow entry) {
        for (int depth = 0; element != null && depth < 32; depth++) {
            var c = element.Current;
            if (c.ProcessId != entry.pid || c.IsPassword) return false;
            if (c.IsOffscreen && (depth == 0 || WorkflowPage(c.AutomationId, c.Name, c.ClassName) != "" || DatasetView(c.AutomationId) || DatasetView(c.ClassName))) return false;
            if (Id(element) == ancestor) return true;
            element = TreeWalker.RawViewWalker.GetParent(element);
        }
        return false;
    }
    static readonly string[] WizardLabels = { "_Process Request", "_Process Denial", "_Refuse Request", "_Quit", "_Back", "_Next", "_Cancel", "_Finish",
        "Process Request", "Process Denial", "Refuse Request", "Quit", "Back", "Next", "Cancel", "Finish" };
    static string WizardButtonText(AutomationElement button, EntryWindow entry) {
        // WPF AutomationProperties.Name can mask the dynamic Content string.
        // Read only fixed known labels from this button or its own descendants.
        var watch = Stopwatch.StartNew(); var pending = new Stack<AutomationElement>();
        var labels = new HashSet<string>(); pending.Push(button); int visited = 0;
        while (pending.Count > 0) {
            if (++visited > 32 || watch.ElapsedMilliseconds > 200) throw new InvalidOperationException();
            var element = pending.Pop();
            if (!WorkflowWithin(element, Id(button), entry)) continue;
            var current = element.Current;
            string label = (current.Name ?? "").Trim();
            if (WizardLabels.Contains(label)) labels.Add(label.StartsWith("_") ? label : "_" + label);
            var child = TreeWalker.RawViewWalker.GetFirstChild(element); int siblings = 0;
            while (child != null) {
                if (++siblings > 32 || watch.ElapsedMilliseconds > 200) throw new InvalidOperationException();
                pending.Push(child); child = TreeWalker.RawViewWalker.GetNextSibling(child);
            }
        }
        if (labels.Count != 1) throw new InvalidOperationException();
        return labels.First();
    }
    static string WorkflowText(AutomationElement element, DatasetScope scope, EntryWindow entry, string role = null) {
        if (!WorkflowWithin(element, scope.id, entry)) throw new InvalidOperationException();
        object pattern;
        if (role == "backButtonText" || role == "nextButtonText" || role == "cancelButtonText") return WizardButtonText(element, entry);
        if (element.TryGetCurrentPattern(TogglePattern.Pattern, out pattern))
            return ((TogglePattern)pattern).Current.ToggleState.ToString();
        if (element.TryGetCurrentPattern(ValuePattern.Pattern, out pattern)) {
            string value = ((ValuePattern)pattern).Current.Value;
            if (value == null || value.Length > 4000) throw new InvalidOperationException();
            if (value.Length >= 2000) {
                if (!element.TryGetCurrentPattern(TextPattern.Pattern, out pattern)) throw new InvalidOperationException();
                return DatasetDocumentText((TextPattern)pattern, 4000, true);
            }
            return value;
        }
        if (element.TryGetCurrentPattern(TextPattern.Pattern, out pattern)) return DatasetDocumentText((TextPattern)pattern, 4000, false);
        if (role == "ndc" && element.Current.ControlType == ControlType.Text) {
            string text = element.Current.Name;
            if (text != null && text.Length <= 128) return text;
        }
        throw new InvalidOperationException();
    }
    // Owned window titles are classified only into fixed codes; unknown titles
    // and other modal text are never returned. Ordinary expanded text retains
    // the existing OK/unpaired observation contract.
    // Ownership proves the displayed window, never which order produced its text.
    static object OrdinaryPreview(EntryWindow entry) {
        var clock = Stopwatch.StartNew();
        try {
            var dialogs = new List<IntPtr>(); int windows = 0; bool limited = false;
            EnumWindows(delegate(IntPtr handle, IntPtr unused) {
                if (++windows > 1024 || clock.ElapsedMilliseconds > 1000) { limited = true; return false; }
                uint pid; GetWindowThreadProcessId(handle, out pid);
                if (pid != entry.pid || handle.ToInt64() == entry.handle || !IsWindowVisible(handle) || !WatchOwned(handle, entry)) return true;
                dialogs.Add(handle);
                return dialogs.Count < 2;
            }, IntPtr.Zero);
            if (limited) return new { code = "READ_LIMIT" };
            if (dialogs.Count == 0) return new { code = "NONE" };
            if (dialogs.Count != 1) return new { code = "AMBIGUOUS_DIALOGS" };
            var handleFound = dialogs[0];
            var caption = new StringBuilder(80); GetWindowText(handleFound, caption, caption.Capacity);
            string modalCode;
            switch (caption.ToString()) {
                case "Expanded Sig Text": modalCode = "EXPANDED_SIG_TEXT"; break;
                case "Error": modalCode = "BLOCKING_ERROR_MODAL"; break;
                case "D/C Order": modalCode = "DC_ORDER_CONFIRMATION_MODAL"; break;
                case "Abort Processing": modalCode = "ABORT_PROCESSING_MODAL"; break;
                case "Processing Time Expired": modalCode = "SESSION_TIMEOUT_MODAL"; break;
                case "Confirmation": modalCode = "CONFIRMATION_MODAL"; break;
                default: modalCode = "UNEXPECTED_OWNED_MODAL"; break;
            }
            if (modalCode != "EXPANDED_SIG_TEXT") return new { code = modalCode, previewBlocked = true };
            var root = AutomationElement.FromHandle(handleFound);
            string rootId = Id(root);
            var pending = new Stack<KeyValuePair<AutomationElement, int>>();
            pending.Push(new KeyValuePair<AutomationElement, int>(root, 0));
            var candidates = new List<KeyValuePair<AutomationElement, string>>(); int visited = 0;
            while (pending.Count > 0) {
                if (++visited > 256 || clock.ElapsedMilliseconds > 1000) return new { code = "READ_LIMIT" };
                var next = pending.Pop(); var element = next.Key; var c = element.Current;
                if (c.ProcessId != entry.pid || c.IsOffscreen || c.IsPassword || c.ControlType == ControlType.Button || c.ControlType == ControlType.TitleBar) continue;
                string value = null; object pattern;
                if (c.ControlType == ControlType.Text || c.ControlType == ControlType.Document || c.ControlType == ControlType.Edit) {
                    if (element.TryGetCurrentPattern(TextPattern.Pattern, out pattern)) value = DatasetDocumentText((TextPattern)pattern, 4000, false);
                    else if (element.TryGetCurrentPattern(ValuePattern.Pattern, out pattern) && ((ValuePattern)pattern).Current.IsReadOnly) value = ((ValuePattern)pattern).Current.Value;
                    else if (c.ControlType == ControlType.Text) value = c.Name;
                    if (value != null && value.Length > 4000) return new { code = "TEXT_UNAVAILABLE" };
                    if (!String.IsNullOrWhiteSpace(value)) candidates.Add(new KeyValuePair<AutomationElement, string>(element, value));
                    if (candidates.Count > 16) return new { code = "READ_LIMIT" };
                }
                var child = TreeWalker.RawViewWalker.GetFirstChild(element); int siblings = 0;
                if (child != null && next.Value >= 24) return new { code = "READ_LIMIT" };
                while (child != null) {
                    if (++siblings > 256 || clock.ElapsedMilliseconds > 1000) return new { code = "READ_LIMIT" };
                    pending.Push(new KeyValuePair<AutomationElement, int>(child, next.Value + 1));
                    child = TreeWalker.RawViewWalker.GetNextSibling(child);
                }
            }
            // Collapse a wrapper only when its one descendant has identical text.
            // Independent sibling texts, even identical ones, stay ambiguous.
            var unique = candidates.GroupBy(p => Id(p.Key)).Select(g => g.First()).ToArray();
            var leaves = unique.Where(p => !unique.Any(q => Id(p.Key) != Id(q.Key) && PreviewWithin(q.Key, Id(p.Key), entry.pid, clock))).ToArray();
            if (leaves.Length != 1 || unique.Any(p => p.Value != leaves[0].Value)) return new { code = "TEXT_UNAVAILABLE" };
            var selected = leaves[0]; string text = selected.Value; object readPattern;
            string again = selected.Key.TryGetCurrentPattern(TextPattern.Pattern, out readPattern) ? DatasetDocumentText((TextPattern)readPattern, 4000, false)
                : selected.Key.TryGetCurrentPattern(ValuePattern.Pattern, out readPattern) ? ((ValuePattern)readPattern).Current.Value : selected.Key.Current.Name;
            var finalTitle = new StringBuilder(80); GetWindowText(handleFound, finalTitle, finalTitle.Capacity);
            if (text != again || finalTitle.ToString() != "Expanded Sig Text" || !IsWindowVisible(handleFound) || !WatchOwned(handleFound, entry)
                || Id(AutomationElement.FromHandle(handleFound)) != rootId || !PreviewWithin(selected.Key, rootId, entry.pid, clock)) return new { code = "WINDOW_CHANGED" };
            return new { code = "OK", modalKind = "EXPANDED_SIG_TEXT", dialogId = rootId, text, association = "unpaired", evidence = "owned_dialog_text" };
        } catch (TimeoutException) { return new { code = "READ_LIMIT" }; }
        catch { return new { code = "TEXT_UNAVAILABLE" }; }
    }
    static bool PreviewWithin(AutomationElement element, string ancestor, int pid, Stopwatch clock) {
        for (int depth = 0; element != null && depth < 32; depth++) {
            if (clock.ElapsedMilliseconds > 1000) throw new TimeoutException();
            var c = element.Current;
            if (c.ProcessId != pid || c.IsPassword || c.IsOffscreen) return false;
            if (Id(element) == ancestor) return true;
            element = TreeWalker.RawViewWalker.GetParent(element);
        }
        return false;
    }
    static object WorkflowFailure(string code, object preview, string readPhase, bool partial = false, string limitedReason = null, int visitedCount = 0, long elapsedMs = 0) {
        return new { ok = false, code, partial, preview, readPhase, limitedReason, visitedCount, elapsedMs };
    }
    static object WorkflowSnapshot(EntryWindow entry, string testProcess) {
        if (entry == null) return DatasetFailure("SELECTION_REQUIRED");
        if (NotResponding(entry, testProcess)) return DatasetFailure("FRAMEWORK_NOT_RESPONDING");
        object preview = null;
        string readPhase = "scope_discovery";
        try {
            var root = RememberedRoot(entry, testProcess);
            // Preview is independent of order identity and uses its own budget.
            // Keep a verified owned dialog even when the order tree is too large.
            preview = OrdinaryPreview(entry);
            var watch = Stopwatch.StartNew();
            // Find only outer order scopes. FindAll(Descendants) used to walk
            // every cell inside each scope before the bounded reader even ran.
            var candidates = new List<AutomationElement>();
            var discovery = new Stack<KeyValuePair<AutomationElement, int>>();
            var request = ObservationIdentityRequest();
            request.Add(AutomationElement.LabeledByProperty);
            discovery.Push(new KeyValuePair<AutomationElement, int>(root.GetUpdatedCache(request), 0));
            int discoveryVisited = 0;
            while (discovery.Count > 0) {
                if (++discoveryVisited > 640 || watch.ElapsedMilliseconds > 3000) return WorkflowFailure("READ_LIMIT", preview, readPhase, true, watch.ElapsedMilliseconds > 3000 ? "time" : "nodes", discoveryVisited, watch.ElapsedMilliseconds);
                var nextScope = discovery.Pop(); var candidate = nextScope.Key;
                if (ObservationBoolean(candidate, AutomationElement.IsPasswordProperty) || !Object.Equals(Cached(candidate, AutomationElement.ProcessIdProperty), entry.pid)) continue;
                string candidateId = Text(Cached(candidate, AutomationElement.AutomationIdProperty)), candidateClass = Text(Cached(candidate, AutomationElement.ClassNameProperty));
                bool isScope = DatasetView(candidateId) || DatasetView(candidateClass) || WorkflowPage(candidateId, "", candidateClass) != "";
                if (isScope) {
                    if (WorkflowWithin(candidate, entry.id, entry)) candidates.Add(candidate);
                    if (candidates.Count > 32) return WorkflowFailure("READ_LIMIT", preview, readPhase, true, "scopes", discoveryVisited, watch.ElapsedMilliseconds);
                    continue;
                }
                if (candidateId == "ERxTriageManagerView" || candidateClass == "ERxTriageManagerView" || Cached(candidate, AutomationElement.ControlTypeProperty) as ControlType == ControlType.DataGrid
                    || new[] { "ERxGrid", "ERxOrderGrid", "ERxPatientOrderGrid", "PatientOrdersGrid", "FolderGridControl" }.Contains(candidateId)) continue;
                var descendant = TreeWalker.RawViewWalker.GetFirstChild(candidate, request);
                if (nextScope.Value >= 24 && descendant != null) return WorkflowFailure("READ_LIMIT", preview, readPhase, true, "depth", discoveryVisited, watch.ElapsedMilliseconds);
                int siblings = 0;
                while (descendant != null) {
                    if (++siblings > 640 || watch.ElapsedMilliseconds > 3000) return WorkflowFailure("READ_LIMIT", preview, readPhase, true, watch.ElapsedMilliseconds > 3000 ? "time" : "siblings", discoveryVisited, watch.ElapsedMilliseconds);
                    discovery.Push(new KeyValuePair<AutomationElement, int>(descendant, nextScope.Value + 1));
                    descendant = TreeWalker.RawViewWalker.GetNextSibling(descendant, request);
                }
            }
            var outer = candidates.ToArray();
            if (outer.Length != 1) return WorkflowFailure(outer.Length == 0 ? "CURRENT_ORDER_UNAVAILABLE" : "CURRENT_ORDER_AMBIGUOUS", preview, readPhase);
            readPhase = "field_traversal";
            var scope = new DatasetScope { element = outer[0], id = Id(outer[0]) };
            var pending = new Stack<KeyValuePair<AutomationElement, int>>(); pending.Push(new KeyValuePair<AutomationElement, int>(scope.element, 0));
            var fields = new Dictionary<string, List<AutomationElement>>(); var pages = new HashSet<string>();
            var modes = new HashSet<string>(); int visited = 0;
            while (pending.Count > 0) {
                if (++visited > 640 || watch.ElapsedMilliseconds > 3000) return WorkflowFailure("READ_LIMIT", preview, readPhase, true, watch.ElapsedMilliseconds > 3000 ? "time" : "nodes", visited, watch.ElapsedMilliseconds);
                var next = pending.Pop(); var element = next.Key;
                if (ObservationBoolean(element, AutomationElement.IsPasswordProperty) || !Object.Equals(Cached(element, AutomationElement.ProcessIdProperty), entry.pid)) continue;
                string id = Text(Cached(element, AutomationElement.AutomationIdProperty)), name = Text(Cached(element, AutomationElement.NameProperty)), cls = Text(Cached(element, AutomationElement.ClassNameProperty));
                bool offscreen = ObservationBoolean(element, AutomationElement.IsOffscreenProperty);
                var page = WorkflowPage(id, name, cls);
                if (id == "ERxTriageManagerView" || cls == "ERxTriageManagerView" || offscreen && page != "") continue;
                if (!offscreen) {
                    if (page != "") pages.Add(page);
                    var type = Cached(element, AutomationElement.ControlTypeProperty) as ControlType;
                    // Dense detail/selection tables consume the whole raw-tree
                    // budget before adjacent editors are reached. PON extraction
                    // already has a separate bounded detail-grid reader.
                    if (id == "ERxGrid") { scope.grids.Add(element); continue; }
                    if (type == ControlType.DataGrid || new[] { "ERxOrderGrid", "ERxPatientOrderGrid", "PatientOrdersGrid", "FolderGridControl" }.Contains(id)) continue;
                    string label = Cached(element, AutomationElement.LabeledByProperty) is AutomationElement ? DatasetLabel(element) : NormalizeDatasetLabel(name);
                    if (PonLabel.IsMatch(label) || PonInline.IsMatch(name)) scope.pons.Add(element);
                    string role;
                    if (!WorkflowFields.TryGetValue(id, out role)) WorkflowFields.TryGetValue(name, out role);
                    if (role == null && (type == ControlType.Edit || type == ControlType.Document || type == ControlType.ComboBox)) {
                        if (Regex.IsMatch(label, @"^(?:SIG|Prescription SIG|SIG code)$", RegexOptions.IgnoreCase)) role = "draft_sig";
                        else if (Regex.IsMatch(label, @"^(?:Administration Times|Admin Times)$", RegexOptions.IgnoreCase)) role = "admin_times";
                        else if (Regex.IsMatch(label, @"^(?:Drug name|Drug|Product)$", RegexOptions.IgnoreCase)) role = "drug";
                        else if (Regex.IsMatch(label, @"^(?:Quantity|Qty)$", RegexOptions.IgnoreCase)) role = "quantity";
                        else if (Regex.IsMatch(label, @"^Days['’]? supply$", RegexOptions.IgnoreCase)) role = "days_supply";
                        else if (Regex.IsMatch(label, @"^Package type$", RegexOptions.IgnoreCase)) role = "package_type";
                        else if (Regex.IsMatch(label, @"^Start date$", RegexOptions.IgnoreCase)) role = "start_date";
                        else if (Regex.IsMatch(label, @"^Delivery date$", RegexOptions.IgnoreCase)) role = "delivery_date";
                        else if (Regex.IsMatch(label, @"^(?:Rx batch|Batch)$", RegexOptions.IgnoreCase)) role = "batch";
                    }
                    if (role != null) { if (!fields.ContainsKey(role)) fields[role] = new List<AutomationElement>(); fields[role].Add(element); }
                    string modeName = new[] { "UseOrderSigRadioButton", "DirectionsFromTheMessageRadioButton", "DirectionsFromLinkedOrderRadioButton", "UseDefaultDirectionsRadioButton" }.FirstOrDefault(n => n == id || n == name);
                    if (modeName != null) {
                        object p;
                        if (element.TryGetCurrentPattern(SelectionItemPattern.Pattern, out p) && ((SelectionItemPattern)p).Current.IsSelected) modes.Add(modeName);
                        else if (element.TryGetCurrentPattern(TogglePattern.Pattern, out p) && ((TogglePattern)p).Current.ToggleState == ToggleState.On) modes.Add(modeName);
                    }
                }
                var child = TreeWalker.RawViewWalker.GetFirstChild(element, request);
                if (next.Value >= 24 && child != null) return WorkflowFailure("READ_LIMIT", preview, readPhase, true, "depth", visited, watch.ElapsedMilliseconds);
                int siblings = 0;
                while (child != null) {
                    if (++siblings > 640 || watch.ElapsedMilliseconds > 3000) return WorkflowFailure("READ_LIMIT", preview, readPhase, true, watch.ElapsedMilliseconds > 3000 ? "time" : "siblings", visited, watch.ElapsedMilliseconds);
                    pending.Push(new KeyValuePair<AutomationElement, int>(child, next.Value + 1)); child = TreeWalker.RawViewWalker.GetNextSibling(child, request);
                }
            }
            // WorkQueue is a shell around the selected wizard page.
            if (pages.Count > 1) pages.Remove("work_queue");
            if (pages.Count > 1) return WorkflowFailure("CURRENT_ORDER_AMBIGUOUS", preview, readPhase);
            readPhase = "order_identity";
            string[] before; try { before = DatasetPons(scope, entry, watch); } catch { before = new string[0]; }
            if (before.Length > 1) return WorkflowFailure("PON_AMBIGUOUS", preview, readPhase);
            readPhase = "field_read";
            var values = new Dictionary<string, string>(); var unavailable = new List<string>();
            var unavailableReasons = new Dictionary<string, string>(); int aliasesCollapsed = 0;
            foreach (var pair in fields) {
                // DevExpress repeats the named wrapper on its PART_Editor.
                // Collapse only proven ancestor/descendant aliases of this role;
                // two independent sibling editors remain ambiguous.
                var unique = pair.Value.GroupBy(e => Id(e)).Select(g => g.First()).ToArray();
                var editors = unique.Where(e => !unique.Any(child => Id(child) != Id(e) && WorkflowWithin(child, Id(e), entry))).ToArray();
                aliasesCollapsed += unique.Length - editors.Length;
                if (editors.Length != 1) { unavailable.Add(pair.Key); unavailableReasons[pair.Key] = "AMBIGUOUS_CONTROLS"; continue; }
                try {
                    if (watch.ElapsedMilliseconds > 3000) return WorkflowFailure("READ_LIMIT", preview, readPhase, true, "time", visited, watch.ElapsedMilliseconds);
                    bool wizardButton = pair.Key == "backButtonText" || pair.Key == "nextButtonText" || pair.Key == "cancelButtonText";
                    string enabledRole = wizardButton ? pair.Key.Replace("Text", "Enabled") : null;
                    bool enabledBefore = wizardButton && editors[0].Current.IsEnabled;
                    string value = WorkflowText(editors[0], scope, entry, pair.Key);
                    if (value != WorkflowText(editors[0], scope, entry, pair.Key) ||
                        wizardButton && enabledBefore != editors[0].Current.IsEnabled) return WorkflowFailure("ORDER_CHANGED", preview, readPhase);
                    values[pair.Key] = value;
                    if (wizardButton) values[enabledRole] = enabledBefore ? "true" : "false";
                } catch { unavailable.Add(pair.Key); unavailableReasons[pair.Key] = "TEXT_OR_LINEAGE_UNAVAILABLE"; }
            }
            readPhase = "order_identity";
            string[] after; try { after = DatasetPons(scope, entry, watch); } catch { after = new string[0]; }
            if (!before.SequenceEqual(after) || !WorkflowWithin(scope.element, entry.id, entry)) return WorkflowFailure("ORDER_CHANGED", preview, readPhase);
            string mode = modes.Count != 1 ? "unknown" : modes.First() == "UseOrderSigRadioButton" ? "order" : modes.First() == "DirectionsFromTheMessageRadioButton" ? "message" : modes.First() == "DirectionsFromLinkedOrderRadioButton" ? "linked" : "default";
            return new { ok = true, code = "OK", view = pages.FirstOrDefault() ?? "order_window", pon = before.FirstOrDefault(),
                fields = values, unavailable, unavailableReasons, aliasesCollapsed, sigMode = mode, partial = false,
                association = before.Length == 1 ? "pon_observed" : "unpaired", preview, visitedCount = visited, elapsedMs = watch.ElapsedMilliseconds };
        } catch { return WorkflowFailure("WINDOW_UNAVAILABLE", preview, readPhase); }
    }
    [StructLayout(LayoutKind.Sequential)] struct WatchMessage { public IntPtr hwnd; public uint message; public UIntPtr wParam; public IntPtr lParam; public uint time; public int x, y; public uint reserved; }
    delegate void WatchCallback(IntPtr hook, uint eventId, IntPtr hwnd, int objectId, int childId, uint threadId, uint time);
    [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr module, WatchCallback callback, uint pid, uint thread, uint flags);
    [DllImport("user32.dll")] static extern bool UnhookWinEvent(IntPtr hook);
    [DllImport("user32.dll")] static extern int GetMessage(out WatchMessage message, IntPtr hwnd, uint min, uint max);
    [DllImport("user32.dll")] static extern bool TranslateMessage(ref WatchMessage message);
    [DllImport("user32.dll")] static extern IntPtr DispatchMessage(ref WatchMessage message);
    [DllImport("user32.dll")] static extern bool PostThreadMessage(uint thread, uint message, UIntPtr wParam, IntPtr lParam);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
    static bool WatchOwned(IntPtr hwnd, EntryWindow entry) {
        for (int depth = 0; hwnd != IntPtr.Zero && depth < 32; depth++) {
            uint pid; GetWindowThreadProcessId(hwnd, out pid); if (pid != entry.pid) return false;
            if (hwnd.ToInt64() == entry.handle) return true;
            var parent = GetParent(hwnd); hwnd = parent != IntPtr.Zero ? parent : GetWindow(hwnd, 4);
        }
        return false;
    }
    static int WatchEvents(EntryWindow entry, string testProcess, int parentPid, bool testUiaUnavailable) {
        if (entry == null) throw new InvalidOperationException("Observation window required.");
        var root = RememberedRoot(entry, testProcess); uint threadId = GetCurrentThreadId();
        var gate = new object(); var clock = Stopwatch.StartNew(); long lastGeneric = -1000; int suppressed = 0;
        bool uia = false; var parent = parentPid > 0 ? Process.GetProcessById(parentPid) : null;
        Action<string, string, string> emitPhase = (kind, control, phase) => {
            lock (gate) {
                if (kind == "changed" && clock.ElapsedMilliseconds - lastGeneric < 100) { suppressed++; return; }
                if (kind == "changed") lastGeneric = clock.ElapsedMilliseconds;
                Console.WriteLine(Serialize(new { kind, control, uia, suppressed, phase })); Console.Out.Flush(); suppressed = 0;
            }
        };
        Action<string, string> emit = (kind, control) => emitPhase(kind, control, null);
        WatchCallback callback = (hook, ev, hwnd, obj, child, tid, time) => {
            if (ev == 0x800B || !WatchOwned(hwnd, entry)) return;
            // WatchOwned also accepts ordinary child controls for generic
            // wakeups. GA_ROOT follows parents only, so an owned top-level
            // window is its own root. Ownership alone does not prove modality.
            const uint GA_ROOT = 2;
            if ((ev == 0x8002 || ev == 0x8003) && obj == 0 && child == 0 &&
                hwnd.ToInt64() != entry.handle && GetAncestor(hwnd, GA_ROOT) == hwnd) {
                emitPhase("modal_transition", "", ev == 0x8002 ? "open" : "close");
                return;
            }
            emit("changed", "");
        };
        var hook1 = SetWinEventHook(0x8002, 0x800E, IntPtr.Zero, callback, (uint)entry.pid, 0, 0);
        var hook2 = SetWinEventHook(3, 3, IntPtr.Zero, callback, (uint)entry.pid, 0, 0);
        var subscriptions = new Thread(() => {
            try {
                // Synthetic fixture only; the connector never supplies a test process.
                if (testProcess != null && testUiaUnavailable) throw new InvalidOperationException();
                var cache = new CacheRequest(); cache.TreeScope = TreeScope.Element;
                foreach (var property in new[] { AutomationElement.NameProperty, AutomationElement.AutomationIdProperty, AutomationElement.ProcessIdProperty, AutomationElement.IsPasswordProperty }) cache.Add(property);
                using (cache.Activate()) {
                    Automation.AddAutomationEventHandler(InvokePattern.InvokedEvent, root, TreeScope.Subtree, (sender, ev) => {
                        try {
                            var element = (AutomationElement)sender; var c = element.Cached;
                            if (c.ProcessId != entry.pid || c.IsPassword) return;
                            string name = c.AutomationId, value = (c.Name ?? "").Replace("&", "").Replace("_", "").Trim();
                            var known = new[] { "BackButton", "NextButton", "CancelButton", "PreviewSigButton", "PreviewLinkedSigButton", "AddSplitButton", "RemoveSplitButton", "NewBatchButton", "EditButton", "AppendDefaultButton" };
                            if (!known.Contains(name)) name = known.Contains(c.Name) ? c.Name :
                                Regex.IsMatch(value, @"^(?:Save|Done|Save and Close|Process Request|Refuse Request|Preview Sig|Quit|Cancel|Next|Back)$", RegexOptions.IgnoreCase) ? value.ToLowerInvariant() : "button";
                            emit("invoked", name);
                        } catch { emit("changed", ""); }
                    });
                    Automation.AddAutomationPropertyChangedEventHandler(root, TreeScope.Subtree, (sender, ev) => emit("changed", ""), ValuePattern.ValueProperty, AutomationElement.IsOffscreenProperty, SelectionItemPattern.IsSelectedProperty, TogglePattern.ToggleStateProperty);
                    Automation.AddStructureChangedEventHandler(root, TreeScope.Subtree, (sender, ev) => emit("changed", ""));
                }
                uia = true; emit("ready", "");
            } catch { emit(hook1 != IntPtr.Zero || hook2 != IntPtr.Zero ? "uia_unavailable" : "provider_unavailable", ""); }
        });
        subscriptions.IsBackground = true; subscriptions.SetApartmentState(ApartmentState.MTA); subscriptions.Start();
        using (var timer = new Timer(state => {
            try {
                using (var target = Process.GetProcessById(entry.pid)) {
                    if (parent != null && parent.HasExited || target.StartTime.ToUniversalTime().Ticks.ToString() != entry.started)
                        PostThreadMessage(threadId, 0x12, UIntPtr.Zero, IntPtr.Zero);
                    else emit("heartbeat", "");
                }
            } catch { PostThreadMessage(threadId, 0x12, UIntPtr.Zero, IntPtr.Zero); }
        }, null, 1000, 2000)) {
            try { emit("ready", ""); WatchMessage msg; while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0) { TranslateMessage(ref msg); DispatchMessage(ref msg); } }
            finally { if (hook1 != IntPtr.Zero) UnhookWinEvent(hook1); if (hook2 != IntPtr.Zero) UnhookWinEvent(hook2); GC.KeepAlive(callback); if (parent != null) parent.Dispose(); }
        }
        return 0;
    }
    // Test-runner-only capture of an actual HWND created and owned by THIS
    // process. No caller-supplied HWND, process, title, rect or desktop capture.
    // PrintWindow targets this fixture's surface; never use CopyFromScreen.
    [StructLayout(LayoutKind.Sequential)] struct FixtureRect { public int left, top, right, bottom; }
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out FixtureRect rect);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern IntPtr GetWindowDpiAwarenessContext(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool AreDpiAwarenessContextsEqual(IntPtr a, IntPtr b);
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr hwnd, IntPtr hdc, uint flags);
    static bool FixtureRectEqual(FixtureRect a, FixtureRect b) {
        return a.left == b.left && a.top == b.top && a.right == b.right && a.bottom == b.bottom;
    }
    static bool FixtureIntersects(FixtureRect a, FixtureRect b) {
        return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    }
    static object FixtureCaptureUnavailable(string reason) {
        return new { ok = false, code = "CAPTURE_UNAVAILABLE", reason };
    }
    static string GuardFixtureWindow(System.Windows.Forms.Form root, System.Windows.Forms.Form target,
        IntPtr expected, bool modal, out FixtureRect bounds) {
        bounds = new FixtureRect();
        if (root == null || target == null || expected == IntPtr.Zero || root.IsDisposed || target.IsDisposed ||
            !root.IsHandleCreated || !target.IsHandleCreated || target.Handle != expected) return "OWNERSHIP";
        uint pid, rootPid;
        int currentPid = Process.GetCurrentProcess().Id;
        if (GetWindowThreadProcessId(expected, out pid) != GetCurrentThreadId() || pid != currentPid ||
            GetWindowThreadProcessId(root.Handle, out rootPid) != GetCurrentThreadId() || rootPid != currentPid) return "OWNERSHIP";
        if (modal ? target == root || target.Owner != root || GetWindow(expected, 4) != root.Handle
                  : target != root || target.Owner != null || GetWindow(expected, 4) != IntPtr.Zero) return "OWNERSHIP";
        if (!root.Visible || !target.Visible || !IsWindowVisible(expected) || IsIconic(expected) || IsIconic(root.Handle)) return "NOT_VISIBLE";
        // Require a proven per-monitor-v2 context and 96 DPI. Other scale
        // factors and mixed-DPI behavior remain an explicit validation gap.
        if (!AreDpiAwarenessContextsEqual(GetWindowDpiAwarenessContext(expected), new IntPtr(-4)) ||
            GetDpiForWindow(expected) != 96 || GetDpiForWindow(root.Handle) != 96) return "DPI";
        if (!GetWindowRect(expected, out bounds) || bounds.right - bounds.left != 640 || bounds.bottom - bounds.top != 320)
            return "BOUNDS";
        var monitor = System.Windows.Forms.Screen.FromHandle(expected).Bounds;
        if (bounds.left < monitor.Left || bounds.top < monitor.Top || bounds.right > monitor.Right || bounds.bottom > monitor.Bottom)
            return "BOUNDS";
        // Conservative z-order gate: any visible overlapping top-level
        // window above this target blocks capture, including unknown overlays.
        // No attempt to activate, move or dismiss unrelated windows.
        var above = GetTopWindow(IntPtr.Zero); int count = 0;
        while (above != IntPtr.Zero && above != expected && count++ < 512) {
            if (IsWindowVisible(above) && !IsIconic(above)) {
                FixtureRect other;
                if (!GetWindowRect(above, out other) || FixtureIntersects(bounds, other)) return "OCCLUDED";
            }
            above = GetWindow(above, 2);
        }
        if (above != expected) return "OCCLUDED";
        if (GetForegroundWindow() != expected || !target.ContainsFocus) return "FOCUS";
        return null;
    }
    static object CaptureOwnedFixtureSurface(System.Windows.Forms.Form root, System.Windows.Forms.Form target, bool modal) {
        try {
            var expected = target.Handle; FixtureRect before, after;
            string hold = GuardFixtureWindow(root, target, expected, modal, out before);
            if (hold != null) return FixtureCaptureUnavailable(hold);
            using (var bitmap = new System.Drawing.Bitmap(640, 320))
            using (var graphics = System.Drawing.Graphics.FromImage(bitmap))
            using (var stream = new System.IO.MemoryStream()) {
                bool printed; var hdc = graphics.GetHdc();
                try { printed = PrintWindow(expected, hdc, 0); }
                finally { graphics.ReleaseHdc(hdc); }
                hold = GuardFixtureWindow(root, target, expected, modal, out after);
                if (hold != null || !FixtureRectEqual(before, after)) return FixtureCaptureUnavailable(hold ?? "BOUNDS");
                // Known fixture background is a canary against blank output.
                if (!printed || bitmap.GetPixel(10, 10).ToArgb() != target.BackColor.ToArgb())
                    return FixtureCaptureUnavailable("RENDER_FAILED");
                bitmap.Save(stream, System.Drawing.Imaging.ImageFormat.Png);
                if (stream.Length > 256 * 1024) return FixtureCaptureUnavailable("RENDER_FAILED");
                return new { ok = true, code = "SYNTHETIC_OWNED_HWND", width = 640, height = 320, dpi = 96,
                    surface = modal ? "owned_modal" : "root", png = Convert.ToBase64String(stream.ToArray()) };
            }
        } catch { return FixtureCaptureUnavailable("UNSUPPORTED"); }
    }
    static System.Windows.Forms.Form NewCaptureFixture(string label) {
        var form = new System.Windows.Forms.Form {
            Text = "Synthetic owned capture fixture", FormBorderStyle = System.Windows.Forms.FormBorderStyle.None,
            StartPosition = System.Windows.Forms.FormStartPosition.CenterScreen,
            Size = new System.Drawing.Size(640, 320), BackColor = System.Drawing.Color.FromArgb(17, 84, 122),
            ShowInTaskbar = true, AutoScaleMode = System.Windows.Forms.AutoScaleMode.None
        };
        var text = new System.Windows.Forms.Label { Text = label, ForeColor = System.Drawing.Color.White,
            AutoSize = false, Bounds = new System.Drawing.Rectangle(30, 30, 580, 80) };
        var button = new System.Windows.Forms.Button { Text = "Synthetic fixture only",
            Bounds = new System.Drawing.Rectangle(30, 140, 250, 45) };
        form.Controls.Add(text); form.Controls.Add(button); form.ActiveControl = button;
        return form;
    }
    static object OwnedFixtureCaptureTest(string mode) {
        if (!new[] { "root", "modal", "unowned", "bounds", "minimized", "occluded", "focus" }.Contains(mode))
            return FixtureCaptureUnavailable("INVALID_FIXTURE");
        try {
            // This flag is accepted exclusively by a standalone Windows smoke
            // invocation. The connector never calls this test or displays it.
            SetProcessDpiAwarenessContext(new IntPtr(-4));
            using (var root = NewCaptureFixture("SYNTHETIC ROOT - NO CLINICAL DATA")) {
                root.Show(); System.Windows.Forms.Application.DoEvents();
                if (mode == "modal") {
                    using (var modal = NewCaptureFixture("SYNTHETIC OWNED MODAL - NO CLINICAL DATA")) {
                        modal.Owner = root;
                        object result = FixtureCaptureUnavailable("FOCUS");
                        modal.Shown += delegate {
                            try { System.Windows.Forms.Application.DoEvents(); result = CaptureOwnedFixtureSurface(root, modal, true); }
                            finally { modal.Close(); }
                        };
                        modal.ShowDialog(root); return result;
                    }
                }
                if (mode == "unowned") {
                    using (var separate = NewCaptureFixture("SYNTHETIC UNOWNED WINDOW")) {
                        separate.Show(); System.Windows.Forms.Application.DoEvents();
                        return CaptureOwnedFixtureSurface(root, separate, true);
                    }
                }
                if (mode == "bounds") root.Size = new System.Drawing.Size(641, 320);
                if (mode == "minimized") root.WindowState = System.Windows.Forms.FormWindowState.Minimized;
                if (mode == "occluded" || mode == "focus") {
                    using (var blocker = NewCaptureFixture("SYNTHETIC OCCLUDER")) {
                        blocker.StartPosition = System.Windows.Forms.FormStartPosition.Manual;
                        blocker.Location = root.Location;
                        if (mode == "focus") {
                            // A non-overlapping owned blocker tests the foreground
                            // gate when the fixture monitor has sufficient room.
                            blocker.Size = new System.Drawing.Size(100, 80);
                            var monitor = System.Windows.Forms.Screen.FromHandle(root.Handle).Bounds;
                            FixtureRect rootBounds;
                            if (!GetWindowRect(root.Handle, out rootBounds)) return FixtureCaptureUnavailable("FIXTURE_LAYOUT_UNAVAILABLE");
                            var corners = new[] {
                                new System.Drawing.Point(monitor.Left, monitor.Top),
                                new System.Drawing.Point(monitor.Right - 100, monitor.Top),
                                new System.Drawing.Point(monitor.Left, monitor.Bottom - 80),
                                new System.Drawing.Point(monitor.Right - 100, monitor.Bottom - 80)
                            };
                            bool placed = false;
                            foreach (var point in corners) {
                                var candidate = new FixtureRect { left = point.X, top = point.Y, right = point.X + 100, bottom = point.Y + 80 };
                                if (candidate.left >= monitor.Left && candidate.top >= monitor.Top && candidate.right <= monitor.Right &&
                                    candidate.bottom <= monitor.Bottom && !FixtureIntersects(rootBounds, candidate)) {
                                    blocker.Location = point; placed = true; break;
                                }
                            }
                            if (!placed) return FixtureCaptureUnavailable("FIXTURE_LAYOUT_UNAVAILABLE");
                        }
                        blocker.Show(root); System.Windows.Forms.Application.DoEvents();
                        if (mode == "focus") {
                            FixtureRect actualRoot, actualBlocker;
                            if (!GetWindowRect(root.Handle, out actualRoot) || !GetWindowRect(blocker.Handle, out actualBlocker) ||
                                FixtureIntersects(actualRoot, actualBlocker)) return FixtureCaptureUnavailable("FIXTURE_LAYOUT_UNAVAILABLE");
                        }
                        return CaptureOwnedFixtureSurface(root, root, false);
                    }
                }
                System.Windows.Forms.Application.DoEvents();
                return CaptureOwnedFixtureSurface(root, root, false);
            }
        } catch { return FixtureCaptureUnavailable("UNSUPPORTED"); }
    }
    // Only render controls created in this helper. Never copy desktop pixels,
    // select an external HWND, activate a window, or read clinical UI content.
    // This is a synthetic fixture image, NOT a capture of a real incident.
    static object SyntheticIncidentImage(string scenario) {
        if (scenario != "field_recalculated" && scenario != "route_policy_unknown")
            return new { ok = false, code = "CAPTURE_UNAVAILABLE" };
        try {
            using (var fixture = new System.Windows.Forms.Panel())
            using (var bitmap = new System.Drawing.Bitmap(640, 320))
            using (var stream = new System.IO.MemoryStream()) {
                fixture.Size = new System.Drawing.Size(640, 320);
                fixture.BackColor = System.Drawing.Color.White;
                var banner = new System.Windows.Forms.Label {
                    Text = "SYNTHETIC FIXTURE - NOT A LIVE SCREEN",
                    AutoSize = false, Bounds = new System.Drawing.Rectangle(20, 20, 600, 50),
                    ForeColor = System.Drawing.Color.DarkBlue
                };
                var heading = new System.Windows.Forms.Label {
                    Text = scenario == "field_recalculated" ? "Field changed - advancement held" : "Cutoff policy unknown - advancement held",
                    AutoSize = false, Bounds = new System.Drawing.Rectangle(20, 90, 600, 45)
                };
                var note = new System.Windows.Forms.Label {
                    Text = "Fixture-only rendering. No patient or prescription data.\r\nNo write will be retried. Technician review required.",
                    AutoSize = false, Bounds = new System.Drawing.Rectangle(20, 150, 600, 100)
                };
                fixture.Controls.Add(banner); fixture.Controls.Add(heading); fixture.Controls.Add(note);
                fixture.CreateControl();
                fixture.DrawToBitmap(bitmap, new System.Drawing.Rectangle(0, 0, 640, 320));
                bitmap.Save(stream, System.Drawing.Imaging.ImageFormat.Png);
                if (stream.Length > 256 * 1024) return new { ok = false, code = "CAPTURE_UNAVAILABLE" };
                return new { ok = true, code = "SYNTHETIC_FIXTURE_RENDER", png = Convert.ToBase64String(stream.ToArray()) };
            }
        } catch { return new { ok = false, code = "CAPTURE_UNAVAILABLE" }; }
    }
    [STAThread]
    public static int Main(string[] args) {
        Console.InputEncoding = Encoding.UTF8; Console.OutputEncoding = new UTF8Encoding(false);
        try {
            if (args.Length == 2 && args[0] == "--owned-fixture-capture") {
                Console.WriteLine(Serialize(OwnedFixtureCaptureTest(args[1]))); return 0;
            }
            if (args.Length == 3 && args[0] == "--accessibility-lease") return AccessibilityLease.Own(Int32.Parse(args[1]), args[2]);
            // Only the synthetic Windows test runner uses this argument. The connector never passes it.
            string testProcess = args.Length == 2 && args[0] == "--test-process" ? args[1] : null;
            var input = Map(Json.DeserializeObject(Console.In.ReadToEnd()));
            var action = Text(input["action"]);
            if (action == "synthetic-incident-image") { Console.WriteLine(Serialize(SyntheticIncidentImage(input.ContainsKey("scenario") ? Text(input["scenario"]) : ""))); return 0; }
            if (action == "docutrack") { Console.WriteLine(Serialize(DocuTrackQueue(testProcess))); return 0; }
            if (action == "target") { Console.WriteLine(Serialize(ChooseTarget(Text(input["field"]), testProcess))); return 0; }
            bool positionReview = input.ContainsKey("positionReview") && Object.Equals(input["positionReview"], true);
            if (action == "window") { Console.WriteLine(Serialize(ChooseEntryWindow(testProcess, positionReview))); return 0; }
            var entry = input.ContainsKey("entryWindow") ? InputWindow(input["entryWindow"]) : null;
            if (action == "queue-window") { Console.WriteLine(Serialize(AutoQueueWindow(testProcess, entry))); return 0; }
            if (action == "process-request") { Console.WriteLine(Serialize(ProcessQueueOnce(input, entry, testProcess))); return 0; }
            if (action == "watch") return WatchEvents(entry, testProcess, input.ContainsKey("parentPid") ? Convert.ToInt32(input["parentPid"]) : 0,
                testProcess != null && input.ContainsKey("testUiaUnavailable") && Object.Equals(input["testUiaUnavailable"], true));
            if (action == "workflow-snapshot") { Console.WriteLine(Serialize(WorkflowSnapshot(entry, testProcess))); return 0; }
            if (action == "dataset-snapshot") { Console.WriteLine(Serialize(DatasetSnapshot(entry, testProcess))); return 0; }
            if (action == "observe") { Console.WriteLine(Serialize(Observe(entry, input.ContainsKey("key") ? Text(input["key"]) : "", testProcess,
                input.ContainsKey("scanOffset") ? Convert.ToInt32(input["scanOffset"]) : 0))); return 0; }
            if (action == "entry-fields") {
                if (entry == null) throw new Exception("Choose the Framework entry window first.");
                Console.WriteLine(Serialize(InspectDraft(Scan(testProcess, false, false, entry)))); return 0;
            }
            if (action == "fill") {
                if (entry == null) throw new Exception("Choose the Framework entry window first.");
                Console.WriteLine(Serialize(FillDraft(input, entry, testProcess))); return 0;
            }
            if (action == "send") {
                var fields = Map(Map(input["expected"])["fields"]); string field = Text(input["field"]);
                if (!fields.ContainsKey(field)) throw new Exception("Choose the destination field in Framework first.");
                var destination = Map(fields[field]);
                entry = new EntryWindow { pid = Convert.ToInt32(destination["pid"]), started = Text(destination["started"]),
                    id = Text(destination["window"]), handle = Convert.ToInt32(destination["handle"]) };
            }
            var snapshot = Scan(testProcess, action == "detect" || action == "inspect", positionReview, entry, action == "inspect", false, action == "detect" || action == "inspect", action == "detect" && !(input.ContainsKey("armQueue") && Object.Equals(input["armQueue"], true)));
            object result = action == "detect" ? Detect(snapshot, null, null, testProcess != null && input.ContainsKey("armQueue") && Object.Equals(input["armQueue"], true), testProcess) : action == "inspect" ? (object)new { ok = true, diagnostics = snapshot } : action == "send" ? Send(input, snapshot, testProcess) : throwUnknown();
            Console.WriteLine(Serialize(result)); return 0;
        } catch (Exception error) { Console.WriteLine(Serialize(new { ok = false, uncertain = writeAttempted, error = error.Message })); return 0; }
    }
    static object throwUnknown() { throw new Exception("Unknown desktop action."); }
}
