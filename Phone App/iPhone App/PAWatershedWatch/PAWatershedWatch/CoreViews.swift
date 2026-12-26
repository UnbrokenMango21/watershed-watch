import SwiftUI
import UIKit

struct HomeView: View {
    let model: AppModel
    @State private var updateNeeded = false

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: FieldTheme.l) {
                HomeFieldHeader(name: model.userDisplayName, cachedSiteCount: model.sites.count)
                if model.connection != .online {
                    ConnectionBanner(connection: model.connection)
                }
                if updateNeeded {
                    NoticeBanner(title: "Update Watershed Watch", message: "This version is too old for the lab's server, so some changes may be refused. Your visits are safe on this phone. Update the app where you installed it, TestFlight or the App Store. Do not delete it first.", systemImage: "arrow.down.app", tone: .warning)
                        .accessibilityIdentifier("home.updateNeeded")
                }
                if model.accountPaused {
                    NoticeBanner(title: "Account Paused", verbatimMessage: SyncText.paused, systemImage: "pause.circle", tone: .error)
                        .accessibilityIdentifier("home.accountPaused")
                }
                if model.showsVerificationEmailPanel {
                    VerificationEmailPanel(model: model)
                }
                // The open visit stays on this phone, so starting another one needs no question.
                StartObservationPanel { model.startNewObservation() }
                if let draft = model.draft, model.workflowState == .draft {
                    ResumeDraftPanel(model: model, draft: draft)
                }
                SavedVisitsPanel(model: model)
                if model.unsentCount > 0 && !model.remindersEnabled {
                    ReminderOffer(model: model)
                }
                if model.records.contains(where: AttentionPanel.needsAttention) {
                    AttentionPanel(model: model)
                }
                if !model.records.isEmpty || model.fieldHandoff != .onWeb {
                    RecentPreview(model: model)
                }
            }
            .padding(.horizontal, FieldTheme.m)
            .padding(.top, FieldTheme.s)
            .padding(.bottom, FieldTheme.xl)
        }
        .fieldScreen()
        .navigationTitle("Watershed Watch")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { AccountToolbarButton(model: model) }
        .task { updateNeeded = await AppVersionGate.check() }
    }
}

/// Other unsubmitted visits on this phone. Each one says where it stands and can be opened or removed.
struct SavedVisitsPanel: View {
    let model: AppModel
    @State private var removing: SavedVisit?

