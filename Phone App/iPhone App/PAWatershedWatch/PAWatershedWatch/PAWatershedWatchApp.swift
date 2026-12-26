import FirebaseAppCheck
import FirebaseCore
import FirebaseAuth
import GoogleSignIn
import Observation
import SwiftData
import SwiftUI
import UIKit

@main
struct PAWatershedWatchApp: App {
    @State private var launch: AppLaunch

    init() {
        #if DEBUG
        AppCheck.setAppCheckProviderFactory(AppCheckDebugProviderFactory())
        #else
        AppCheck.setAppCheckProviderFactory(AppAttestProviderFactory())
        #endif
        if FirebaseApp.app() == nil { FirebaseApp.configure() }
        FirebaseEnvironment.configureEmulatorsIfRequested()
        _launch = State(initialValue: AppLaunch())
    }

    var body: some Scene {
        WindowGroup {
            switch launch.stage {
            case .ready(let container, let model):
                RootView(model: model)
                    .onOpenURL { url in
                        _ = GIDSignIn.sharedInstance.handle(url)
                    }
                    .modelContainer(container)
            case .failed(let failure):
                StoreRecoveryView(failure: failure) { launch.retry() }
            }
        }
        .backgroundTask(.appRefresh(ReturnedVisits.task)) { await ReturnedVisits.check() }
    }
}

/// Opens the on-device record store. If it will not open, the app shows a recovery screen instead of
/// closing, and never deletes or replaces the file: it may hold the only copy of unsent field visits.
@Observable final class AppLaunch {
    enum Stage {
        case ready(ModelContainer, AppModel)
        case failed(StoreOpenFailure)
    }

    private(set) var stage: Stage
    private let open: () throws -> ModelContainer
    private let storeURL: URL
    private let makeModel: (ModelContainer) -> AppModel

    init(
        storeURL: URL = MobileModelContainer.storeURL,
        open: @escaping () throws -> ModelContainer = { try MobileModelContainer.make() },
        makeModel: @escaping (ModelContainer) -> AppModel = { AppModel(context: $0.mainContext) }
    ) {
        self.open = open
        self.storeURL = storeURL
        self.makeModel = makeModel
        stage = Self.start(open: open, storeURL: storeURL, makeModel: makeModel)
    }

    func retry() {
        stage = Self.start(open: open, storeURL: storeURL, makeModel: makeModel)
    }

    private static func start(open: () throws -> ModelContainer, storeURL: URL, makeModel: (ModelContainer) -> AppModel) -> Stage {
        do {
            let container = try open()
            return .ready(container, makeModel(container))
        } catch {
            return .failed(StoreOpenFailure(error: error, storeURL: storeURL))
        }
    }
}

/// What the recovery screen shows and exports when the record store will not open.
struct StoreOpenFailure {
    let reason: String
    let storeURL: URL
    let occurredAt: Date

    init(error: Error, storeURL: URL, occurredAt: Date = .now) {
        let value = error as NSError
        reason = String("\(value.domain) \(value.code): \(String(describing: error))".prefix(600))
        self.storeURL = storeURL
        self.occurredAt = occurredAt
    }

    /// The store and the SQLite files beside it that exist on this phone.
    var files: [URL] {
        ["", "-wal", "-shm"].map { URL(fileURLWithPath: storeURL.path + $0) }
            .filter { FileManager.default.fileExists(atPath: $0.path) }
    }

    var storeSize: Int64 {
        files.reduce(0) { total, url in
            total + ((try? FileManager.default.attributesOfItem(atPath: url.path)[.size] as? NSNumber)?.int64Value ?? 0)
        }
    }

    /// Plain text for the lab or for support. Holds no record content, only what went wrong and where.
    var supportDetails: String {
        let info = Bundle.main.infoDictionary
        let version = info?["CFBundleShortVersionString"] as? String ?? "unknown"
        let build = info?["CFBundleVersion"] as? String ?? "unknown"
        return [
            "PA Watershed Watch could not open its record store.",
            "App: \(version) (\(build))",
            "iOS: \(UIDevice.current.systemVersion)",
            "Time: \(occurredAt.ISO8601Format())",
            "Store file: \(storeURL.lastPathComponent), \(files.count) file(s), \(ByteCountFormatter.string(fromByteCount: storeSize, countStyle: .file))",
            "Error: \(reason)",
        ].joined(separator: "\n")
    }

