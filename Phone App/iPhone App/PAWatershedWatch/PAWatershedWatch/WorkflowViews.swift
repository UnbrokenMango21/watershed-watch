@preconcurrency import CoreLocation
import SwiftUI
import UIKit

/// Field GPS. Listens continuously for a short window and keeps the best fix, instead of taking
/// one reading: the first fix iOS returns is often coarse (Wi-Fi or cell) or cached, and a single
/// `requestLocation()` call never improves on it. Interim fixes are published so the collector
/// sees the accuracy improve; listening stops at the target accuracy or when the window ends.
@MainActor
final class LocationPermissionRequester: NSObject, ObservableObject, CLLocationManagerDelegate {
    /// Accuracy that counts as a good field fix, in meters (matches the ±20 m target in the UI).
    static let targetAccuracy: CLLocationAccuracy = 20
    /// How long to keep improving a fix before settling for the best one.
    static let window: Duration = .seconds(25)
    /// Fixes older than this are cached positions from earlier and are skipped, not treated as errors.
    static let maxAge: TimeInterval = 15

    @Published private(set) var status: CLAuthorizationStatus
    @Published private(set) var location: CLLocation?
    @Published private(set) var failureMessage: String?
    @Published private(set) var isApproximate = false
    @Published private(set) var isLocating = false
    private let manager = CLLocationManager()
    private var sessionID: UUID?
    private var sessionStart = Date.distantPast

    override init() {
        status = manager.authorizationStatus
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        manager.distanceFilter = kCLDistanceFilterNone
        manager.activityType = .otherNavigation
        isApproximate = manager.accuracyAuthorization == .reducedAccuracy
    }

    func request() {
        status = manager.authorizationStatus
        switch status {
        case .notDetermined:
            isLocating = true
            manager.requestWhenInUseAuthorization()
        case .authorizedAlways, .authorizedWhenInUse: acquire()
        case .denied, .restricted: failureMessage = "Location access is denied."
        @unknown default: failureMessage = "Location is unavailable."
        }
    }

    /// Stops listening (for example when the screen closes). The best fix so far is kept.
    func stop() {
        sessionID = nil
        isLocating = false
        manager.stopUpdatingLocation()
    }

    // CLLocationManagerDelegate's requirements are nonisolated in CoreLocation (callbacks can
    // arrive off the main thread), so each method is nonisolated and hops to the main actor.
    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = manager.authorizationStatus
        let isApproximate = manager.accuracyAuthorization == .reducedAccuracy
        Task { @MainActor in
            let changed = status != self.status
            self.status = status
            self.isApproximate = isApproximate
            switch status {
            case .authorizedAlways, .authorizedWhenInUse:
                // Start once when permission is first granted; an explicit request() starts later sessions.
                if changed || self.isLocating, self.sessionID == nil { self.acquire() }
            case .denied, .restricted:
                self.stop()
                self.failureMessage = "Location access is denied."
            default: break
            }
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        Task { @MainActor in self.consider(locations) }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        let code = (error as? CLError)?.code
        Task { @MainActor in
            // locationUnknown is transient: CoreLocation keeps trying, so keep listening.
            guard code != .locationUnknown else { return }
            self.stop()
            self.failureMessage = code == .denied ? "Location access is denied." : "The device could not acquire a field position."
        }
    }

    private func consider(_ locations: [CLLocation]) {
        guard sessionID != nil else { return }
        let fresh = locations.filter {
            $0.horizontalAccuracy >= 0 && $0.timestamp >= sessionStart.addingTimeInterval(-Self.maxAge)
                && abs($0.timestamp.timeIntervalSinceNow) <= Self.maxAge
        }
        guard let best = fresh.min(by: { $0.horizontalAccuracy < $1.horizontalAccuracy }) else { return }
        if let current = location, current.horizontalAccuracy <= best.horizontalAccuracy, sessionStart <= current.timestamp { return }
        location = best
        failureMessage = nil
        // Approximate Location can never reach the target, so take the first fix it offers.
        if best.horizontalAccuracy <= Self.targetAccuracy || isApproximate { stop() }
    }

    private func acquire() {
        guard CLLocationManager.locationServicesEnabled() else {
            isLocating = false
            failureMessage = "Location Services are turned off."
            return
        }
        let id = UUID()
        sessionID = id
        sessionStart = Date()
        failureMessage = nil
        isLocating = true
        manager.startUpdatingLocation()
        Task {
            try? await Task.sleep(for: Self.window)
            guard sessionID == id else { return }
            stop()
            if location == nil || (location?.timestamp ?? .distantPast) < sessionStart {
                failureMessage = "No GPS fix yet. Move to an open spot away from tall trees and try again."
            }
        }
    }
}

struct VisitDetailsView: View {
    let model: AppModel

    var body: some View {
        if let draft = model.draft {
            VisitDetailsContent(model: model, draft: draft)
        } else {
            MissingDraftView()
        }
    }
}

struct VisitDetailsContent: View {
    let model: AppModel
    let draft: ObservationDraft
    @State private var showLocationValidation = false

