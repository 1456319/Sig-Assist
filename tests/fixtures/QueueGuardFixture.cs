// Synthetic UI Automation metadata only. Never starts a desktop session.
using System;
public static class QueueGuardFixture {
    static WindowInfo w;
    static ControlInfo Add(string id, string parent, string type, string cls, bool enabled) {
        var c = new ControlInfo { id = id, parentId = parent, type = "ControlType." + type, className = cls, enabled = enabled };
        w.controls.Add(c);
        return c;
    }
    static void Reset() {
        w = new WindowInfo { id = "root", openErx = true };
        Add("root", "", "Window", "ThunderRT6MDIForm", true);
        Add("client", "root", "Pane", "MDIClient", true);
        Add("host", "client", "Window", "ThunderRT6FormDC", true);
        Add("title", "host", "TitleBar", "", true);
        Add("wizard", "host", "Custom", "ERxWorkQueueWizardView", true).inOpenErx = true;
        Add("background", "client", "Window", "ThunderRT6FormDC", false);
        Add("left", "background", "Pane", "ThunderRT6PictureBoxDC", false);
        Add("right", "background", "Pane", "ThunderRT6PictureBoxDC", false);
    }
    static void Check(string expected) {
        string actual = FrameworkDesktop.QueueBlocker(w);
        if (actual != expected) throw new Exception("Expected " + expected + " got " + actual);
        Reset();
    }
    public static void Main() {
        Reset(); Check(null);
        w.controls.RemoveRange(5, 3); Check(null);
        w.controls[5].enabled = true; Check("NESTED_WINDOW");
        w.controls[6].enabled = true; Check("NESTED_WINDOW");
        w.controls[5].className = "Unknown"; Check("NESTED_WINDOW");
        w.controls[4].parentId = "client"; Check("NESTED_WINDOW");
        w.controls[0].className = "Other"; Check("NESTED_WINDOW");
        w.controls[2].automationId = "ModalHost"; Check("DIALOG");
        w.controls[7].name = "EPCSMessageTextbox"; Check("EPCS_WARNING");
        Add("note", "wizard", "Edit", "", false).automationId = "HL7WarningTextbox"; Check("HL7_WARNING");
        Add("late", "wizard", "Window", "Child", true); Check("NESTED_WINDOW");
        Add("popup", "left", "Pane", "Child", false); Check("NESTED_WINDOW");
        Add("other", "client", "Window", "ThunderRT6FormDC", false); Check("NESTED_WINDOW");
        Add("other", "host", "Custom", "ERxWorkQueueWizardView", true); Check("NESTED_WINDOW");
        Add("message", "wizard", "Pane", "MessageBox", true); Check("DIALOG");
        Add("old", "wizard", "Window", "Modal", true).offscreen = true; Check(null);
        Console.WriteLine("Queue host and warning checks passed.");
    }
}