    /// Copies the store files into a new folder for sharing. The originals stay where they are.
    func exportCopies(into folder: URL = FileManager.default.temporaryDirectory) throws -> [URL] {
        let stamp = occurredAt.ISO8601Format().replacingOccurrences(of: ":", with: "-")
        let target = folder.appendingPathComponent("Watershed Watch record store \(stamp)", isDirectory: true)
        try? FileManager.default.removeItem(at: target)
        try FileManager.default.createDirectory(at: target, withIntermediateDirectories: true)
        return try files.map { source in
            let copy = target.appendingPathComponent(source.lastPathComponent)
            try FileManager.default.copyItem(at: source, to: copy)
            return copy
        }
    }
}

/// Shown instead of the app when the record store will not open. Nothing is deleted. The collector can
/// try again, send the file to the lab, or copy the details for support.
struct StoreRecoveryView: View {
    let failure: StoreOpenFailure
    let retry: () -> Void
    @State private var exported: [URL] = []
    @State private var exportProblem: String?
    @State private var copied = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: FieldTheme.l) {
                VStack(alignment: .leading, spacing: FieldTheme.s) {
                    Image(systemName: "externaldrive.badge.exclamationmark")
                        .font(.system(size: 34, weight: .regular))
                        .foregroundStyle(FieldTheme.alert)
                        .accessibilityHidden(true)
                    Text("Your records could not be opened")
                        .font(.title2.weight(.semibold))
                        .foregroundStyle(FieldTheme.ink)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                    Text("The app could not open the file that holds your visits on this phone. Nothing was deleted. Try again, or send the file to the lab before you delete or reinstall the app, because deleting the app deletes the file.")
                        .font(.body)
                        .foregroundStyle(FieldTheme.inkMuted)
                        .fixedSize(horizontal: false, vertical: true)
                }

                VStack(spacing: FieldTheme.s) {
                    PrimaryActionButton(title: "Try Again", systemImage: "arrow.clockwise", action: retry)
                        .accessibilityIdentifier("recovery.retry")
                    if exported.isEmpty {
                        SecondaryActionButton(title: "Prepare Record File", systemImage: "doc.on.doc") { prepareExport() }
                            .accessibilityIdentifier("recovery.prepareExport")
                    } else {
                        ShareLink(items: exported) {
                            Label("Share Record File", systemImage: "square.and.arrow.up")
                                .font(.headline)
                                .foregroundStyle(FieldTheme.hemlock)
                                .frame(maxWidth: .infinity, minHeight: 52)
                                .background(FieldTheme.surface, in: RoundedRectangle(cornerRadius: FieldTheme.radiusM, style: .continuous))
                                .overlay {
                                    RoundedRectangle(cornerRadius: FieldTheme.radiusM, style: .continuous)
                                        .strokeBorder(FieldTheme.hemlock, lineWidth: FieldTheme.hairline)
                                }
                        }
                        .accessibilityIdentifier("recovery.share")
                    }
                    if let exportProblem {
                        Text(verbatim: exportProblem)
                            .font(.subheadline)
                            .foregroundStyle(FieldTheme.alert)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }

                VStack(alignment: .leading, spacing: FieldTheme.s) {
                    FieldSectionHeader(title: "Details for Support")
                    Text(verbatim: failure.supportDetails)
                        .font(.footnote.monospaced())
                        .foregroundStyle(FieldTheme.ink)
                        .textSelection(.enabled)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .fieldCard()
                    InlineActionButton(title: copied ? "Copied" : "Copy Details", systemImage: copied ? "checkmark" : "doc.on.clipboard") {
                        UIPasteboard.general.string = failure.supportDetails
                        copied = true
                    }
                    .accessibilityIdentifier("recovery.copyDetails")
                }
            }
            .padding(.horizontal, FieldTheme.m)
            .padding(.vertical, FieldTheme.l)
        }
        .background(FieldTheme.limestone.ignoresSafeArea())
    }

    private func prepareExport() {
        do {
            let copies = try failure.exportCopies()
            if copies.isEmpty { exportProblem = "No record file was found on this phone." }
            exported = copies
        } catch {
            exportProblem = "The record file could not be copied for sharing. Copy the details below and show them to the lab."
        }
    }
}