    var body: some View {
        @Bindable var draft = draft
        ScrollView {
            VStack(alignment: .leading, spacing: FieldTheme.l) {
                if let error = model.workflowError {
                    NoticeBanner(title: "Fix This to Continue", verbatimMessage: error, systemImage: "exclamationmark.circle.fill", tone: .error)
                }
                if let site = draft.site {
                    SelectedSiteHeader(site: site)
                }
                VStack(alignment: .leading, spacing: 12) {
                    FieldSectionHeader(title: "Collected", detail: "Pennsylvania time")
                    DatePicker("Date", selection: $draft.date, displayedComponents: .date)
                        .frame(minHeight: 48)
                    CardDivider()
                    DatePicker("Time", selection: $draft.date, displayedComponents: .hourAndMinute)
                        .frame(minHeight: 48)
                }
                .fieldCard()
                GPSQualityPanel(draft: draft)
                SiteDistanceNote(draft: draft)
                if showLocationValidation && (draft.latitude == nil || draft.longitude == nil || draft.accuracyMeters == nil) {
                    NoticeBanner(title: "Field Position Required", message: "Capture a current device GPS reading before continuing.", systemImage: "location.slash.fill", tone: .error)
                }
                CollectorPanel(name: draft.collector)
            }
            .padding(.horizontal, FieldTheme.m)
            .padding(.bottom, FieldTheme.l)
        }
        .fieldScreen()
        .navigationTitle("Visit Details")
        .navigationBarTitleDisplayMode(.inline)
        .environment(\.timeZone, EasternTime.zone)
        .safeAreaInset(edge: .bottom) {
            FlowFooter(step: 2, total: 6, actionTitle: "Choose Method") {
                guard draft.latitude != nil, draft.longitude != nil, draft.accuracyMeters != nil else {
                    showLocationValidation = true
                    return
                }
                model.advance(to: .testMethod, step: 3)
            }
        }
    }
}

/// Distance from the captured position to the authoritative site. Informational only: the collector
/// cannot move the site, and server validation makes the scored proximity judgment.
struct SiteDistanceNote: View {
    let draft: ObservationDraft

    var body: some View {
        if let distance = draft.siteDistanceMeters {
            let beyond = draft.site?.toleranceMeters.map { distance > $0 } ?? false
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: beyond ? "exclamationmark.triangle.fill" : "scope")
                    .foregroundStyle(beyond ? FieldTheme.goldenrod : FieldTheme.water)
                    .frame(width: 24)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text("\(Site.distanceText(distance)) from the site location")
                        .font(.subheadline.weight(.semibold))
                    if beyond, let tolerance = draft.site?.toleranceMeters {
                        Text("Beyond this site's expected ±\(Int(tolerance)) m. Confirm you are at the selected site, then reacquire GPS if needed.")
                            .font(.footnote)
                            .foregroundStyle(FieldTheme.inkMuted)
                    }
                }
            }
            .padding(FieldTheme.m)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background((beyond ? StatusTone.warning : StatusTone.info).background, in: RoundedRectangle(cornerRadius: FieldTheme.radiusM, style: .continuous))
            .accessibilityElement(children: .combine)
        }
    }
}

struct SelectedSiteHeader: View {
    let site: Site

    var body: some View {
        VStack(alignment: .leading, spacing: FieldTheme.s) {
            Label("Selected Site", systemImage: "checkmark.circle.fill")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(FieldTheme.fern)
            Text(site.name)
                .font(.title3.bold())
                .foregroundStyle(FieldTheme.ink)
            if !site.subtitle.isEmpty {
                Text(site.subtitle)
                    .font(.subheadline)
                    .foregroundStyle(FieldTheme.inkMuted)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct GPSQualityPanel: View {
    let draft: ObservationDraft
    @StateObject private var locationPermission = LocationPermissionRequester()
    @Environment(\.openURL) private var openURL

    var body: some View {
        @Bindable var draft = draft
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .firstTextBaseline) {
                FieldSectionHeader(title: "Position", isRequired: true)
                Spacer(minLength: 8)
                if locationPermission.isLocating {
                    ProgressView()
                        .controlSize(.small)
                        .accessibilityHidden(true)
                }
                StatusPill(verbatimTitle: gpsTitle, systemImage: draft.gpsState.icon, tone: draft.gpsState.tone)
                    .accessibilityLabel("Location quality: \(gpsTitle)")
            }
            if draft.gpsState == .denied {
                NoticeBanner(title: "Location Access Required", message: "Allow location access in Settings to record where you sampled.", systemImage: "location.slash.fill", tone: .error)
                InlineActionButton(title: "Open Settings", systemImage: "gear") { openSettings() }
            } else {
                VStack(alignment: .leading, spacing: 4) {
                    Text(coordinateText)
                        .font(.body.weight(.semibold).monospacedDigit())
                        .foregroundStyle(FieldTheme.ink)
                        .textSelection(.enabled)
                    Text(guidance)
                        .font(.footnote)
                        .foregroundStyle(draft.gpsState == .poor || draft.gpsState == .unavailable ? FieldTheme.goldenrod : FieldTheme.inkMuted)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .accessibilityElement(children: .combine)
                InlineActionButton(
                    title: locationPermission.isLocating ? "Improving accuracy" : "Reacquire GPS",
                    systemImage: "location.viewfinder",
                    isEnabled: !locationPermission.isLocating
                ) { requestLocation() }
            }
        }
        .fieldCard()
        .onChange(of: locationPermission.status) { _, status in
            switch status {
            case .authorizedAlways, .authorizedWhenInUse: if draft.gpsState == .denied { draft.gpsState = .locating }
            case .denied, .restricted: draft.gpsState = .denied
            case .notDetermined: break
            @unknown default: draft.gpsState = .unavailable
            }
        }
        .onChange(of: locationPermission.location) { _, location in
            guard let location else { return }
            draft.latitude = location.coordinate.latitude
            draft.longitude = location.coordinate.longitude
            draft.accuracyMeters = location.horizontalAccuracy
            updateState()
        }
        .onChange(of: locationPermission.isLocating) { _, _ in updateState() }
        .onChange(of: locationPermission.failureMessage) { _, message in
            if message != nil, draft.gpsState != .denied, draft.latitude == nil { draft.gpsState = .unavailable }
        }
        .task { if draft.latitude == nil { requestLocation() } else { updateState() } }
        .onDisappear { locationPermission.stop() }
    }

    private func updateState() {
        guard draft.gpsState != .denied else { return }
        guard let accuracy = draft.accuracyMeters else {
            draft.gpsState = locationPermission.isLocating ? .locating : (locationPermission.failureMessage == nil ? draft.gpsState : .unavailable)
            return
        }
        if accuracy <= LocationPermissionRequester.targetAccuracy && !locationPermission.isApproximate { draft.gpsState = .good }
        else { draft.gpsState = locationPermission.isLocating ? .locating : .poor }
    }

    private func requestLocation() {
        switch locationPermission.status {
        case .denied, .restricted: draft.gpsState = .denied
        default:
            if draft.latitude == nil { draft.gpsState = .locating }
            locationPermission.request()
        }
    }

    private var gpsTitle: String {
        if let accuracy = draft.accuracyMeters { return "±\(accuracy.formatted(.number.precision(.fractionLength(0)))) m" }
        return String(localized: draft.gpsState.title)
    }

    private var guidance: String {
        if let failure = locationPermission.failureMessage, draft.latitude == nil { return failure }
        if locationPermission.isApproximate { return "Precise Location is off for this app, so the position is approximate. Turn it on in Settings for a ±20 m fix." }
        if locationPermission.isLocating {
            return draft.accuracyMeters == nil ? "Finding your position. This usually takes a few seconds outdoors." : "Improving accuracy. Hold still with a clear view of the sky."
        }
        switch draft.gpsState {
        case .good: return "Good fix. Saved with this visit."
        case .poor: return "Best fix so far is wider than ±20 m. You can continue, or step into the open and reacquire."
        default: return "Tap Reacquire GPS at the sampling point."
        }
    }

    private var coordinateText: String {
        guard let latitude = draft.latitude, let longitude = draft.longitude else { return "No position yet" }
        let latitudeText = abs(latitude).formatted(.number.precision(.fractionLength(5)))
        let longitudeText = abs(longitude).formatted(.number.precision(.fractionLength(5)))
        return "\(latitudeText)° \(latitude >= 0 ? "N" : "S"), \(longitudeText)° \(longitude >= 0 ? "E" : "W")"
    }

    private func openSettings() {
        if let url = URL(string: UIApplication.openSettingsURLString) {
            openURL(url)
        }
    }
}

struct CollectorPanel: View {
    let name: String

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            FieldSectionHeader(title: "Collector", detail: "From your account settings.")
            Label(name, systemImage: "person.crop.circle.fill")
                .font(.body.weight(.semibold))
                .foregroundStyle(FieldTheme.ink)
                .frame(minHeight: 44)
        }
        .fieldCard()
    }
}

struct TestMethodView: View {
    let model: AppModel