    var body: some View {
        let others = model.visits.filter { $0.id != model.draft?.id && !$0.isCorrection }
        if !others.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                FieldSectionHeader(title: "Other Visits on This Phone")
                VStack(spacing: 0) {
                    ForEach(Array(others.enumerated()), id: \.element.id) { index, visit in
                        row(visit)
                        if index < others.count - 1 { CardDivider() }
                    }
                }
                .fieldCard(padding: 0)
            }
            .alert("Remove this visit?", isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }), presenting: removing) { visit in
                switch model.removal(for: visit.id) {
                case .sending:
                    Button("OK", role: .cancel) { }
                case .onlyCopy:
                    Button("Delete Visit", role: .destructive) { model.deleteVisit(visit.id) }
                    Button("Keep", role: .cancel) { }
                case .mayHaveArrived, .serverHasCopy:
                    Button("Remove from Phone", role: .destructive) { model.deleteVisit(visit.id) }
                    Button("Keep", role: .cancel) { }
                }
            } message: { visit in
                Text(verbatim: model.removal(for: visit.id).message)
            }
        }
    }

    private func row(_ visit: SavedVisit) -> some View {
        let state = model.handoff(for: visit)
        let details = [visit.collectedAt.fieldTimestamp, visit.hasPosition ? nil : String(localized: "No position yet")].compactMap { $0 }
        return VStack(alignment: .leading, spacing: FieldTheme.s) {
            Text(model.siteName(for: visit))
                .font(.headline)
                .foregroundStyle(FieldTheme.ink)
                .fixedSize(horizontal: false, vertical: true)
            Text(details.joined(separator: " · "))
                .font(.subheadline)
                .foregroundStyle(FieldTheme.inkMuted)
            if visit.fieldCollected || state == .onWeb {
                DeliveryLine(state: state, message: model.deliveryMessage(for: visit.id))
            }
            HStack(spacing: 20) {
                if state != .onWeb {
                    Button("Resume · Step \(visit.currentStep) of 6") { model.openVisit(visit.id) }
                        .accessibilityIdentifier("visit.resume.\(visit.id.uuidString.lowercased())")
                }
                if (state == .ready || state == .onWeb), let url = AppLinks.observation(visit.id) {
                    Link("Open on the web", destination: url)
                }
                Button("Remove", role: .destructive) { removing = visit }
            }
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(FieldTheme.hemlock)
            .buttonStyle(.borderless)
            .frame(minHeight: 44)
        }
        .padding(FieldTheme.m)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// One visit's delivery state in words.
struct DeliveryLine: View {
    let state: FieldHandoff
    let message: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Label(state.title, systemImage: icon)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(color)
            Text(detail)
                .font(.subheadline)
                .foregroundStyle(FieldTheme.inkMuted)
                .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
    }

    private var detail: String {
        if let message { return message }
        switch state {
        case .local: return SyncText.local
        case .waiting: return SyncText.waiting
        case .sending: return "The server has not confirmed it yet."
        case .ready: return "It's ready on the web for the lab. Once someone saves it there, it is finished there."
        case .onWeb: return "The lab is working on this visit on the web, so this phone won't change it. Your copy stays here to read."
        case .failed: return SyncText.refused
        }
    }

    private var icon: String {
        switch state {
        case .local: "iphone"
        case .waiting: "clock.arrow.circlepath"
        case .sending: "arrow.triangle.2.circlepath"
        case .ready: "checkmark.icloud"
        case .onWeb: "desktopcomputer"
        case .failed: "exclamationmark.icloud"
        }
    }

    private var color: Color {
        switch state {
        case .local, .onWeb: FieldTheme.ink
        case .waiting: FieldTheme.goldenrod
        case .sending: FieldTheme.water
        case .ready: FieldTheme.fern
        case .failed: FieldTheme.alert
        }
    }
}

/// Offered beside work that is waiting, so the permission question arrives with its reason.
struct ReminderOffer: View {
    let model: AppModel
    @State private var asked = false

    var body: some View {
        VStack(alignment: .leading, spacing: FieldTheme.xs) {
            Text(asked
                ? "Notifications are off for Watershed Watch in Settings."
                : "Get a reminder if a visit hasn't been sent after 4 hours.")
                .font(.subheadline)
                .foregroundStyle(FieldTheme.inkMuted)
                .fixedSize(horizontal: false, vertical: true)
            if asked {
                if let settings = URL(string: UIApplication.openSettingsURLString) {
                    Link("Open Settings", destination: settings)
                        .frame(minHeight: 44)
                }
            } else {
                Button("Remind Me") {
                    Task {
                        await model.enableReminders()
                        asked = !model.remindersEnabled
                    }
                }
                .frame(minHeight: 44)
                .accessibilityIdentifier("home.remindMe")
            }
        }
        .font(.subheadline.weight(.semibold))
        .foregroundStyle(FieldTheme.hemlock)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}


/// Shown on Home when a new account's first verification email did not send. The account exists, so
/// this offers the same retry as Account and Settings, right beside the message.
struct VerificationEmailPanel: View {
    let model: AppModel