/// First launch → Welcome → Sign in or create account → Confirm name → Home.
/// Welcome is shown once per device; it can be reopened from Account → How the App Works.
struct RootView: View {
    let model: AppModel
    @AppStorage("hasSeenWelcome") private var hasSeenWelcome = false
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        Group {
            if !model.authResolved {
                LaunchPlaceholder()
            } else if !model.isSignedIn || (model.isAuthenticating && model.needsIdentity) {
                // Account creation reports the new user before its name is attached; staying on the
                // sign-in screen until the request finishes avoids flashing the name step.
                if hasSeenWelcome {
                    AuthenticationView(model: model)
                } else {
                    WelcomeView { hasSeenWelcome = true }
                }
            } else if model.needsIdentity {
                IdentityConfirmationView(model: model)
            } else {
                MainTabView(model: model)
            }
        }
        .animation(.default, value: model.isSignedIn)
        .animation(.default, value: model.needsIdentity)
        // iOS gives the app no time to send in the background, so waiting work restarts when it comes back.
        .onChange(of: scenePhase) { _, phase in
            if phase == .background, model.remindersEnabled { ReturnedVisits.plan() }
            guard phase == .active else { return }
            model.resumeSending()
            Task { await model.refreshReminderPermission() }
        }
        .task { await model.refreshReminderPermission() }
    }
}

/// Shown while the signed-in session is restored. It continues the system launch screen (the same
/// LaunchBackground colour) and stays empty for the first 200 ms, so a fast restore never flashes a
/// loader. After that the mark draws in and the loading loop runs until RootView swaps it out. With
/// Reduce Motion the settled mark is shown instead.
struct LaunchPlaceholder: View {
    @State private var showMark = false

    var body: some View {
        VStack(spacing: FieldTheme.m) {
            if showMark {
                WatershedWatchReveal(.mark, play: true, loop: true)
                    .frame(width: 72)
                    .transition(.opacity)
                Text("Restoring your session")
                    .font(.subheadline)
                    .foregroundStyle(FieldTheme.inkMuted)
                    .transition(.opacity)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(FieldTheme.limestone.ignoresSafeArea())
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Restoring your session")
        .task {
            try? await Task.sleep(for: .milliseconds(200))
            withAnimation(.easeOut(duration: 0.2)) { showMark = true }
        }
    }
}

struct MainTabView: View {
    let model: AppModel

    var body: some View {
        @Bindable var model = model
        TabView(selection: $model.selectedTab) {
            Tab("Home", systemImage: "house.fill", value: AppTab.home) {
                HomeNavigation(model: model)
            }
            Tab("Observations", systemImage: "clock.arrow.circlepath", value: AppTab.recent) {
                RecentNavigation(model: model)
            }
        }
        .tint(FieldTheme.hemlock)
        .sheet(isPresented: $model.showAccount) {
            AccountView(model: model)
        }
    }
}

/// The single entry point to Account and Settings, placed top-right on each tab's root screen.
struct AccountToolbarButton: ToolbarContent {
    let model: AppModel

    var body: some ToolbarContent {
        ToolbarItem(placement: .topBarTrailing) {
            Button {
                model.showAccount = true
            } label: {
                AccountInitialsBadge(name: model.userDisplayName, size: 32)
            }
            .accessibilityLabel("Account and settings")
        }
    }
}

struct HomeNavigation: View {
    let model: AppModel

    var body: some View {
        @Bindable var model = model
        NavigationStack(path: $model.homePath) {
            HomeView(model: model)
                .navigationDestination(for: HomeRoute.self) { route in
                    Group {
                        switch route {
                        case .selectSite: SelectSiteView(model: model)
                        case .visitDetails: VisitDetailsView(model: model)
                        case .testMethod: TestMethodView(model: model)
                        case .measurements: MeasurementsView(model: model)
                        case .media: NotesMediaView(model: model)
                        case .review: ReviewView(model: model)
                        case .status: SubmissionStatusView(model: model, recordID: model.lastSubmittedID ?? model.records.first?.id, fromCorrection: false)
                        }
                    }
                    // A focused, full-height flow: no tab bar under the action footer or the keyboard.
                    .toolbar(.hidden, for: .tabBar)
                }
        }
    }
}

struct RecentNavigation: View {
    let model: AppModel

    var body: some View {
        @Bindable var model = model
        NavigationStack(path: $model.recentPath) {
            RecentObservationsView(model: model)
                .navigationDestination(for: RecentRoute.self) { route in
                    Group {
                        switch route {
                        case .detail(let id): ObservationDetailView(model: model, recordID: id)
                        case .correction(let id): CorrectionRevisionView(model: model, recordID: id)
                        case .status(let id): SubmissionStatusView(model: model, recordID: id, fromCorrection: true)
                        }
                    }
                    .toolbar(.hidden, for: .tabBar)
                }
        }
    }
}