    var body: some View {
        if let draft = model.draft {
            TestMethodContent(model: model, draft: draft)
        } else {
            MissingDraftView()
        }
    }
}

struct TestMethodContent: View {
    let model: AppModel
    let draft: ObservationDraft
    @State private var showValidation = false
    @FocusState private var focusedField: MethodField?

    enum MethodField: Hashable { case other, method, source, organization }

    var body: some View {
        @Bindable var draft = draft
        ScrollView {
            VStack(alignment: .leading, spacing: FieldTheme.l) {
                VStack(alignment: .leading, spacing: FieldTheme.xs) {
                    Text("How was this observation measured?")
                        .font(.title2.bold())
                        .foregroundStyle(FieldTheme.ink)
                        .accessibilityAddTraits(.isHeader)
                    Text("Choose the method used for this visit. You can choose a different method next time.")
                        .font(.subheadline)
                        .foregroundStyle(FieldTheme.inkMuted)
                }
                if showValidation, let issue = methodIssues.first {
                    NoticeBanner(title: "Complete the Method", verbatimMessage: issue, systemImage: "exclamationmark.circle.fill", tone: .error)
                } else if let error = model.workflowError {
                    NoticeBanner(title: "Fix This to Continue", verbatimMessage: error, systemImage: "exclamationmark.circle.fill", tone: .error)
                }
                TestTypeList(options: typeOptions, selected: draft.testType) { type in
                    if draft.testType != type { draft.method = ""; draft.instrument = ""; draft.testTypeOther = "" }
                    draft.testType = type
                    showValidation = false
                }
                if let type = draft.testType {
                    MethodDetailsCard(type: type, draft: draft, suggestions: suggestions(for: type), focusedField: $focusedField, showValidation: showValidation)
                }
                OrganizationCard(draft: draft, focusedField: $focusedField)
            }
            .padding(.horizontal, FieldTheme.m)
            .padding(.bottom, FieldTheme.l)
        }
        .fieldScreen()
        .scrollDismissesKeyboard(.interactively)
        .navigationTitle("Instruments/Methods")
        .navigationBarTitleDisplayMode(.inline)
        .safeAreaInset(edge: .bottom) {
            FlowFooter(step: 3, total: 6, actionTitle: "Enter Measurements", onDismissKeyboard: { focusedField = nil }) {
                guard methodIssues.isEmpty else {
                    showValidation = true
                    focusedField = firstIncompleteField
                    return
                }
                focusedField = nil
                model.advance(to: .measurements, step: 4)
            }
        }
    }

    /// The offered choices, plus a legacy value already on this draft so it is never silently lost.
    private var typeOptions: [TestType] {
        var options = TestType.offeredForNewObservations
        if let current = draft.testType, !options.contains(current) { options.insert(current, at: options.count - 1) }
        return options
    }

    private var methodIssues: [String] {
        draft.blockingIssues.filter { $0.section == .testMethod }.map(\.message)
    }