    var body: some View {
        VStack(alignment: .leading, spacing: FieldTheme.s) {
            if model.verificationEmailFailed {
                NoticeBanner(
                    title: "Verification Email Not Sent",
                    verbatimMessage: [AppModel.verificationEmailNotSent, model.authError].compactMap { $0 }.joined(separator: " "),
                    systemImage: "envelope.badge",
                    tone: .warning
                )
                .accessibilityIdentifier("home.verificationEmailNotSent")
                Button {
                    _ = model.resendEmailVerification()
                } label: {
                    Label("Send Verification Email", systemImage: "arrow.clockwise")
                }
                .buttonStyle(.bordered)
                .accessibilityIdentifier("home.resendVerification")
                .disabled(model.connection != .online || model.isAuthenticating)
            } else {
                NoticeBanner(
                    title: "Verification Email Sent",
                    message: "Open the link in the email, then tap I've Verified in Account and Settings.",
                    systemImage: "envelope.badge",
                    tone: .success
                )
                .accessibilityIdentifier("home.verificationEmailSent")
            }
        }
    }
}

struct HomeFieldHeader: View {
    let name: String
    let cachedSiteCount: Int

    var body: some View {
        VStack(alignment: .leading, spacing: FieldTheme.xs) {
            Text(name.isEmpty ? "Field Researcher" : name)
                .font(.title2.bold())
                .foregroundStyle(FieldTheme.ink)
            Text(cachedSiteCount == 0 ? "No sites available yet" : "\(cachedSiteCount) site\(cachedSiteCount == 1 ? "" : "s") available")
                .font(.subheadline)
                .foregroundStyle(FieldTheme.inkMuted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

struct ConnectionBanner: View {
    let connection: ConnectionState

    var body: some View {
        switch connection {
        case .offline:
            StatusPill(title: "Offline", systemImage: "wifi.slash", tone: .warning)
        case .serverUnavailable:
            StatusPill(title: "Archive Unavailable", systemImage: "exclamationmark.icloud", tone: .error)
        case .online:
            EmptyView()
        }
    }
}

struct StartObservationPanel: View {
    let action: () -> Void
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    var body: some View {
        Button(action: action) {
            Group {
                if dynamicTypeSize.isAccessibilitySize {
                    VStack(alignment: .leading, spacing: FieldTheme.m) {
                        HStack {
                            actionIcon
                            Spacer()
                            arrow
                        }
                        Text("Start New Observation")
                            .font(.title.bold())
                    }
                } else {
                    HStack(spacing: FieldTheme.m) {
                        actionIcon
                        Text("Start New Observation")
                            .font(.title3.bold())
                        Spacer()
                        arrow
                    }
                }
            }
            .foregroundStyle(FieldTheme.onPrimary)
            .padding(FieldTheme.m)
            .frame(minHeight: 88)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(FieldTheme.hemlock, in: RoundedRectangle(cornerRadius: FieldTheme.radiusL, style: .continuous))
            .contentShape(RoundedRectangle(cornerRadius: FieldTheme.radiusL, style: .continuous))
        }
        .buttonStyle(PressableStyle())
        .accessibilityLabel("Start New Observation")
    }

    /// The plus sits on a tile with the goldenrod monitoring point from the mark in its corner.
    private var actionIcon: some View {
        Image(systemName: "plus")
            .font(.title2.bold())
            .frame(width: 52, height: 52)
            .background(FieldTheme.onPrimary.opacity(0.14), in: RoundedRectangle(cornerRadius: FieldTheme.radiusS, style: .continuous))
            .overlay(alignment: .topTrailing) {
                Circle().fill(FieldTheme.goldGraphic).frame(width: 8, height: 8).offset(x: -6, y: 6)
            }
    }

    private var arrow: some View {
        Image(systemName: "arrow.right")
            .font(.headline)
    }
}

struct ResumeDraftPanel: View {
    let model: AppModel
    let draft: ObservationDraft

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(draft.site?.name ?? String(localized: "Site Not Selected"))
                .font(.headline)
                .foregroundStyle(FieldTheme.ink)
                .fixedSize(horizontal: false, vertical: true)
            if model.fieldHandoff != .onWeb {
                StepProgressBar(step: draft.currentStep, total: 6)
                HStack {
                    Text("Step \(draft.currentStep) of 6")
                        .font(.subheadline)
                        .foregroundStyle(FieldTheme.inkMuted)
                        .monospacedDigit()
                    Spacer()
                    Button(action: model.resumeObservation) {
                        Text("Resume")
                            .font(.headline)
                            .foregroundStyle(FieldTheme.onPrimary)
                            .padding(.horizontal, 20)
                            .frame(minWidth: 96, minHeight: 44)
                            .background(FieldTheme.hemlock, in: RoundedRectangle(cornerRadius: FieldTheme.radiusS, style: .continuous))
                    }
                    .buttonStyle(PressableStyle())
                }
            }
            if draft.fieldCollectedAt != nil || model.fieldHandoff == .onWeb {
                if model.fieldHandoff != .onWeb { Divider() }
                handoff
                    .font(.subheadline)
                    .foregroundStyle(FieldTheme.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .fieldCard()
    }

    @ViewBuilder private var handoff: some View {
        switch model.fieldHandoff {
        case .ready, .onWeb:
            if let url = AppLinks.observation(draft.id) {
                if model.fieldHandoff == .onWeb && model.webWorkflow != .draft {
                    WorkflowPill(state: model.webWorkflow)
                        .accessibilityIdentifier("collector.status")
                } else {
                    Label(model.fieldHandoff == .ready ? "Ready on the web" : "Continue on the web",
                          systemImage: model.fieldHandoff == .ready ? "checkmark.icloud" : "desktopcomputer")
                        .font(.headline).foregroundStyle(FieldTheme.ink)
                        .accessibilityIdentifier("collector.ready")
                }
                if model.fieldHandoff == .onWeb {
                    Text("This copy is read-only. Open the visit on the web for the latest details.")
                        .accessibilityIdentifier("collector.readOnly")
                } else {
                    Text("Lab members can open it on a computer at watershedwatch.app/collect. After the first web save, it is finished there.")
                }
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 20) { links(url) }
                    VStack(alignment: .leading) { links(url) }
                }
                .foregroundStyle(FieldTheme.hemlock)
                .buttonStyle(.borderless)
            }
        case .sending:
            ProgressView("Sending…")
        case .failed, .local, .waiting:
            DeliveryLine(state: model.fieldHandoff, message: model.fieldMessage)
            if model.connection == .online {
                Button("Send Now", action: model.synchronizeFieldDraft)
                    .frame(minHeight: 44).foregroundStyle(FieldTheme.hemlock)
                    .accessibilityIdentifier("collector.sendNow")
            }
        }
    }

    @ViewBuilder private func links(_ url: URL) -> some View {
        Link("Open visit", destination: url)
            .frame(minHeight: 44).accessibilityIdentifier("collector.open")
        ShareLink(item: url) { Label("Share link", systemImage: "square.and.arrow.up").frame(minHeight: 44) }
            .accessibilityIdentifier("collector.share")
    }
}

/// Observations that need the collector: a reviewer's correction request first, then anything the
/// archive has not confirmed yet.
struct AttentionPanel: View {
    let model: AppModel

    static func needsAttention(_ record: ObservationRecord) -> Bool {
        record.workflow == .needsCorrection || record.sync == .failed || record.sync == .waiting
    }

    var body: some View {
        let items = Array(model.records.filter(Self.needsAttention)
            .sorted { ($0.workflow == .needsCorrection ? 0 : 1) < ($1.workflow == .needsCorrection ? 0 : 1) }
            .prefix(3))
        VStack(alignment: .leading, spacing: 12) {
            FieldSectionHeader(title: "Needs Your Attention")
            VStack(spacing: 0) {
                ForEach(items) { record in
                    let correction = record.workflow == .needsCorrection
                    Button {
                        model.selectedTab = .recent
                        model.recentPath = [.detail(record.id)]
                    } label: {
                        HStack(spacing: 12) {
                            Group {
                                if correction {
                                    Image(systemName: record.workflow.icon)
                                        .font(.subheadline.weight(.semibold))
                                        .foregroundStyle(record.workflow.tone.foreground)
                                } else {
                                    SyncGlyph(state: record.sync)
                                }
                            }
                            .frame(width: 32, height: 32)
                            .background(correction ? record.workflow.tone.background : FieldTheme.surfaceRaised, in: RoundedRectangle(cornerRadius: FieldTheme.radiusS, style: .continuous))
                            .accessibilityHidden(true)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(record.site.name)
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(FieldTheme.ink)
                                    .fixedSize(horizontal: false, vertical: true)
                                Text(correction ? "Correction requested for revision \(record.revision)" : String(localized: record.sync.title))
                                    .font(.footnote)
                                    .foregroundStyle(correction ? FieldTheme.alert : FieldTheme.inkMuted)
                            }
                            Spacer()
                            Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(FieldTheme.lineStrong).accessibilityHidden(true)
                        }
                        .padding(.vertical, 10)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .frame(minHeight: 52)
                    .accessibilityElement(children: .combine)
                    if record.id != items.last?.id { CardDivider() }
                }
            }
        }
        .fieldCard()
    }
}

struct RecentPreview: View {
    let model: AppModel

    var body: some View {
        let records = Array(model.records.prefix(2))
        VStack(alignment: .leading, spacing: FieldTheme.s) {
            HStack(alignment: .firstTextBaseline) {
                FieldSectionHeader(title: "Recent Observations")
                if !model.records.isEmpty {
                    Button("See All") { model.selectedTab = .recent }
                        .font(.subheadline.weight(.semibold))
                        .frame(minHeight: 44)
                }
            }
            if model.records.isEmpty {
                HStack(alignment: .top, spacing: 12) {
                    Image(systemName: "tray")
                        .font(.title3)
                        .foregroundStyle(FieldTheme.inkMuted)
                        .frame(width: 32)
                        .accessibilityHidden(true)
                    Text("Visits submitted from this phone appear here with their review status.")
                        .font(.subheadline)
                        .foregroundStyle(FieldTheme.inkMuted)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .fieldCard()
            } else {
                VStack(spacing: 0) {
                    ForEach(records) { record in
                        Button {
                            model.selectedTab = .recent
                            model.recentPath = [.detail(record.id)]
                        } label: {
                            ObservationCompactRow(record: record)
                        }
                        .buttonStyle(.plain)
                        if record.id != records.last?.id { CardDivider() }
                    }
                }
                .fieldCard(padding: 0)
            }
        }
    }
}

struct ObservationCompactRow: View {
    let record: ObservationRecord

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            VStack(spacing: 2) {
                Text(record.date, format: .dateTime.day())
                    .font(.title3.bold())
                    .monospacedDigit()
                Text(record.date, format: .dateTime.month(.abbreviated))
                    .font(.caption.weight(.semibold))
                    .textCase(.uppercase)
                    .foregroundStyle(FieldTheme.inkMuted)
            }
            .foregroundStyle(FieldTheme.ink)
            .frame(width: 48, height: 52)
            .background(FieldTheme.surfaceRaised, in: RoundedRectangle(cornerRadius: FieldTheme.radiusS, style: .continuous))
            VStack(alignment: .leading, spacing: 6) {
                Text(record.site.name)
                    .font(.body.weight(.semibold))
                    .foregroundStyle(FieldTheme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                WorkflowSyncLine(workflow: record.workflow, sync: record.sync)
            }
            Spacer(minLength: FieldTheme.xs)
            Image(systemName: "chevron.right")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(FieldTheme.lineStrong)
                .padding(.top, 17)
                .accessibilityHidden(true)
        }
        .padding(FieldTheme.m)
        .contentShape(Rectangle())
    }
}
