import SwiftUI

/// Links that belong in Settings once the program publishes them. Each row appears only when its URL
/// is set, so the app never shows a placeholder or a dead link.
enum AppLinks {
    static let privacyPolicy: URL? = URL(string: "https://watershedwatch.app/privacy")
    static let support = URL(string: "https://watershedwatch.app/support")
    static let collector = URL(string: "https://review.watershedwatch.app/collect")

    /// The private identifier stays in the URL fragment. Access still requires a verified account.
    static func observation(_ id: UUID) -> URL? {
        guard let collector, var parts = URLComponents(url: collector, resolvingAgainstBaseURL: false) else { return nil }
        parts.fragment = id.uuidString.lowercased()
        return parts.url
    }
}

enum AppBuildInfo {
    static var version: String { Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "—" }
    static var build: String { Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "—" }
    static var display: String { "\(version) (\(build))" }
}

/// Account and Settings, opened from the top-right control on Home and Observations.
struct AccountView: View {
    let model: AppModel
    @State private var confirmSignOut = false
    @State private var confirmDelete = false
    @State private var showAbout = false
    @State private var showSignInResult = false
    @Environment(\.dismiss) private var dismiss

    private var unsyncedCount: Int { model.records.filter { $0.sync != .synced }.count }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    HStack(spacing: FieldTheme.m) {
                        AccountInitialsBadge(name: model.userDisplayName, size: 56)
                        VStack(alignment: .leading, spacing: FieldTheme.xs) {
                            Text(model.userDisplayName.isEmpty ? String(localized: "Name not set") : model.userDisplayName)
                                .font(.title3.bold())
                            if !model.userEmail.isEmpty {
                                Text(model.userEmail)
                                    .font(.subheadline)
                                    .foregroundStyle(FieldTheme.inkMuted)
                            }
                        }
                    }
                    .padding(.vertical, FieldTheme.xs)
                    .accessibilityElement(children: .combine)
                }
                .listRowBackground(FieldTheme.surface)

                Section {
                    NavigationLink {
                        EditDisplayNameView(model: model)
                    } label: {
                        LabeledContent("Full name", value: model.userDisplayName)
                    }
                } header: {
                    Text("Research Identity")
                } footer: {
                    Text("Shown to the research team with new observations. Never shown publicly.")
                }
                .listRowBackground(FieldTheme.surface)

                Section("Sign-In") {
                    LabeledContent("Method", value: providerText)
                    if model.signInProviders.contains(.password) {
                        LabeledContent("Email", value: model.userEmailVerified ? String(localized: "Verified") : String(localized: "Not verified"))
                            .accessibilityIdentifier("account.emailVerification")
                        if !model.userEmailVerified {
                            Button("Send Verification Email") {
                                showSignInResult = true
                                model.resendEmailVerification()
                            }
                            .accessibilityIdentifier("account.resendVerification")
                            .disabled(model.connection != .online || model.isAuthenticating)
                            Button("I've Verified") {
                                showSignInResult = true
                                model.refreshAccountVerification()
                            }
                            .accessibilityIdentifier("account.refreshVerification")
                            .disabled(model.connection != .online || model.isAuthenticating)
                        }
                        Button("Send Password Reset Email") {
                            showSignInResult = true
                            model.sendPasswordReset(to: model.userEmail)
                        }
                        .disabled(model.connection != .online || model.isAuthenticating)
                    }
                }
                .listRowBackground(FieldTheme.surface)

                Section {
                    LabeledContent("Connection") {
                        Label(model.connection == .online ? "Online" : "Offline", systemImage: model.connection == .online ? "wifi" : "wifi.slash")
                            .foregroundStyle(model.connection == .online ? FieldTheme.fern : FieldTheme.goldenrod)
                    }
                    LabeledContent("Waiting to sync", value: unsyncedCount.formatted())
                    LabeledContent("Sites available", value: model.sites.count.formatted())
                    Button {
                        model.retrySync(now: true)
                        model.resumeSending()
                    } label: {
                        Label("Retry Sync Now", systemImage: "arrow.clockwise")
                    }
                    .disabled(model.connection != .online || unsyncedCount == 0)
                } header: {
                    Text("Field Data")
                } footer: {
                    Text("Observations stay on this phone until the archive confirms them.")
                }
                .listRowBackground(FieldTheme.surface)

                Section {
                    NavigationLink {
                        SiteProposalsView(model: model)
                    } label: {
                        Label("Site Location Proposals", systemImage: "mappin.and.ellipse")
                    }
                    .accessibilityIdentifier("account.siteProposals")
                } header: {
                    Text("Monitoring Sites")
                } footer: {
                    Text("Propose a new site or a location correction from your current GPS position, and follow each review decision.")
                }
                .listRowBackground(FieldTheme.surface)

                Section("Help and About") {
                    Button {
                        showAbout = true
                    } label: {
                        Label("How the App Works", systemImage: "questionmark.circle")
                    }
                    .accessibilityIdentifier("account.howItWorks")
                    if let url = AppLinks.collector { Link("Collector on the web", destination: url) }
                    if let url = AppLinks.privacyPolicy { Link("Privacy Policy", destination: url) }
                    if let url = AppLinks.support { Link("Support", destination: url) }
                    LabeledContent("Version", value: AppBuildInfo.display)
                }
                .listRowBackground(FieldTheme.surface)

                Section {
                    Button("Sign Out", role: .destructive) { confirmSignOut = true }
                        .foregroundStyle(FieldTheme.alert)
                }
                .listRowBackground(FieldTheme.surface)

                Section {
                    Button(role: .destructive) { confirmDelete = true } label: {
                        if model.isDeletingAccount {
                            HStack { ProgressView(); Text("Deleting account…") }
                        } else {
                            Text("Delete Account")
                        }
                    }
                    .foregroundStyle(FieldTheme.alert)
                    .disabled(model.isDeletingAccount)
                    .accessibilityIdentifier("account.delete")
                } footer: {
                    Text("Deletes your sign-in, profile and unsent drafts. Observations you already submitted stay in the research record, shown as \"Former volunteer\".")
                }
                .listRowBackground(FieldTheme.surface)
            }
            .fieldScreen()
            .navigationTitle("Account")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
            .alert("Delete your account?", isPresented: $confirmDelete) {
                Button("Delete Account", role: .destructive) { model.deleteAccount() }
                Button("Cancel", role: .cancel) { }
            } message: {
                Text("This can't be undone. Your sign-in, profile and unsent drafts are removed. Submitted observations stay in the research record without your name.")
            }
            .alert("Sign out of Watershed Watch?", isPresented: $confirmSignOut) {
                Button("Sign Out", role: .destructive) { model.signOut() }
                Button("Cancel", role: .cancel) { }
            } message: {
                if unsyncedCount > 0 {
                    Text("\(unsyncedCount) observation(s) have not synced yet. They stay on this phone and sync after you sign back in with this account.")
                } else {
                    Text("Your drafts stay on this phone for when you sign back in.")
                }
            }
            .alert("Account", isPresented: signInResultShown) {
                Button("OK") { model.authNotice = nil; model.authError = nil }
            } message: {
                Text(verbatim: model.authNotice ?? model.authError ?? "")
            }
            .sheet(isPresented: $showAbout) {
                WelcomeView(isRevisit: true) { }
            }
        }
        .tint(FieldTheme.hemlock)
    }

    private var providerText: String {
        let names = model.signInProviders.map { String(localized: $0.title) }
        return names.isEmpty ? String(localized: "Email and password") : names.formatted()
    }

    private var signInResultShown: Binding<Bool> {
        Binding(
            get: { showSignInResult && !model.isAuthenticating && (model.authNotice != nil || model.authError != nil) },
            set: { if !$0 { showSignInResult = false } }
        )
    }
}