    private var firstIncompleteField: MethodField? {
        if draft.testType == .other && draft.testTypeOther.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return .other }
        if draft.instrument.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return .source }
        if draft.method.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return .method }
        return nil
    }

    /// The collector's own earlier entries for this approach, newest first — never invented defaults.
    private func suggestions(for type: TestType) -> (sources: [String], methods: [String]) {
        let mine = model.records.filter { $0.testType == type }
        func unique(_ values: [String]) -> [String] {
            var seen = Set<String>()
            return values.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                .filter { !$0.isEmpty && seen.insert($0.lowercased()).inserted }
                .prefix(3).map { $0 }
        }
        return (unique(mine.map(\.instrument)), unique(mine.map(\.method)))
    }
}

struct TestTypeList: View {
    let options: [TestType]
    let selected: TestType?
    let onSelect: (TestType) -> Void

    var body: some View {
        VStack(spacing: 0) {
            ForEach(options) { type in
                Button { onSelect(type) } label: {
                    HStack(spacing: 14) {
                        Image(systemName: type.icon)
                            .font(.title3)
                            .foregroundStyle(selected == type ? FieldTheme.hemlock : FieldTheme.water)
                            .frame(width: 30)
                            .accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(type.title)
                                .font(.body.weight(.semibold))
                                .foregroundStyle(FieldTheme.ink)
                            Text(type.detail)
                                .font(.subheadline)
                                .foregroundStyle(FieldTheme.inkMuted)
                        }
                        .multilineTextAlignment(.leading)
                        Spacer(minLength: FieldTheme.s)
                        Image(systemName: selected == type ? "checkmark.circle.fill" : "circle")
                            .font(.title3)
                            .foregroundStyle(selected == type ? FieldTheme.hemlock : FieldTheme.lineInput)
                            .accessibilityHidden(true)
                    }
                    .padding(.vertical, 14)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .frame(minHeight: 60)
                .accessibilityAddTraits(selected == type ? [.isButton, .isSelected] : .isButton)
                .accessibilityIdentifier("method.type.\(type.rawValue)")
                if type != options.last { CardDivider() }
            }
        }
        .padding(.horizontal, FieldTheme.m)
        .fieldCard(padding: 0)
    }
}

/// The one permanent details section. Both fields are required by the current data contract
/// (`instrument_name`, `method_name`); nothing is pre-filled, and suggestions come only from the
/// collector's own earlier observations.
struct MethodDetailsCard: View {
    let type: TestType
    let draft: ObservationDraft
    let suggestions: (sources: [String], methods: [String])
    let focusedField: FocusState<TestMethodContent.MethodField?>.Binding
    let showValidation: Bool

    var body: some View {
        @Bindable var draft = draft
        if type == .other {
            VStack(alignment: .leading, spacing: FieldTheme.m) {
                MethodField(title: "Method / Instrument", prompt: "Describe what you used",
                    text: $draft.testTypeOther, suggestions: [], missing: showValidation,
                    focus: focusedField, field: .other)
            }
            .fieldCard()
        }
    }
}

/// Optional organization or university, private to reviewers (schema 0.3.0 `collector_organization`).
struct OrganizationCard: View {
    let draft: ObservationDraft
    let focusedField: FocusState<TestMethodContent.MethodField?>.Binding

    var body: some View {
        @Bindable var draft = draft
        VStack(alignment: .leading, spacing: FieldTheme.s) {
            HStack(spacing: FieldTheme.xs) {
                Text("Organization or university").font(.subheadline.weight(.semibold))
                Text("Optional").font(.caption).foregroundStyle(FieldTheme.inkMuted)
            }
            Text("If you are part of an organization or university, please list that here.")
                .font(.footnote)
                .foregroundStyle(FieldTheme.inkMuted)
            TextField("Organization or university", text: $draft.organization)
                .textInputAutocapitalization(.words)
                .focused(focusedField, equals: .organization)
                .padding(14)
                .fieldInput(focused: focusedField.wrappedValue == .organization, invalid: draft.organizationProblem != nil)
                .accessibilityIdentifier("method.organization")
            if let problem = draft.organizationProblem {
                Text(verbatim: problem).font(.caption.weight(.semibold)).foregroundStyle(FieldTheme.alert)
            }
        }
        .fieldCard()
    }
}

private struct MethodField: View {
    let title: LocalizedStringResource
    let prompt: LocalizedStringResource
    @Binding var text: String
    let suggestions: [String]
    let missing: Bool
    let focus: FocusState<TestMethodContent.MethodField?>.Binding
    let field: TestMethodContent.MethodField

    var body: some View {
        let isEmpty = text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        VStack(alignment: .leading, spacing: FieldTheme.s) {
            HStack(spacing: FieldTheme.xs) {
                Text(title).font(.subheadline.weight(.semibold))
                RequiredMark()
            }
            TextField(String(localized: prompt), text: $text, axis: .vertical)
                .lineLimit(1...4)
                .focused(focus, equals: field)
                .padding(14)
                .fieldInput(focused: focus.wrappedValue == field, invalid: missing && isEmpty)
                .accessibilityLabel(Text(title))
                .accessibilityIdentifier("method.\(field)")
            if missing && isEmpty {
                Text("Required").font(.caption.weight(.semibold)).foregroundStyle(FieldTheme.alert)
            }
            if isEmpty && !suggestions.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: FieldTheme.s) {
                        Text("Used before:").font(.caption).foregroundStyle(FieldTheme.inkMuted)
                        ForEach(suggestions, id: \.self) { value in
                            Button { text = value } label: {
                                Text(verbatim: value)
                                    .font(.footnote.weight(.semibold))
                                    .foregroundStyle(FieldTheme.hemlock)
                                    .padding(.horizontal, 12)
                                    .frame(minHeight: 36)
                                    .background(FieldTheme.primarySoft, in: RoundedRectangle(cornerRadius: FieldTheme.radiusXS, style: .continuous))
                                    .padding(.vertical, 4)
                                    .contentShape(Rectangle())
                            }
                            .buttonStyle(PressableStyle())
                                .accessibilityHint("Fills \(String(localized: title)) with your earlier entry")
                        }
                    }
                }
            }
        }
    }
}

