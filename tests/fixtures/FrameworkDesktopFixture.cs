// Synthetic Windows UI only. No Framework installation or patient data needed.
using System;
using System.IO;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Collections.Generic;
public static class FrameworkDesktopFixture {
    [STAThread] public static void Main(string[] args) {
        var form = new Form { Text = "Synthetic Framework desktop test", Width = 1100, Height = 700 };
        var entry = new Panel { Name = "RxEntryViewControl", AccessibleName = "RxEntryViewControl", Left = 10, Top = 10, Width = 640, Height = 620 };
        var pon = new TextBox { AccessibleName = "PON", Text = "SYNTHETIC-1", Top = 20, Left = 20, Width = 500, ReadOnly = true };
        var sig = new TextBox { AccessibleName = "SIG", Text = "OLD SIG", Top = 60, Left = 20, Width = 500 };
        var times = new TextBox { AccessibleName = "Administration times", Text = "0900, 2100", Top = 100, Left = 20, Width = 500 };
        var second = new TextBox { AccessibleName = "PON", Text = "SYNTHETIC-2", Top = 140, Left = 20, Width = 500, ReadOnly = true, Visible = false };
        var patient = new TextBox { AccessibleName = "Patient ID", Text = "PAT-1", Top = 180, Left = 20, Width = 500, ReadOnly = true };
        var facility = new TextBox { AccessibleName = "Facility ID", Text = "FAC-1", Top = 220, Left = 20, Width = 500, ReadOnly = true };
        var drug = new TextBox { AccessibleName = "Drug name", Text = "Synthetic tablet", Top = 260, Left = 20, Width = 500, ReadOnly = true };
        var quantity = new TextBox { Name = "RxEntryPrescription_QtyEdit", AccessibleName = "Quantity", Text = "QUANTITY PRIVATE VALUE", Top = 300, Left = 20, Width = 500 };
        var days = new TextBox { Name = "RxEntryPrescription_DaysSupplyEdit", AccessibleName = "Days supply", Text = "DAYS PRIVATE VALUE", Top = 340, Left = 20, Width = 500 };
        var package = new TextBox { AccessibleName = "Package type", Text = "PACKAGE PRIVATE VALUE", Top = 380, Left = 20, Width = 500 };
        var start = new TextBox { Name = "RxEntry_StartDate", AccessibleName = "Start date", Text = "START PRIVATE VALUE", Top = 420, Left = 20, Width = 500 };
        var password = new TextBox { AccessibleName = "Refills", Text = "PASSWORD PRIVATE VALUE", UseSystemPasswordChar = true, Top = 460, Left = 20, Width = 500 };
        var hidden = new TextBox { Name = "RxEntryPrescription_DeliveryDate", AccessibleName = "Delivery date", Text = "HIDDEN PRIVATE VALUE", Visible = false, Top = 500, Left = 20, Width = 500 };
        var secondSig = new TextBox { AccessibleName = "SIG", Text = "OTHER SIG PRIVATE VALUE", Visible = false, Top = 500, Left = 20, Width = 500 };
        var sourceSig = new TextBox { Name = "OrderSigTextBox", AccessibleName = "Order SIG", Text = "SOURCE SIG PRIVATE VALUE", ReadOnly = true, Top = 540, Left = 20, Width = 240 };
        var previewSig = new TextBox { Name = "LinkedSigTextBox", AccessibleName = "Preview SIG", Text = "PREVIEW SIG PRIVATE VALUE", ReadOnly = true, Top = 540, Left = 280, Width = 240 };
        var richSig = new RichTextBox { Name = "paneRichEdit", AccessibleName = "SIG", Text = "RICH SIG PRIVATE VALUE", Visible = false, Top = 60, Left = 20, Width = 500, Height = 30 };
        var dcOption = new CheckBox { Text = "Dummy D/C option", AccessibleName = "Dummy D/C option",
            Checked = true, Visible = false, Left = 20, Top = 575, Width = 200 };
        var profileOnly = new CheckBox { Name = "RxEntryPrescription_ProfileOnly", AccessibleName = "RxEntryPrescription_ProfileOnly", Text = "Profile Only", Checked = true, Left = 250, Top = 575, Width = 140 };
        entry.Controls.AddRange(new Control[] { pon, sig, times, second, patient, facility, drug, quantity, days, package, start, password, hidden, secondSig, sourceSig, previewSig, richSig, dcOption, profileOnly });
        var quantityAliasWrapper = new Panel { Name = "RxEntryPrescription_QtyEdit", AccessibleName = "RxEntryPrescription_QtyEdit", Bounds = quantity.Bounds, Visible = false };
        var independentQuantity = new TextBox { Name = "RxEntryPrescription_QtyEdit", AccessibleName = "Quantity", Text = "INDEPENDENT SYNTHETIC QUANTITY", Left = 20, Top = 500, Width = 500, Visible = false };
        entry.Controls.Add(quantityAliasWrapper); entry.Controls.Add(independentQuantity);
        Panel observationGrid = null, denseObserver = null;
        var orderWrapper = new Panel { Name = "ERxWorkQueueWizardView", AccessibleName = "Order wrapper", Left = 0, Top = 0, Width = 660, Height = 650 };
        orderWrapper.Controls.Add(entry); form.Controls.Add(orderWrapper);
        // Standalone synthetic wizard views. The smoke never invokes buttons.
        // Native WinForms labels are not proof of WPF fixed-name AccessText.
        var wizardFixture = new Panel { Name = "WorkQueueView", AccessibleName = "WorkQueueView", Bounds = entry.Bounds, Visible = false };
        var wizardPon = new TextBox { AccessibleName = "PON", Text = "SYNTHETIC-1", ReadOnly = true, Left = 20, Top = 20, Width = 500 };
        var back = new Button { Name = "BackButton", Text = "_Process Request", Left = 20, Top = 300, Width = 160 };
        var next = new Button { Name = "NextButton", Text = "_Refuse Request", Left = 200, Top = 300, Width = 160 };
        var cancel = new Button { Name = "CancelButton", Text = "_Quit", Left = 380, Top = 300, Width = 160 };
        var written = new TextBox { Name = "WrittenDrugTextEdit", Text = "SYNTHETIC WRITTEN", ReadOnly = true, Left = 20, Top = 90, Width = 500 };
        var selected = new TextBox { Name = "SelectedDrugTextEdit", Text = "SYNTHETIC SELECTED", ReadOnly = true, Left = 20, Top = 140, Width = 500 };
        var ndc = new Label { Name = "NdcLabel", Text = "SYNTHETIC NDC", Left = 20, Top = 190, Width = 500 };
        int wizardInvocations = 0;
        foreach (var button in new[] { back, next, cancel }) button.Click += delegate { wizardInvocations++; };
        wizardFixture.Controls.AddRange(new Control[] { wizardPon, back, next, cancel, written, selected, ndc });
        orderWrapper.Controls.Add(wizardFixture);
        var otherOrder = new Panel { Name = "ERxWorkQueueWizardView", AccessibleName = "Other order", Visible = false, Left = 670, Top = 10, Width = 360, Height = 180 };
        otherOrder.Controls.Add(new TextBox { AccessibleName = "PON", Text = "UNRELATED-PON", Top = 20, Left = 10, Width = 300 });
        otherOrder.Controls.Add(new TextBox { AccessibleName = "SIG", Text = "UNRELATED SIG PRIVATE VALUE", Top = 60, Left = 10, Width = 300 });
        form.Controls.Add(otherOrder);
        bool recalculateDays = false, changePonOnSigWrite = false;
        sig.TextChanged += delegate { if (changePonOnSigWrite) pon.Text = "SYNTHETIC-CHANGED"; };
        quantity.TextChanged += delegate { if (recalculateDays) days.Text = "3"; };
        Panel decorations = null;
        var previewWindows = new List<Form>(); Label previewText = null;
        var timer = new Timer { Interval = 50 }; string seen = "";
        timer.Tick += delegate {
            try {
                var file = Path.Combine(args[0], "command.json"); if (!File.Exists(file)) return;
                var text = File.ReadAllText(file); if (text == seen) return;
                var command = new JavaScriptSerializer().Deserialize<Dictionary<string, string>>(text);
                if (command.ContainsKey("wizardFixture")) {
                    string mode = command["wizardFixture"];
                    if (mode == "closed") { wizardFixture.Visible = false; entry.Visible = true; }
                    else {
                        string view = mode == "substitution" ? "GenericSubstitutionView" : mode == "product" ? "ProductSelectionView" : "WorkQueueView";
                        wizardFixture.Name = view; wizardFixture.AccessibleName = view;
                        back.Text = mode == "denial" ? "_Process Denial" : mode == "queue" ? "_Process Request" : "_Back";
                        next.Text = mode == "queue" || mode == "denial" ? "_Refuse Request" : "_Next";
                        cancel.Text = mode == "queue" || mode == "denial" ? "_Quit" : "_Cancel";
                        next.Enabled = mode != "queue";
                        written.Visible = selected.Visible = ndc.Visible = mode == "product" || mode == "substitution";
                        entry.Visible = false; wizardFixture.Visible = true;
                    }
                }
                if (command.ContainsKey("wizardState")) File.WriteAllText(Path.Combine(args[0], "wizard-state.json"),
                    new JavaScriptSerializer().Serialize(new { invocations = wizardInvocations }));
                // Keep the HWND and its owner alive until the out-of-process
                // WinEvent listener has observed HIDE. Dispose on "closed".
                if (command.ContainsKey("hidePreview")) {
                    foreach (var window in previewWindows) window.Hide();
                }
                if (command.ContainsKey("preview")) {
                    foreach (var window in previewWindows) { window.Close(); window.Dispose(); }
                    previewWindows.Clear(); previewText = null;
                    string mode = command["preview"];
                    int count = mode == "twoOwned" ? 2 : mode == "closed" ? 0 : 1;
                    for (int i = 0; i < count; i++) {
                        var titles = new Dictionary<string, string> { { "wrongTitle", "Other text" }, { "error", "Error" }, { "dc", "D/C Order" },
                            { "abort", "Abort Processing" }, { "timeout", "Processing Time Expired" }, { "confirmation", "Confirmation" } };
                        string title; if (!titles.TryGetValue(mode, out title)) title = "Expanded Sig Text";
                        var dialog = new Form { Text = title, Width = 360, Height = 200,
                            StartPosition = FormStartPosition.Manual, Left = form.Left + 600 + i * 20, Top = form.Top + 150 + i * 20 };
                        previewText = new Label { Text = "SYNTHETIC EXPANDED PREVIEW", Left = 15, Top = 20, Width = 300, Height = 30 };
                        if (mode != "empty") dialog.Controls.Add(previewText);
                        if (mode == "twoText") dialog.Controls.Add(new Label { Text = "SYNTHETIC EXPANDED PREVIEW", Left = 15, Top = 60, Width = 300, Height = 30 });
                        if (mode == "dense") for (int j = 0; j < 20; j++) dialog.Controls.Add(new Label { Text = "SYNTHETIC CHUNK " + j, Left = j % 5 * 60, Top = 50 + j / 5 * 12, Width = 60, Height = 12 });
                        dialog.Controls.Add(new Button { Text = "OK", Left = 150, Top = 100 });
                        previewWindows.Add(dialog);
                        if (mode == "modal") form.BeginInvoke(new Action(delegate { dialog.ShowDialog(form); }));
                        else if (mode == "unowned") dialog.Show(); else dialog.Show(form);
                    }
                }
                if (command.ContainsKey("previewText") && previewText != null) previewText.Text = command["previewText"];
                if (command.ContainsKey("denseObserver")) {
                    if (command["denseObserver"] == "true" && denseObserver == null) {
                        denseObserver = new Panel { AccessibleName = "Synthetic dense workflow", Left = 550, Top = 10, Width = 80, Height = 240 };
                        denseObserver.SuspendLayout();
                        for (int i = 0; i < 660; i++) denseObserver.Controls.Add(new Label { Text = "Decoration " + i, Left = 0, Top = (i % 12) * 16, Width = 70, Height = 16 });
                        denseObserver.ResumeLayout(); entry.Controls.Add(denseObserver);
                    } else if (command["denseObserver"] != "true" && denseObserver != null) {
                        entry.Controls.Remove(denseObserver); denseObserver.Dispose(); denseObserver = null;
                    }
                }
                if (command.ContainsKey("pon")) pon.Text = command["pon"];
                if (command.ContainsKey("ponLabel")) pon.AccessibleName = command["ponLabel"];
                if (command.ContainsKey("changePonOnSigWrite")) changePonOnSigWrite = command["changePonOnSigWrite"] == "true";
                if (command.ContainsKey("sig")) sig.Text = command["sig"];
                if (command.ContainsKey("patient")) patient.Text = command["patient"];
                if (command.ContainsKey("recalculateDays")) recalculateDays = command["recalculateDays"] == "true";
                if (command.ContainsKey("quantity")) quantity.Text = command["quantity"];
                if (command.ContainsKey("quantityAliases")) {
                    if (command["quantityAliases"] == "true") { quantityAliasWrapper.Controls.Add(quantity); quantity.Left = 0; quantity.Top = 0; quantityAliasWrapper.Visible = true; }
                    else { entry.Controls.Add(quantity); quantity.Left = 20; quantity.Top = 300; quantityAliasWrapper.Visible = false; }
                }
                if (command.ContainsKey("independentQuantity")) independentQuantity.Visible = command["independentQuantity"] == "true";
                if (command.ContainsKey("observationGrid")) {
                    if (command["observationGrid"] == "true" && observationGrid == null) {
                        observationGrid = new Panel { Name = "ERxOrderGrid", AccessibleName = "Synthetic detail grid", Left = 550, Top = 10, Width = 70, Height = 300 };
                        observationGrid.SuspendLayout();
                        for (int i = 0; i < 800; i++) observationGrid.Controls.Add(new Label { Text = "Cell " + i, AccessibleName = "Synthetic cell " + i, Left = 0, Top = i % 20 * 14, Width = 60, Height = 14 });
                        observationGrid.ResumeLayout(); entry.Controls.Add(observationGrid);
                    } else if (command["observationGrid"] != "true" && observationGrid != null) { entry.Controls.Remove(observationGrid); observationGrid.Dispose(); observationGrid = null; }
                }
                if (command.ContainsKey("daysSupply")) days.Text = command["daysSupply"];
                if (command.ContainsKey("startDate")) start.Text = command["startDate"];
                if (command.ContainsKey("deliveryDate")) hidden.Visible = command["deliveryDate"] == "true";
                if (command.ContainsKey("showDcOption")) dcOption.Visible = command["showDcOption"] == "true";
                if (command.ContainsKey("draftState")) File.WriteAllText(Path.Combine(args[0], "draft-state.json"),
                    new JavaScriptSerializer().Serialize(new { quantity = quantity.Text, daysSupply = days.Text, startDate = start.Text, deliveryDate = hidden.Text }));
                if (command.ContainsKey("wide")) {
                    if (command["wide"] == "true" && decorations == null) {
                        decorations = new Panel { AccessibleName = "Decorative controls", Left = 670, Top = 10, Width = 390, Height = 620 };
                        decorations.SuspendLayout();
                        for (int i = 0; i < 1000; i++) decorations.Controls.Add(new Label { Text = "Decoration " + i, AccessibleName = "Decoration " + i, Left = (i % 3) * 120, Top = ((i / 3) % 30) * 20, Width = 110, Height = 18 });
                        decorations.ResumeLayout(); form.Controls.Add(decorations);
                    } else if (command["wide"] != "true" && decorations != null) { form.Controls.Remove(decorations); decorations.Dispose(); decorations = null; }
                }
                if (command.ContainsKey("focus")) { form.Activate(); if (command["focus"] == "quantity") quantity.Focus(); else sig.Focus(); }
                if (command.ContainsKey("sigLabel")) sig.AccessibleName = command["sigLabel"];
                if (command.ContainsKey("readonly")) sig.ReadOnly = command["readonly"] == "true";
                if (command.ContainsKey("duplicate")) second.Visible = command["duplicate"] == "true";
                if (command.ContainsKey("duplicateSig")) secondSig.Visible = command["duplicateSig"] == "true";
                if (command.ContainsKey("hidePon")) pon.Visible = command["hidePon"] != "true";
                if (command.ContainsKey("ponOutside")) { if (command["ponOutside"] == "true") orderWrapper.Controls.Add(pon); else entry.Controls.Add(pon); }
                if (command.ContainsKey("hideSig")) sig.Visible = command["hideSig"] != "true";
                if (command.ContainsKey("sigPassword")) sig.UseSystemPasswordChar = command["sigPassword"] == "true";
                if (command.ContainsKey("otherOrder")) otherOrder.Visible = command["otherOrder"] == "true";
                if (command.ContainsKey("richSig")) { richSig.Visible = command["richSig"] == "true"; sig.Visible = !richSig.Visible; }
                if (command.ContainsKey("richSigText")) richSig.Text = command["richSigText"];
                if (command.ContainsKey("snapshot")) File.WriteAllText(Path.Combine(args[0], "state.json"),
                    new JavaScriptSerializer().Serialize(new { focus = sig.Focused ? "sig" : quantity.Focused ? "quantity" : "other", decorativeControls = decorations == null ? 0 : decorations.Controls.Count }));
                if (command.ContainsKey("datasetState")) File.WriteAllText(Path.Combine(args[0], "dataset-state.json"),
                    new JavaScriptSerializer().Serialize(new {
                        sigLength = sig.TextLength, richSigLength = richSig.TextLength,
                        sigVisible = sig.Visible, richSigVisible = richSig.Visible,
                        sigReadOnly = sig.ReadOnly, sigMultiline = sig.Multiline,
                        sigMaxLength = sig.MaxLength, richSigMaxLength = richSig.MaxLength
                    }));
                seen = text; File.WriteAllText(Path.Combine(args[0], "ack.json"), text);
                // Acknowledge first, then deliberately stop pumping UI messages.
                // This affects only this synthetic test process.
                if (command.ContainsKey("hangMs")) System.Threading.Thread.Sleep(Math.Min(20000, Math.Max(0, Int32.Parse(command["hangMs"]))));
            } catch { }
        };
        form.Shown += delegate { File.WriteAllText(Path.Combine(args[0], "ready"), "ready"); timer.Start(); };
        Application.Run(form);
    }
}