struct EditDisplayNameView: View {
    let model: AppModel
    @State private var name = ""
    @State private var saved = false
    @FocusState private var focused: Bool
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        Form {
            Section {
                TextField("Full name", text: $name)
                    .textContentType(.name)
                    .textInputAutocapitalization(.words)
                    .autocorrectionDisabled()
                    .focused($focused)
                    .submitLabel(.done)
                    .onSubmit(save)
            } footer: {
                Text("Use the name your research team knows you by. It applies to new observations.")
            }
            .listRowBackground(FieldTheme.surface)
            if let error = model.authError {
                Section {
                    Label(error, systemImage: "exclamationmark.circle.fill").foregroundStyle(FieldTheme.alert)
                }
                .listRowBackground(FieldTheme.surface)
            }
        }
        .fieldScreen()
        .navigationTitle("Full Name")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                if model.isSavingName {
                    ProgressView()
                } else {
                    Button("Save", action: save)
                        .disabled(IdentityName.normalized(name) == model.userDisplayName || IdentityName.problem(name) != nil)
                }
            }
        }
        .onAppear {
            name = model.userDisplayName
            model.authError = nil
            focused = true
        }
        .sensoryFeedback(.success, trigger: saved)
    }

    private func save() {
        Task {
            if await model.updateDisplayName(name) {
                saved = true
                dismiss()
            }
        }
    }
}

/// Initials in a hemlock circle. Decorative: callers supply the accessible label.
struct AccountInitialsBadge: View {
    let name: String
    var size: CGFloat = 32

    var body: some View {
        let initials = name.split(separator: " ").prefix(2).compactMap(\.first).map(String.init).joined().uppercased()
        ZStack {
            Circle().fill(FieldTheme.hemlock)
            if initials.isEmpty {
                Image(systemName: "person.fill")
                    .font(.system(size: size * 0.45, weight: .semibold))
                    .foregroundStyle(FieldTheme.onPrimary)
            } else {
                Text(initials)
                    .font(.system(size: size * 0.4, weight: .semibold, design: .rounded))
                    .foregroundStyle(FieldTheme.onPrimary)
                    .minimumScaleFactor(0.6)
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}