struct MeasurementsView: View {
    let model: AppModel

    var body: some View {
        if let draft = model.draft {
            MeasurementsContent(model: model, draft: draft)
        } else {
            MissingDraftView()
        }
    }
}

struct MeasurementsContent: View {
    let model: AppModel
    let draft: ObservationDraft
    @State private var showValidation = false
    @FocusState private var focusedMeasurement: MeasurementKind?

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: FieldTheme.l) {
                if showValidation && !measurementsAreValid {
                    MeasurementValidationBanner(draft: draft)
                }
                VisualObservationsCard(draft: draft)
                LaboratoryDraftCard(model: model, draft: draft)
                MeasurementGroup(
                    title: "Optional Measurements",
                    kinds: draft.optionalMeasurements,
                    draft: draft,
                    focused: $focusedMeasurement
                )
            }
            .padding(.horizontal, FieldTheme.m)
            .padding(.bottom, FieldTheme.l)
        }
        .fieldScreen()
        // Keep numeric focus while SwiftUI scrolls an entry above the bottom controls.
        // Done and the step action dismiss the keyboard explicitly.
        .scrollDismissesKeyboard(.never)
        .navigationTitle("Measurements")
        .navigationBarTitleDisplayMode(.inline)
        .safeAreaInset(edge: .bottom) {
            FlowFooter(
                step: 4, total: 6, actionTitle: "Notes",
                onDismissKeyboard: { focusedMeasurement = nil },
                onNextField: nextFocusTarget.map { next in { focusedMeasurement = next } }
            ) {
                guard measurementsAreValid else {
                    showValidation = true
                    focusedMeasurement = draft.measurementProblems.first?.kind ?? draft.firstIncompleteRequirement
                    return
                }
                focusedMeasurement = nil
                model.advance(to: .media, step: 5)
            }
        }
        .task { await claimPendingFocus() }
        .onChange(of: model.pendingMeasurementFocus) { _, _ in
            Task { await claimPendingFocus() }
        }
    }

    private var measurementsAreValid: Bool {
        draft.measurementProblems.isEmpty && draft.visualObservationsComplete && draft.observationContextProblem == nil
    }

    /// Entry order of the fields the collector can actually type into.
    private var focusOrder: [MeasurementKind] {
        (draft.requiredMeasurements + draft.optionalMeasurements).filter { $0.productionSpec.support == .fullySupported }
    }

    /// The next field still needing a value, or nil at the last one so only Done remains.
    private var nextFocusTarget: MeasurementKind? {
        guard let current = focusedMeasurement, let index = focusOrder.firstIndex(of: current) else { return nil }
        return focusOrder[(index + 1)...].first { Double(draft[valueFor: $0]) == nil }
    }

    /// Opens the keyboard on the field a Review or Submit failure named.
    private func claimPendingFocus() async {
        guard let kind = model.pendingMeasurementFocus else { return }
        model.pendingMeasurementFocus = nil
        showValidation = true
        await Task.yield()
        focusedMeasurement = kind
    }
}

struct VisualObservationsCard: View {
    let draft: ObservationDraft
    var body: some View {
        @Bindable var draft = draft
        VStack(alignment: .leading, spacing: FieldTheme.m) {
            FieldSectionHeader(title: "Visual inspection", detail: "Choose Unknown when a condition was not observed.", isRequired: true)
            choice("Weather Conditions", value: $draft.weatherCondition, choices: FieldObservationVocabulary.weather)
            choice("Water Clarity", value: $draft.waterClarity, choices: FieldObservationVocabulary.waterClarity)
            choice("Flow Condition", value: $draft.flowCondition, choices: FieldObservationVocabulary.flow)
            choice("Precipitation", value: $draft.precipitation, choices: FieldObservationVocabulary.precipitation)
            CardDivider()
            Text("Optional").font(.subheadline.weight(.semibold)).foregroundStyle(FieldTheme.inkMuted)
            choice("Riparian Buffer", value: $draft.riparianBuffer, choices: FieldObservationVocabulary.riparianBuffer, blankTitle: "Not recorded")
            AirTemperatureField(draft: draft)
        }.fieldCard()
    }
    /// A required choice shows "Choose…" until one is made; an optional one offers `blankTitle` to clear it,
    /// so "not recorded" stays blank instead of becoming a value.
    private func choice(_ title: String, value: Binding<String>, choices: [String], blankTitle: LocalizedStringKey = "Choose…") -> some View {
        VStack(alignment: .leading, spacing: FieldTheme.xs) {
            Text(title).font(.subheadline.weight(.semibold)).accessibilityHidden(true)
            Picker(title, selection: value) {
                Text(blankTitle).tag("")
                ForEach(choices, id: \.self) { Text($0).tag($0) }
            }
            .pickerStyle(.menu)
            .labelsHidden()
            .accessibilityLabel(title)
            .accessibilityIdentifier("observations.\(title)")
            .frame(minHeight: 44)
        }
    }
}

/// Optional air temperature, typed in °C or °F and kept exactly as entered (schema 0.3.0).
struct AirTemperatureField: View {
    let draft: ObservationDraft

    var body: some View {
        @Bindable var draft = draft
        VStack(alignment: .leading, spacing: FieldTheme.xs) {
            Text("Air temperature").font(.subheadline.weight(.semibold)).accessibilityHidden(true)
            HStack(spacing: FieldTheme.s) {
                TextField("Not measured", text: $draft.airTemperature)
                    .keyboardType(.numbersAndPunctuation)
                    .padding(12)
                    .fieldInput(focused: false, invalid: draft.airTemperatureProblem != nil)
                    .accessibilityLabel("Air temperature in \(draft.airTemperatureUnit.spokenName)")
                    .accessibilityIdentifier("observations.airTemperature")
                Picker("Air temperature unit", selection: $draft.airTemperatureUnit) {
                    Text(MeasurementUnit.celsius.inlineSymbol).tag(MeasurementUnit.celsius)
                    Text(MeasurementUnit.fahrenheit.inlineSymbol).tag(MeasurementUnit.fahrenheit)
                }
                .pickerStyle(.segmented)
                .frame(maxWidth: 120)
                .accessibilityIdentifier("observations.airTemperatureUnit")
            }
            if let problem = draft.airTemperatureProblem {
                Text(verbatim: problem).font(.caption.weight(.semibold)).foregroundStyle(FieldTheme.alert)
            }
        }
    }
}

struct LaboratoryDraftCard: View {
    let model: AppModel
    let draft: ObservationDraft
    var body: some View {
        @Bindable var draft = draft
        VStack(alignment: .leading, spacing: FieldTheme.m) {
            Text("Field collection and laboratory work").font(.headline)
            Toggle("Laboratory results pending", isOn: $draft.labResultsPending)
                .onChange(of: draft.labResultsPending) { _, pending in
                    draft.collectionStage = pending ? .labPending : .labCompleted
                    draft.labCompletedAt = pending ? nil : .now
                }
                .accessibilityIdentifier("lab.pending")
            Text("Save your fieldwork to finish the same visit on a computer. Wait for sync before switching devices. Pending laboratory work stays out of review.")
                .font(.subheadline).foregroundStyle(FieldTheme.inkMuted)
            Button("Save field collection for later") {
                model.saveFieldCollection()
            }
            .disabled(!draft.visualObservationsComplete || model.fieldHandoff == .onWeb || model.fieldHandoff == .sending)
            .accessibilityIdentifier("lab.saveFieldCollection")
            if let date = draft.fieldCollectedAt {
                Text("Field collection saved on this phone \(date.fieldTimestamp)").font(.caption)
            }
        }.fieldCard()
    }
}

struct MeasurementValidationBanner: View {
    let draft: ObservationDraft

    var body: some View {
        if draft.values.contains(where: { !$0.value.isEmpty && $0.key.productionSpec.support == .featureGated }) {
            NoticeBanner(title: "Clear Unsupported Value", message: "This draft holds a value for a measurement that is not collected in this release. Clear it before continuing.", systemImage: "exclamationmark.circle.fill", tone: .error)
        } else if let problem = draft.measurementProblems.first {
            NoticeBanner(title: "Check This Entry", verbatimMessage: problem.message, systemImage: "exclamationmark.circle.fill", tone: .error)
        } else if !draft.visualObservationsComplete {
            NoticeBanner(title: "Visual Inspection Required", verbatimMessage: FieldObservationVocabulary.requiredMessage, systemImage: "exclamationmark.circle.fill", tone: .error)
        } else if let problem = draft.observationContextProblem {
            NoticeBanner(title: "Check This Entry", verbatimMessage: problem, systemImage: "exclamationmark.circle.fill", tone: .error)
        }
    }
}

struct MeasurementGroup: View {
    let title: LocalizedStringResource
    let kinds: [MeasurementKind]
    let draft: ObservationDraft
    let focused: FocusState<MeasurementKind?>.Binding
    var showsProgress = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .bottom) {
                FieldSectionHeader(title: title, isRequired: showsProgress)
                if showsProgress {
                    // Only legacy drafts can have required numeric measurements.
                    Text(draft.measurementProgressText)
                        .font(.subheadline.weight(.bold))
                        .foregroundStyle(draft.completedRequiredCount == draft.requiredMeasurements.count ? FieldTheme.fern : FieldTheme.inkMuted)
                }
            }
            ForEach(kinds) { kind in
                MeasurementEntryRow(kind: kind, isRequired: draft.requiredMeasurements.contains(kind), draft: draft, focused: focused)
                if kind.needsAnalysisProvenance && !draft[valueFor: kind].trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    AnalysisProvenanceFields(draft: draft, kind: kind)
                }
            }
        }
    }
}

struct AnalysisProvenanceFields: View {
    let draft: ObservationDraft
    let kind: MeasurementKind
    private var value: Binding<AnalysisProvenance> {
        Binding(get: { draft.analysisDetails[kind] ?? AnalysisProvenance() }, set: { draft.analysisDetails[kind] = $0 })
    }
    /// Analysis cannot precede sampling or lie in the future. The upper bound never falls below the
    /// sampling time, so an unusual sampling clock can never produce an invalid (crashing) range.
    static func analysisDateRange(sampledAt: Date, now: Date = .now) -> ClosedRange<Date> {
        sampledAt...max(sampledAt, now)
    }

    var body: some View {
        let name = String(localized: kind.title)
        let range = Self.analysisDateRange(sampledAt: draft.date)
        VStack(alignment: .leading, spacing: FieldTheme.m) {
            FieldSectionHeader(title: "\(name) analysis", detail: "Record how and when this value was analyzed.")
            Picker("Where was \(name) analyzed?", selection: value.stage) {
                Text("Laboratory").tag("LAB")
                Text("Field — documented protocol").tag("FIELD")
            }
            .pickerStyle(.menu)
            .frame(minHeight: 44)
            .accessibilityIdentifier("analysis.\(kind.rawValue).stage")
            labeledField("Analysis method or protocol", required: true, prompt: "For example, ion chromatography", text: value.method, identifier: "method")
            labeledField("Instrument or laboratory", required: false, prompt: "Optional", text: value.instrument, identifier: "instrument")
            DatePicker(selection: Binding(get: { min(max(value.wrappedValue.analyzedAt ?? draft.date, range.lowerBound), range.upperBound) }, set: { date in var next = value.wrappedValue; next.analyzedAt = date; value.wrappedValue = next }), in: range) {
                HStack(spacing: FieldTheme.xs) {
                    Text("Analysis date and time")
                    RequiredMark()
                }
            }
            .frame(minHeight: 44)
            .accessibilityLabel("\(name) analysis date and time")
            .accessibilityIdentifier("analysis.\(kind.rawValue).date")
            if value.wrappedValue.analyzedAt.map({ !range.contains($0) }) ?? true {
                Text(value.wrappedValue.analyzedAt == nil ? "Not recorded yet. Choose the time above, or confirm the time shown." : "The recorded time is outside the allowed range. Choose the time again.")
                    .font(.footnote).foregroundStyle(FieldTheme.inkMuted)
                InlineActionButton(title: "Use the Time Shown", systemImage: "checkmark.circle") {
                    var next = value.wrappedValue; next.analyzedAt = min(max(draft.date, range.lowerBound), range.upperBound); value.wrappedValue = next
                }
                .accessibilityLabel("Use the time shown for \(name) analysis")
            }
            Text("Must be on or after sampling and not in the future.")
                .font(.footnote).foregroundStyle(FieldTheme.inkMuted)
            if value.wrappedValue.stage == "FIELD" {
                labeledField("Field protocol or exception reason", required: true, prompt: "Why this was analyzed in the field", text: value.fieldExceptionReason, identifier: "exception", multiline: true)
            }
            Text("Describe the method actually used. A field exception records your protocol; it does not claim program approval.").font(.caption).foregroundStyle(FieldTheme.inkMuted)
        }.fieldCard()
    }

    private func labeledField(_ title: String, required: Bool, prompt: String, text: Binding<String>, identifier: String, multiline: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: FieldTheme.xs) {
            HStack(spacing: FieldTheme.xs) {
                Text(title).font(.subheadline.weight(.semibold))
                if required { RequiredMark() }
            }
            .accessibilityHidden(true)
            TextField(prompt, text: text, axis: multiline ? .vertical : .horizontal)
                .lineLimit(multiline ? 2...6 : 1...1)
                .padding(.horizontal, 12)
                .padding(.vertical, multiline ? 10 : 0)
                .fieldInput(minHeight: 48)
                .accessibilityLabel("\(String(localized: kind.title)) \(title.lowercased())\(required ? "" : ", optional")")
                .accessibilityIdentifier("analysis.\(kind.rawValue).\(identifier)")
        }
    }
}

struct MeasurementEntryRow: View {
    let kind: MeasurementKind
    let isRequired: Bool
    let draft: ObservationDraft
    let focused: FocusState<MeasurementKind?>.Binding
    @State private var pendingUnit: MeasurementUnit?

    var body: some View {
        @Bindable var draft = draft
        let isEnabled = kind.productionSpec.support == .fullySupported
        let valueIsValid = isEnabled && Double(draft[valueFor: kind]) != nil
        let selectedUnit = draft.selectedUnit(for: kind)
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Label {
                    HStack(spacing: FieldTheme.xs) {
                        Text(kind.title).font(.headline)
                        if isRequired { RequiredMark() }
                    }
                } icon: {
                    Image(systemName: kind.symbol).foregroundStyle(FieldTheme.water)
                }
                Spacer()
                if valueIsValid {
                    Image(systemName: "checkmark.circle.fill")
                        .foregroundStyle(FieldTheme.fern)
                        .accessibilityLabel("Entered")
                }
            }
            HStack(alignment: .center, spacing: 8) {
                TextField("Not measured", text: $draft[valueFor: kind])
                    .font(.largeTitle.bold().monospacedDigit())
                    .keyboardType(.decimalPad)
                    .focused(focused, equals: kind)
                    .accessibilityLabel(String(localized: kind.title))
                    .accessibilityIdentifier("measurement.\(kind.rawValue)")
                    .accessibilityHint("Enter " + selectedUnit.spokenName)
                    .layoutPriority(1)
                    .disabled(!isEnabled)
                if kind != .ph {
                    MeasurementUnitMenu(
                        options: kind.unitOptions,
                        selected: selectedUnit,
                        onSelect: changeUnit
                    )
                    .disabled(!isEnabled)
                }
            }
            .padding(.horizontal, 16)
            .fieldInput(focused: focused.wrappedValue == kind, invalid: draft.measurementProblem(for: kind) != nil, minHeight: 64)
            if kind == .temperature, let conversion = draft.temperatureConversion {
                Text(conversion)
                    .font(.title3.bold().monospacedDigit())
                    .foregroundStyle(FieldTheme.water)
            }
            if !isEnabled {
                // Only reachable for an older draft that already holds a value for this parameter.
                HStack {
                    Text("Not collected in this release. Clear this value to continue.")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(FieldTheme.inkMuted)
                    Button("Clear Value") { draft[valueFor: kind] = "" }
                        .font(.caption.weight(.bold))
                        .frame(minHeight: 44)
                }
            }
            if let problem = draft.measurementProblem(for: kind) {
                // The same message the submit gate would produce, shown while the collector is still here.
                Text(verbatim: problem)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(FieldTheme.alert)
            } else if isRequired && !valueIsValid {
                Text("Required")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(FieldTheme.inkMuted)
            }
        }
        .fieldCard()
        .alert("Change Unit and Clear Value?", isPresented: unitChangeNeedsConfirmation) {
            Button("Clear Value and Change Unit", role: .destructive) {
                if let pendingUnit {
                    draft.changeUnit(pendingUnit, for: kind, clearingValueIfNeeded: true)
                }
                pendingUnit = nil
            }
            Button("Keep Current Unit", role: .cancel) { pendingUnit = nil }
        } message: {
            Text("These reporting choices cannot be converted safely. The current entry must be cleared before the unit changes.")
        }
    }

    private var unitChangeNeedsConfirmation: Binding<Bool> {
        Binding(
            get: { pendingUnit != nil },
            set: { if !$0 { pendingUnit = nil } }
        )
    }

    private func changeUnit(_ unit: MeasurementUnit) {
        focused.wrappedValue = nil
        if !draft.changeUnit(unit, for: kind) {
            pendingUnit = unit
        }
    }
}

struct MeasurementUnitMenu: View {
    let options: [MeasurementUnit]
    let selected: MeasurementUnit
    let onSelect: (MeasurementUnit) -> Void

    var body: some View {
        if options.count > 1 {
            Menu {
                // A menu Picker draws the standard system checkmark beside the current unit only.
                Picker("Unit", selection: Binding(get: { selected }, set: onSelect)) {
                    ForEach(options) { option in
                        Text(option.menuTitle).tag(option)
                    }
                }
                .pickerStyle(.inline)
            } label: {
                HStack(spacing: 5) {
                    ScientificUnitLabel(unit: selected)
                    Image(systemName: "chevron.down")
                        .font(.caption2.bold())
                }
                .foregroundStyle(FieldTheme.hemlock)
                .frame(minWidth: 64, minHeight: 48)
                .contentShape(Rectangle())
            }
            .accessibilityLabel("Unit: " + selected.spokenName)
            .accessibilityHint("Double tap to change unit")
        } else {
            ScientificUnitLabel(unit: selected)
                .foregroundStyle(FieldTheme.inkMuted)
                .frame(minWidth: 48, minHeight: 48)
                .accessibilityLabel(selected.spokenName)
        }
    }
}

struct ScientificUnitLabel: View {
    let unit: MeasurementUnit

    var body: some View {
        VStack(spacing: 1) {
            Text(unit.numerator)
                .lineLimit(1)
            if let denominator = unit.denominator {
                Rectangle()
                    .frame(height: 1)
                Text(denominator)
                    .lineLimit(1)
            }
        }
        .font(.subheadline.weight(.semibold))
        .minimumScaleFactor(0.7)
        .fixedSize(horizontal: true, vertical: false)
    }
}

struct NotesMediaView: View {
    let model: AppModel

    var body: some View {
        if let draft = model.draft {
            NotesMediaContent(model: model, draft: draft)
        } else {
            MissingDraftView()
        }
    }
}

struct NotesMediaContent: View {
    let model: AppModel
    let draft: ObservationDraft
    @FocusState private var editorFocused: Bool

    var body: some View {
        @Bindable var draft = draft
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: FieldTheme.xs) {
                HStack(alignment: .firstTextBaseline) {
                    Text("Field notes")
                        .font(.title2.bold())
                        .foregroundStyle(FieldTheme.ink)
                        .accessibilityAddTraits(.isHeader)
                    Text("Optional")
                        .font(.subheadline)
                        .foregroundStyle(FieldTheme.inkMuted)
                }
                Text("Anything a reviewer should know, including any recent disturbances (construction, logging, spills, floods) or restoration practices (plantings, bank stabilization, fencing) near the stream.")
                    .font(.subheadline)
                    .foregroundStyle(FieldTheme.inkMuted)
            }
            ZStack(alignment: .topLeading) {
                TextEditor(text: $draft.notes)
                    .font(.body)
                    .focused($editorFocused)
                    .scrollContentBackground(.hidden)
                    .padding(12)
                    .accessibilityLabel("Field notes")
                    .accessibilityIdentifier("notes.editor")
                if draft.notes.isEmpty {
                    Text("Sample appearance, odor, access issues, recent disturbances or restoration near the stream…")
                        .font(.body)
                        .foregroundStyle(Color(uiColor: .placeholderText))
                        .padding(.horizontal, 17)
                        .padding(.vertical, 20)
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                }
            }
            .frame(maxWidth: .infinity, minHeight: 180, maxHeight: .infinity)
            .background(FieldTheme.surfaceField, in: RoundedRectangle(cornerRadius: FieldTheme.radiusM, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: FieldTheme.radiusM, style: .continuous)
                    .strokeBorder(editorFocused ? FieldTheme.hemlock : FieldTheme.lineInput, lineWidth: editorFocused ? 2 : FieldTheme.hairline)
            }
            .contentShape(Rectangle())
            .onTapGesture { editorFocused = true }
            if !draft.notes.isEmpty {
                Text("\(draft.notes.count) characters, saved on this phone")
                    .font(.caption)
                    .foregroundStyle(FieldTheme.inkMuted)
            }
        }
        .padding(.horizontal, FieldTheme.m)
        .padding(.top, FieldTheme.s)
        .padding(.bottom, FieldTheme.s)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .fieldScreen()
        .navigationTitle("Notes")
        .navigationBarTitleDisplayMode(.inline)
        .safeAreaInset(edge: .bottom) {
            FlowFooter(step: 5, total: 6, actionTitle: "Review Observation", onDismissKeyboard: { editorFocused = false }) {
                editorFocused = false
                model.advance(to: .review, step: 6)
            }
        }
    }
}

struct MissingDraftView: View {
    var body: some View {
        ContentUnavailableView("Observation Unavailable", systemImage: "doc.questionmark", description: Text("Start or resume an observation from Home."))
            .navigationTitle("Observation")
    }
}
