import CryptoKit
@preconcurrency import FirebaseAuth
import FirebaseCore
@preconcurrency import FirebaseFirestore
import Foundation
@preconcurrency import GoogleSignIn
import SwiftData
import UIKit

enum ProductionSupport: String, Codable { case fullySupported = "FULLY_SUPPORTED", featureGated = "FEATURE_GATED" }

struct ProductionMeasurementSpec {
    let code: String?
    let unit: String?
    let support: ProductionSupport
}

extension MeasurementKind {
    var productionSpec: ProductionMeasurementSpec {
        switch self {
        case .temperature: .init(code: "WATER_TEMP_C", unit: "degC", support: .fullySupported)
        case .ph: .init(code: "PH", unit: "pH", support: .fullySupported)
        case .dissolvedOxygen: .init(code: "DO_MG_L", unit: "mg/L", support: .fullySupported)
        case .dissolvedOxygenSaturation: .init(code: "DO_PERCENT", unit: "percent", support: .fullySupported)
        case .conductivity: .init(code: "CONDUCTIVITY_US_CM", unit: "uS/cm", support: .fullySupported)
        case .tds: .init(code: "TDS_MG_L", unit: "mg/L", support: .fullySupported)
        case .orp: .init(code: "ORP_MV", unit: "mV", support: .fullySupported)
        case .chloride: .init(code: "CHLORIDE_MG_L", unit: "mg/L", support: .fullySupported)
        case .sulfate: .init(code: "SULFATE_MG_L", unit: "mg/L", support: .fullySupported)
        case .nitrate: .init(code: "NITRATE_MG_L", unit: "mg/L as N", support: .fullySupported)
        case .phosphate: .init(code: "PHOSPHATE_MG_L", unit: "mg/L as P", support: .fullySupported)
        case .waterDepth: .init(code: "WATER_DEPTH_M", unit: "m", support: .fullySupported)
        case .flow: .init(code: "DISCHARGE_M3_S", unit: "m3/s", support: .fullySupported)
        default: .init(code: nil, unit: nil, support: .featureGated)
        }
    }
}

extension TestType {
    var contractValue: String {
        switch self {
        case .fieldInstrument: "In-situ / Field Instrument"
        case .pennStateLab: "Penn State Lab"
        case .externalLab: "External Lab"
        case .fieldKit: "Field Kit / Colorimetric"
        case .sonde: "Continuous Sensor / Sonde"
        case .mixed: "Mixed In-situ + Lab"
        case .other: "Other"
        }
    }

    static func contract(_ value: String) -> TestType? { allCases.first { $0.contractValue == value } }

    /// Whether the method category itself says a non-laboratory reading was analysed in the field at
    /// sampling. Laboratory, mixed and other categories do not say where or when a reading was analysed,
    /// so no analysis stage or time is recorded for them.
    var recordsFieldAnalysis: Bool { [.fieldInstrument, .fieldKit, .sonde].contains(self) }
}

enum EasternTime {
    static let zone = TimeZone(identifier: "America/New_York")!
    static var calendar: Calendar {
        var value = Calendar(identifier: .gregorian)
        value.timeZone = zone
        return value
    }
    static func offsetString(_ date: Date) -> String {
        let formatter = ISO8601DateFormatter()
        formatter.timeZone = zone
        formatter.formatOptions = [.withInternetDateTime, .withColonSeparatorInTimeZone]
        return formatter.string(from: date)
    }
}

enum CanonicalID {
    static func measurement(revisionID: UUID, parameterCode: String) -> UUID {
        var bytes = Array(SHA256.hash(data: Data("\(revisionID.uuidString.lowercased())|\(parameterCode)".utf8)).prefix(16))
        bytes[6] = (bytes[6] & 0x0f) | 0x50
        bytes[8] = (bytes[8] & 0x3f) | 0x80
        return UUID(uuid: (bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7], bytes[8], bytes[9], bytes[10], bytes[11], bytes[12], bytes[13], bytes[14], bytes[15]))
    }
}

struct CanonicalMeasurement: Codable, Hashable {
    let id: UUID
    let kind: MeasurementKind
    let parameterCode: String
    let displayName: String
    let enteredValue: Double
    let enteredUnitID: String
    let enteredUnit: String
    let value: Double
    let unitCode: String
    var analysisStage: String? = nil
    var analysisMethod: String? = nil
    var analysisInstrument: String? = nil
    var analyzedAt: Date? = nil
    var fieldExceptionReason: String? = nil
}

struct CanonicalSnapshot: Codable, Hashable {
    let submissionID: UUID
    let eventID: UUID
    let revisionID: UUID
    let revisionNumber: Int
    let ownerUID: String
    let siteID: String
    let createdAt: Date
    let collectedAt: Date
    let submittedAt: Date
    let latitude: Double
    let longitude: Double
    let accuracyMeters: Double
    let collector: String
    let testType: String
    let testTypeOther: String?
    let method: String
    let instrument: String
    let notes: String?
    let temperatureEnteredValue: Double?
    let temperatureEnteredUnit: String?
    let tempC: Double?
    let tempF: Double?
    let measurements: [CanonicalMeasurement]
    let attachments: [AttachmentRecord]
    let appVersion: String
    let correction: Bool
    var weatherCondition: String? = nil
    var waterColor: String? = nil
    var flowCondition: String? = nil
    var collectionStage: String? = nil
    /// Schema 0.3.0 visual inspection and optional site context; nil when not recorded and on snapshots
    /// persisted by earlier builds.
    var waterClarity: String? = nil
    var precipitation: String? = nil
    var riparianBuffer: String? = nil
    var airTemperatureEnteredValue: Double? = nil
    var airTemperatureEnteredUnit: String? = nil
    var airTempC: Double? = nil
    var collectorOrganization: String? = nil
    /// The Firestore contract this revision was created under. Persisted with every queued snapshot so a
    /// record saved by an earlier app build is replayed under its own contract after an upgrade. Snapshots
    /// persisted before this field existed decode it as nil; see `resolvedSchemaVersion`.
    var schemaVersion: String? = nil

    /// A snapshot without a recorded schema came from a build that predates this field. Only 0.2 builds
    /// record a collection stage (it is always set there), so its presence identifies a 0.2.0 snapshot;
    /// otherwise the snapshot was created by an installed 0.1.0 build and keeps that contract. Every 0.3.0
    /// snapshot records its schema, so a missing one is never resolved to the current contract.
    var resolvedSchemaVersion: String {
        if let schemaVersion { return schemaVersion }
        return collectionStage != nil ? FirebaseMapper.previousSchemaVersion : FirebaseMapper.legacySchemaVersion
    }

    var usesLegacySchema: Bool { resolvedSchemaVersion == FirebaseMapper.legacySchemaVersion }
    var usesCurrentSchema: Bool { resolvedSchemaVersion == FirebaseMapper.schemaVersion }
}

enum CanonicalizationError: LocalizedError {
    case invalid(String, section: WorkflowSection? = nil, measurement: MeasurementKind? = nil)

    var errorDescription: String? { if case .invalid(let value, _, _) = self { value } else { nil } }
    /// The workflow step that can fix this failure, used to route the collector there.
    var section: WorkflowSection? { if case .invalid(_, let section, _) = self { section } else { nil } }
    /// The measurement field that caused this failure, used to open the keyboard on it.
    var measurement: MeasurementKind? { if case .invalid(_, _, let kind) = self { kind } else { nil } }
}

/// Hard ranges mirror `config/validation_rules.json` (`temperature.hardRangeC` and `parameters[*].hardRange`).
/// The numbers are duplicated here deliberately: the app does not read the server rules file, so the
/// client rejects an out-of-range entry in the field instead of letting the server bounce it later.
struct ProductionHardRange {
    let bounds: ClosedRange<Double>
    let display: String

    static let temperatureC = ProductionHardRange(bounds: -5...60, display: "between -5 and 60 °C")

    /// Only parameters with a documented upper hard bound appear here. Parameters with `hardMin: 0`
    /// stay on the shared non-negative check, and ORP is signed with no hard range at all.
    static func forParameter(_ code: String) -> ProductionHardRange? {
        switch code {
        case "PH": ProductionHardRange(bounds: 0...14, display: "between 0 and 14")
        case "DO_MG_L": ProductionHardRange(bounds: 0...50, display: "between 0 and 50 mg/L")
        case "DO_PERCENT": ProductionHardRange(bounds: 0...300, display: "between 0 and 300 %")
        default: nil
        }
    }

    func message(for name: String) -> String { "\(name) must be \(display)." }
}

extension ObservationDraft {
    /// The archive value for an entered reading, rounded exactly as it is stored.
    func canonicalValue(_ entered: Double, for kind: MeasurementKind) -> Double {
        (selectedUnit(for: kind).convert(entered, to: kind.defaultUnit) * 1_000_000_000_000).rounded(.toNearestOrEven) / 1_000_000_000_000
    }

    /// Why this entry cannot be recorded, or nil when it is blank or acceptable. Blank is never a problem
    /// here — requiredness is reported by `requiredMeasurements`. Shared by the inline field error on
    /// the Measurements screen and by `canonicalSnapshot()`, so both say exactly the same thing.
    func measurementProblem(for kind: MeasurementKind) -> String? {
        let raw = values[kind, default: ""].trimmingCharacters(in: .whitespacesAndNewlines)
        guard !raw.isEmpty else { return nil }
        if kind.retiredForNewObservations && !isCorrection {
            return "\(String(localized: kind.title)) is no longer collected. Clear it to continue, or describe the reading in Field notes."
        }
        if kind.needsAnalysisProvenance {
            guard let analysis = analysisDetails[kind], ["LAB", "FIELD"].contains(analysis.stage),
                  !analysis.method.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, let analyzedAt = analysis.analyzedAt
            else { return "Record the analysis method and time for \(String(localized: kind.title))." }
            if analyzedAt < date || analyzedAt > Date.now.addingTimeInterval(300) { return "Analysis time must be on or after sampling and cannot be in the future." }
            if analysis.stage == "FIELD" && analysis.fieldExceptionReason.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return "Describe the field-analysis protocol or exception for \(String(localized: kind.title))." }
            // The archive accepts at most 1,000 characters for a documented field exception.
            if analysis.stage == "FIELD" && analysis.fieldExceptionReason.trimmingCharacters(in: .whitespacesAndNewlines).unicodeScalars.count > 1000 { return "Keep the field-analysis exception for \(String(localized: kind.title)) to 1,000 characters or fewer." }
        }

        let name = String(localized: kind.title)
        let spec = kind.productionSpec
        guard spec.support == .fullySupported, let code = spec.code else { return "\(name) is not enabled by the production contract." }
        guard let entered = Double(raw), entered.isFinite else { return "\(name) must be a number." }
        if kind == .waterDepth && entered < 0 { return "Water depth cannot be negative." }
        guard kind != .temperature else {
            let celsius = selectedUnit(for: .temperature).convert(entered, to: .celsius)
            return ProductionHardRange.temperatureC.bounds.contains(celsius) ? nil : ProductionHardRange.temperatureC.message(for: name)
        }
        if kind != .orp && entered < 0 { return "\(name) cannot be negative." }
        guard let range = ProductionHardRange.forParameter(code) else { return nil }
        return range.bounds.contains(canonicalValue(entered, for: kind)) ? nil : range.message(for: name)
    }

    /// The documented exception for a laboratory parameter analyzed in the field. Laboratory results and
    /// field parameters carry none: the rules accept a reason only for that one documented case.
    func fieldExceptionReason(for kind: MeasurementKind) -> String? {
        guard kind.needsAnalysisProvenance, let analysis = analysisDetails[kind], analysis.stage == "FIELD" else { return nil }
        let reason = analysis.fieldExceptionReason.trimmingCharacters(in: .whitespacesAndNewlines)
        return reason.isEmpty ? nil : reason
    }

    /// Every unusable entry in display order, so the screen can show a banner and focus the first one.
    var measurementProblems: [(kind: MeasurementKind, message: String)] {
        (requiredMeasurements + optionalMeasurements).compactMap { kind in
            measurementProblem(for: kind).map { (kind, $0) }
        }
    }

    func canonicalSnapshot(submittedAt: Date = .now, forDraft: Bool = false) throws -> CanonicalSnapshot {
        guard !ownerUID.isEmpty else { throw CanonicalizationError.invalid("Authenticated owner is required") }
        guard let site, let latitude, let longitude, let accuracyMeters,
              (-90...90).contains(latitude), (-180...180).contains(longitude), !(latitude == 0 && longitude == 0), accuracyMeters >= 0
        else { throw CanonicalizationError.invalid("A valid field GPS position is required", section: .visitDetails) }
        guard !collector.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        else { throw CanonicalizationError.invalid("A collector name is required", section: .visitDetails) }
        guard let testType else { throw CanonicalizationError.invalid("Test type is required", section: .testMethod) }
        guard testType != .other || !testTypeOther.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { throw CanonicalizationError.invalid("Describe the other test type", section: .testMethod) }
        guard visualObservationsComplete else { throw CanonicalizationError.invalid(FieldObservationVocabulary.requiredMessage, section: .measurements) }
        if let problem = organizationProblem { throw CanonicalizationError.invalid(problem, section: .testMethod) }
        if let problem = observationContextProblem { throw CanonicalizationError.invalid(problem, section: .measurements) }
        guard forDraft || !labResultsPending else { throw CanonicalizationError.invalid("Complete laboratory results before submitting for review.", section: .measurements) }
        let problems = measurementProblems
        if !forDraft, let problem = problems.first {
            throw CanonicalizationError.invalid(problem.message, section: .measurements, measurement: problem.kind)
        }
        // A cloud draft carries only values that are already complete. Anything still unusable — a lab
        // result without its analysis time, say — stays in the local draft until it is finished, so one
        // incomplete entry never blocks synchronizing the rest of the field record.
        let incomplete = forDraft ? Set(problems.map(\.kind)) : []
        let temperatureRaw = incomplete.contains(.temperature) ? "" : values[.temperature, default: ""].trimmingCharacters(in: .whitespacesAndNewlines)
        let enteredTemperature = temperatureRaw.isEmpty ? nil : Double(temperatureRaw)
        let temperatureUnit = selectedUnit(for: .temperature)
        let tempC = enteredTemperature.map { temperatureUnit.convert($0, to: .celsius) }
        let tempF = tempC.map { MeasurementUnit.celsius.convert($0, to: .fahrenheit) }
        let airRaw = airTemperature.trimmingCharacters(in: .whitespacesAndNewlines)
        let enteredAir = airRaw.isEmpty ? nil : Double(airRaw)
        let airC = enteredAir.map { (airTemperatureUnit.convert($0, to: .celsius) * 1_000_000_000_000).rounded(.toNearestOrEven) / 1_000_000_000_000 }
        // A non-laboratory reading's stage and time are recorded only when the method category establishes
        // them; laboratory parameters carry exactly what the collector entered.
        let fieldAnalysis = testType.recordsFieldAnalysis
        let canonical = try values.compactMap { kind, raw -> CanonicalMeasurement? in
            let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            guard kind != .temperature, !trimmed.isEmpty, !incomplete.contains(kind) else { return nil }
            let spec = kind.productionSpec
            guard let code = spec.code, let unitCode = spec.unit, let entered = Double(trimmed), entered.isFinite
            else { throw CanonicalizationError.invalid("\(String(localized: kind.title)) could not be recorded.", section: .measurements, measurement: kind) }
            let selected = selectedUnit(for: kind)
            return CanonicalMeasurement(
                id: CanonicalID.measurement(revisionID: revisionID, parameterCode: code), kind: kind,
                parameterCode: code, displayName: String(localized: kind.title), enteredValue: entered,
                enteredUnitID: selected.id, enteredUnit: selected.menuTitle, value: canonicalValue(entered, for: kind), unitCode: unitCode,
                analysisStage: kind.needsAnalysisProvenance ? analysisDetails[kind]?.stage : (fieldAnalysis ? "FIELD" : nil),
                analysisMethod: kind.needsAnalysisProvenance ? analysisDetails[kind]?.method.trimmingCharacters(in: .whitespacesAndNewlines) : canonicalMethod,
                analysisInstrument: kind.needsAnalysisProvenance ? analysisDetails[kind].flatMap { Self.trimmedOrNil($0.instrument) } : canonicalInstrument,
                analyzedAt: kind.needsAnalysisProvenance ? analysisDetails[kind]?.analyzedAt : (fieldAnalysis ? date : nil),
                fieldExceptionReason: fieldExceptionReason(for: kind)
            )
        }.sorted { MeasurementKind.allCases.firstIndex(of: $0.kind)! < MeasurementKind.allCases.firstIndex(of: $1.kind)! }
        for attachment in attachments {
            guard attachment.ownerUID == ownerUID, attachment.submissionID == id, attachment.revisionID == revisionID,
                  (1...50 * 1024 * 1024).contains(attachment.sizeBytes)
            else { throw CanonicalizationError.invalid("Attachment identity or size is invalid", section: .notesMedia) }
        }
        return CanonicalSnapshot(
            submissionID: id, eventID: eventID, revisionID: revisionID, revisionNumber: revisionNumber, ownerUID: ownerUID,
            siteID: site.id, createdAt: createdAt, collectedAt: date, submittedAt: submittedAt,
            latitude: latitude, longitude: longitude, accuracyMeters: accuracyMeters,
            collector: collector.trimmingCharacters(in: .whitespacesAndNewlines), testType: testType.contractValue,
            testTypeOther: testTypeOther.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : testTypeOther,
            method: canonicalMethod, instrument: canonicalInstrument,
            notes: notes.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : notes,
            temperatureEnteredValue: enteredTemperature, temperatureEnteredUnit: enteredTemperature == nil ? nil : (temperatureUnit == .celsius ? "C" : "F"),
            tempC: tempC, tempF: tempF, measurements: canonical, attachments: attachments,
            appVersion: Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1.0.0", correction: isCorrection,
            weatherCondition: weatherCondition, waterColor: waterColor, flowCondition: flowCondition,
            collectionStage: forDraft ? collectionStage.rawValue : (collectionStage == .labCompleted ? CollectionStage.labCompleted.rawValue : CollectionStage.readyForReview.rawValue),
            waterClarity: waterClarity, precipitation: precipitation,
            riparianBuffer: riparianBuffer.isEmpty ? nil : riparianBuffer,
            airTemperatureEnteredValue: enteredAir, airTemperatureEnteredUnit: enteredAir == nil ? nil : (airTemperatureUnit == .celsius ? "C" : "F"),
            airTempC: airC, collectorOrganization: Self.trimmedOrNil(organization),
            // New snapshots, including correction revisions of a 0.1.0 record, use the current contract.
            schemaVersion: FirebaseMapper.schemaVersion
        )
    }

    private static func trimmedOrNil(_ value: String) -> String? {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }
}

/// One problem found while reviewing a draft. Blocking issues stop submission; warnings are shown so
/// the collector can double-check, and never change what is recorded.
struct ReviewIssue: Identifiable, Hashable {
    enum Severity: Hashable { case blocking, warning }
    let id: String
    let severity: Severity
    let message: String
    let section: WorkflowSection?
    var measurement: MeasurementKind? = nil
}

extension ObservationDraft {
    /// Every blocking problem at once, in workflow order. `canonicalSnapshot()` remains the authority —
    /// this list exists so Review can show all of them instead of the first.
    var blockingIssues: [ReviewIssue] {
        var issues: [ReviewIssue] = []
        func add(_ id: String, _ message: String, _ section: WorkflowSection?, _ kind: MeasurementKind? = nil) {
            issues.append(ReviewIssue(id: id, severity: .blocking, message: message, section: section, measurement: kind))
        }
        if ownerUID.isEmpty { add("owner", "Sign in again before submitting.", nil) }
        if site == nil { add("site", "Choose a sampling site.", nil) }
        if !hasValidFieldPosition { add("gps", "Capture a GPS position at the site.", .visitDetails) }
        if collector.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { add("collector", "Add your full name in Account before submitting.", .visitDetails) }
        if let testType {
            if testType == .other && testTypeOther.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                add("other", "Describe the other measurement method.", .testMethod)
            }
        } else {
            add("testType", "Choose how the observation was measured.", .testMethod)
        }
        if !visualObservationsComplete { add("visual-observations", FieldObservationVocabulary.requiredMessage, .measurements) }
        if let problem = organizationProblem { add("organization", problem, .testMethod) }
        if let problem = observationContextProblem { add("observation-context", problem, .measurements) }
        if labResultsPending { add("lab-pending", "Complete laboratory results before submitting for review.", .measurements) }
        for kind in requiredMeasurements where Double(values[kind] ?? "") == nil && measurementProblem(for: kind) == nil {
            add("required-\(kind.rawValue)", "\(String(localized: kind.title)) is required.", .measurements, kind)
        }
        for problem in measurementProblems {
            add("problem-\(problem.kind.rawValue)", problem.message, .measurements, problem.kind)
        }
        if isCorrection && revisionNote.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            add("revisionNote", "Explain what you checked and changed.", nil)
        }
        if attachments.contains(where: { $0.ownerUID != ownerUID || $0.submissionID != id || $0.revisionID != revisionID || !(1...50 * 1024 * 1024).contains($0.sizeBytes) }) {
            add("attachments", "An attachment does not belong to this revision.", .notesMedia)
        }
        // Safety net: canonicalSnapshot() is the authority. If it rejects something this list did not
        // name, show its message rather than claiming the draft is ready.
        if issues.isEmpty {
            do { _ = try canonicalSnapshot() } catch let error as CanonicalizationError {
                add("gate", error.localizedDescription, error.section, error.measurement)
            } catch {
                add("gate", error.localizedDescription, nil)
            }
        }
        return issues
    }

    /// The same position rule `canonicalSnapshot()` enforces.
    var hasValidFieldPosition: Bool {
        guard let latitude, let longitude, let accuracyMeters else { return false }
        return (-90...90).contains(latitude) && (-180...180).contains(longitude)
            && !(latitude == 0 && longitude == 0) && accuracyMeters >= 0
    }

    /// Non-blocking field checks. The server's validation makes the authoritative quality judgment.
    var reviewWarnings: [ReviewIssue] {
        var warnings: [ReviewIssue] = []
        if let accuracyMeters, accuracyMeters > 20 {
            warnings.append(ReviewIssue(id: "accuracy", severity: .warning, message: "GPS accuracy is ±\(Int(accuracyMeters.rounded())) m. Reacquire in the open if you can.", section: .visitDetails))
        }
        if let distance = siteDistanceMeters, let tolerance = site?.toleranceMeters, distance > tolerance {
            warnings.append(ReviewIssue(id: "distance", severity: .warning, message: "Your position is \(Site.distanceText(distance)) from the site, beyond its expected ±\(Int(tolerance)) m. Confirm you are at the right site.", section: .visitDetails))
        }
        return warnings
    }

    /// Distance between the captured field position and the authoritative site location.
    var siteDistanceMeters: Double? {
        guard let site, let latitude, let longitude else { return nil }
        return site.distance(latitude: latitude, longitude: longitude)
    }
}

enum FirebaseMapper {
    /// The current contract for every new snapshot: schema 0.3.0, supervisor email 2026-10-20 visual
    /// inspection, optional site context, ORP retired for new observations.
    static let schemaVersion = "0.3.0"
    /// The contract of installed 0.2.0 builds. A snapshot they queued before upgrading replays under it.
    static let previousSchemaVersion = "0.2.0"
    /// The contract of installed 0.1.0 builds. A snapshot they queued offline is still replayed under it:
    /// the rules accept 0.1.0 science only in its original shape (temperature and instrument required,
    /// measurements without analysis provenance).
    static let legacySchemaVersion = "0.1.0"

    /// `submitted_at` is a trusted server timestamp. Firestore rules require it to equal `request.time`
    /// on every collector write, so a concrete client `Timestamp` from the phone clock is always rejected.
    /// A draft has not been submitted yet and keeps a null.
    static func submittedAt(_ status: String) -> Any {
        status == "DRAFT" ? NSNull() : FieldValue.serverTimestamp()
    }

    static func submission(_ value: CanonicalSnapshot, status: String) -> [String: Any] {
        [
            "submission_id": value.submissionID.uuidString.lowercased(), "event_id": value.eventID.uuidString.lowercased(),
            "collector_user_id": value.ownerUID, "site_id": value.siteID, "status": status,
            "current_revision_id": value.revisionID.uuidString.lowercased(), "current_revision_no": value.revisionNumber,
            "latest_collected_at": Timestamp(date: value.collectedAt), "created_at": Timestamp(date: value.createdAt),
            "updated_at": Timestamp(date: value.submittedAt), "submitted_at": submittedAt(status),
            "schema_version": value.resolvedSchemaVersion, "mobile_app_version": value.appVersion,
        ]
    }

    /// A recorded value, or an explicit Firestore null.
    private static func nullable(_ value: Any?) -> Any { value ?? NSNull() }

    static func revision(_ value: CanonicalSnapshot, status: String) -> [String: Any] {
        // 0.3.0 no longer records Water Color; the key stays as an explicit null.
        let waterColor: Any = value.usesCurrentSchema ? NSNull() : nullable(value.waterColor)
        var fields: [String: Any] = [
            "revision_id": value.revisionID.uuidString.lowercased(), "revision_no": value.revisionNumber,
            "submission_id": value.submissionID.uuidString.lowercased(), "event_id": value.eventID.uuidString.lowercased(),
            "collector_user_id": value.ownerUID, "site_id": value.siteID, "revision_status": status,
            "created_at": Timestamp(date: value.createdAt), "submitted_at": submittedAt(status),
            "collected_at": Timestamp(date: value.collectedAt), "time_known": true, "time_imputed": false,
            "latitude": value.latitude, "longitude": value.longitude, "location": GeoPoint(latitude: value.latitude, longitude: value.longitude),
            "gps_accuracy_m": value.accuracyMeters, "site_distance_m": NSNull(), "weather_condition": value.weatherCondition ?? NSNull(),
            "water_color": waterColor, "flow_condition": value.flowCondition ?? NSNull(),
            "collection_stage": value.collectionStage ?? "READY_FOR_REVIEW",
            "data_collected_by": value.collector, "test_type": value.testType, "test_type_other": value.testTypeOther ?? NSNull(),
            "method_name": value.method, "instrument_name": value.instrument.isEmpty ? NSNull() : value.instrument, "instrument_other": NSNull(),
            "temp_entered_value": value.temperatureEnteredValue.map { $0 as Any } ?? NSNull(), "temp_entered_unit": value.temperatureEnteredUnit ?? NSNull(),
            "temp_c": value.tempC.map { $0 as Any } ?? NSNull(), "temp_f": value.tempF.map { $0 as Any } ?? NSNull(), "field_notes_original": value.notes ?? NSNull(),
            "schema_version": value.resolvedSchemaVersion, "mobile_app_version": value.appVersion,
        ]
        // A 0.1.0 revision predates the collection stage.
        if value.usesLegacySchema { fields.removeValue(forKey: "collection_stage") }
        // 0.3.0 visual inspection and optional site context. Earlier contracts never carry these keys.
        if value.usesCurrentSchema {
            fields["water_clarity"] = nullable(value.waterClarity)
            fields["precipitation"] = nullable(value.precipitation)
            fields["riparian_buffer"] = nullable(value.riparianBuffer)
            fields["air_temp_entered_value"] = nullable(value.airTemperatureEnteredValue)
            fields["air_temp_entered_unit"] = nullable(value.airTemperatureEnteredUnit)
            fields["air_temp_c"] = nullable(value.airTempC)
            fields["collector_organization"] = nullable(value.collectorOrganization)
        }
        return fields
    }

    static func measurement(_ item: CanonicalMeasurement, in value: CanonicalSnapshot) -> [String: Any] {
        // A laboratory result names only its own analysis instrument, never the field instrument. A 0.1.0
        // measurement keeps the observation's instrument exactly as that build recorded it.
        let instrument = value.usesLegacySchema ? value.instrument
            : item.kind.needsAnalysisProvenance ? (item.analysisInstrument ?? "") : (item.analysisInstrument ?? value.instrument)
        var fields: [String: Any] = [
            "measurement_id": item.id.uuidString.lowercased(), "parameter_code": item.parameterCode,
            "display_name": item.displayName, "value": item.value, "unit_code": item.unitCode,
            // Provenance required by config/firebase_schema.json: exactly what the collector typed and the
            // stable MeasurementUnit id they picked. Never used as conversion authority.
            "entered_value": item.enteredValue, "entered_unit_code": item.enteredUnitID,
            "method_name": item.analysisMethod ?? value.method,
            "instrument_name": instrument.isEmpty ? NSNull() : instrument,
            // An unknown stage or analysis time is recorded as null, never assumed to be field analysis.
            "analysis_stage": item.analysisStage ?? NSNull(), "analyzed_at": item.analyzedAt.map { Timestamp(date: $0) as Any } ?? NSNull(),
            "field_exception_reason": item.fieldExceptionReason ?? NSNull(),
            "qualifier": NSNull(), "notes": NSNull(), "entered_at": Timestamp(date: value.collectedAt),
        ]
        // 0.1.0 measurements predate analysis provenance; the rules reject these keys on them.
        if value.usesLegacySchema {
            ["analysis_stage", "analyzed_at", "field_exception_reason"].forEach { fields.removeValue(forKey: $0) }
        }
        return fields
    }

    static func attachment(_ item: AttachmentRecord, in value: CanonicalSnapshot, storagePath: String) -> [String: Any] {
        [
            "attachment_id": item.id.uuidString.lowercased(), "storage_path": storagePath,
            "content_type": item.contentType, "size_bytes": item.sizeBytes, "kind": item.kind.rawValue,
            "caption": item.caption ?? NSNull(), "created_at": Timestamp(date: item.createdAt),
        ]
    }
}

@Model final class LocalDraftEntity {
    @Attribute(.unique) var submissionID: String
    var eventID: String
    var revisionID: String
    var ownerUID: String
    var payload: Data
    var savedAt: Date
    init(submissionID: String, eventID: String, revisionID: String, ownerUID: String, payload: Data, savedAt: Date) {
        self.submissionID = submissionID; self.eventID = eventID; self.revisionID = revisionID; self.ownerUID = ownerUID; self.payload = payload; self.savedAt = savedAt
    }
}

@Model final class LocalObservationEntity {
    @Attribute(.unique) var submissionID: String
    var eventID: String
    var currentRevisionID: String
    var ownerUID: String
    var workflow: String
    var sync: String
    var correctionReason: String?
    var validationErrorCount: Int?
    var validationWarningCount: Int?
    var validationInfoCount: Int?
    var overallQualityScore: Double?
    var payload: Data
    var updatedAt: Date
    init(submissionID: String, eventID: String, currentRevisionID: String, ownerUID: String, workflow: String, sync: String, correctionReason: String?, payload: Data, updatedAt: Date) {
        self.submissionID = submissionID; self.eventID = eventID; self.currentRevisionID = currentRevisionID; self.ownerUID = ownerUID; self.workflow = workflow; self.sync = sync; self.correctionReason = correctionReason; self.payload = payload; self.updatedAt = updatedAt
    }
}

@Model final class LocalRevisionEntity {
    @Attribute(.unique) var revisionID: String
    var submissionID: String
    var eventID: String
    var ownerUID: String
    var revisionNumber: Int
    var snapshot: Data
    var revisionNote: String
    init(_ value: CanonicalSnapshot, data: Data, note: String) {
        revisionID = value.revisionID.uuidString.lowercased(); submissionID = value.submissionID.uuidString.lowercased(); eventID = value.eventID.uuidString.lowercased(); ownerUID = value.ownerUID; revisionNumber = value.revisionNumber; snapshot = data; revisionNote = note
    }
}

@Model final class LocalSyncQueueEntity {
    @Attribute(.unique) var submissionID: String
    var revisionID: String
    var ownerUID: String
    var state: String
    var attempts: Int
    var nextAttemptAt: Date
    var lastError: String?
    init(submissionID: String, revisionID: String, ownerUID: String) {
        self.submissionID = submissionID; self.revisionID = revisionID; self.ownerUID = ownerUID; state = "WAITING"; attempts = 0; nextAttemptAt = .distantPast
    }
}

@Model final class LocalSiteEntity {
    @Attribute(.unique) var siteID: String
    var name: String
    var county: String
    var watershed: String
    var latitude: Double
    var longitude: Double
    /// False once the catalog stops listing the site. The row is kept so historical records still show
    /// their site name, but it is never offered for a new observation.
    var active: Bool
    var updatedAt: Date
    var siteCode: String = ""
    var toleranceMeters: Double?
    init(siteID: String, name: String, county: String, watershed: String, latitude: Double, longitude: Double, active: Bool, updatedAt: Date = .now, siteCode: String = "", toleranceMeters: Double? = nil) {
        self.siteID = siteID; self.name = name; self.county = county; self.watershed = watershed; self.latitude = latitude; self.longitude = longitude; self.active = active; self.updatedAt = updatedAt
        self.siteCode = siteCode; self.toleranceMeters = toleranceMeters
    }
    var site: Site { Site(id: siteID, name: name, code: siteCode, county: county, watershed: watershed, latitude: latitude, longitude: longitude, toleranceMeters: toleranceMeters, cached: true) }
}

/// Decodes one `siteCatalog` document. The schema fields are `county` and `watershed_name`; earlier
/// app builds read `county_display` / `watershed_display`, which are accepted as a fallback so either
/// shape displays without a data migration. Inactive or malformed documents are never selectable.
enum SiteCatalogDecoder {
    static func site(documentID: String, data: [String: Any]) -> Site? {
        guard data["active"] as? Bool == true,
              data["site_id"] as? String == documentID,
              let name = (data["site_name_display"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !name.isEmpty,
              let latitude = number(data["latitude"]) ?? (data["location"] as? GeoPoint)?.latitude,
              let longitude = number(data["longitude"]) ?? (data["location"] as? GeoPoint)?.longitude,
              (-90...90).contains(latitude), (-180...180).contains(longitude), !(latitude == 0 && longitude == 0)
        else { return nil }
        return Site(
            id: documentID, name: name, code: text(data["site_code"]),
            county: text(data["county"] ?? data["county_display"]),
            watershed: text(data["watershed_name"] ?? data["watershed_display"]),
            latitude: latitude, longitude: longitude,
            toleranceMeters: number(data["site_tolerance_m"]).flatMap { $0 > 0 ? $0 : nil }, cached: false
        )
    }

    private static func text(_ value: Any?) -> String {
        (value as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    }

    private static func number(_ value: Any?) -> Double? {
        switch value {
        case let value as Double: value.isFinite ? value : nil
        case let value as Int: Double(value)
        case let value as NSNumber: value.doubleValue
        default: nil
        }
    }
}

@Model final class LocalValidationFlagEntity {
    @Attribute(.unique) var storageID: String
    var ownerUID: String
    var revisionID: String
    var flagID: String
    var severity: String
    var ruleCode: String
    var message: String
    init(ownerUID: String, revisionID: String, value: ValidationFlag) {
        storageID = "\(ownerUID)|\(revisionID)|\(value.id)"
        self.ownerUID = ownerUID; self.revisionID = revisionID; flagID = value.id
        severity = value.severity; ruleCode = value.ruleCode; message = value.message
    }
    var value: ValidationFlag { ValidationFlag(id: flagID, severity: severity, ruleCode: ruleCode, message: message) }
}

@Model final class LocalAttachmentEntity {
    @Attribute(.unique) var storageID: String
    var attachmentID: String
    var ownerUID: String
    var submissionID: String
    var revisionID: String
    var localPath: String
    var contentType: String
    var sizeBytes: Int64
    var kind: String
    var caption: String?
    var createdAt: Date
    var transferState: String
    var remoteStoragePath: String?
    var lastError: String?

    init(_ value: AttachmentRecord) {
        storageID = "\(value.ownerUID)|\(value.id.uuidString.lowercased())"
        attachmentID = value.id.uuidString.lowercased(); ownerUID = value.ownerUID
        submissionID = value.submissionID.uuidString.lowercased(); revisionID = value.revisionID.uuidString.lowercased()
        localPath = value.localURL.path; contentType = value.contentType; sizeBytes = value.sizeBytes
        kind = value.kind.rawValue; caption = value.caption; createdAt = value.createdAt
        transferState = value.transferState.rawValue; remoteStoragePath = value.remoteStoragePath; lastError = value.lastError
    }

    var value: AttachmentRecord? {
        guard let id = UUID(uuidString: attachmentID), let submission = UUID(uuidString: submissionID), let revision = UUID(uuidString: revisionID),
              let kind = AttachmentKind(rawValue: kind), let state = AttachmentTransferState(rawValue: transferState)
        else { return nil }
        return AttachmentRecord(
            id: id, ownerUID: ownerUID, submissionID: submission, revisionID: revision,
            localURL: URL(fileURLWithPath: localPath), contentType: contentType, sizeBytes: sizeBytes, kind: kind,
            caption: caption, createdAt: createdAt, transferState: state, remoteStoragePath: remoteStoragePath, lastError: lastError
        )
    }
}

enum MobileModelContainer {
    static let name = "PAWatershedWatch"

    /// Every stored type. Adding a type or an optional or defaulted attribute is a lightweight change that
    /// SwiftData migrates by itself when it opens an older store; FieldSyncTests proves it for the store
    /// written by the previous release. Renaming or retyping a stored attribute needs a VersionedSchema
    /// and a SchemaMigrationPlan instead.
    static let schema = Schema([
        LocalDraftEntity.self, LocalObservationEntity.self, LocalRevisionEntity.self, LocalSyncQueueEntity.self,
        LocalSiteEntity.self, LocalValidationFlagEntity.self, LocalAttachmentEntity.self, LocalDraftDeliveryEntity.self,
    ])

    /// The production store keeps the location every earlier build used (Application Support). Tests pass
    /// their own file.
    static func configuration(inMemory: Bool = false, url: URL? = nil) -> ModelConfiguration {
        if let url { return ModelConfiguration(name, schema: schema, url: url, allowsSave: true) }
        return ModelConfiguration(name, schema: schema, isStoredInMemoryOnly: inMemory, allowsSave: true)
    }

    static func make(inMemory: Bool = false, url: URL? = nil) throws -> ModelContainer {
        try ModelContainer(for: schema, configurations: configuration(inMemory: inMemory, url: url))
    }

    /// Where the production store lives, for the recovery screen.
    static var storeURL: URL { configuration().url }
}

private struct DraftPayload: Codable {
    let submissionID: UUID, eventID: UUID, revisionID: UUID
    let revisionNumber: Int, ownerUID: String, createdAt: Date, siteID: String?, collectedAt: Date, collector: String
    let latitude: Double?, longitude: Double?, accuracyMeters: Double?, gpsState: GPSState, testType: TestType?, testTypeOther: String
    let method: String, instrument: String, values: [MeasurementKind: String], unitIDs: [MeasurementKind: String]
    let notes: String, attachments: [AttachmentRecord]
    let currentStep: Int, isCorrection: Bool, baseRevision: Int?, correctionReason: String?, revisionNote: String, savedAt: Date
    var weatherCondition: String? = nil, waterColor: String? = nil, flowCondition: String? = nil
    var collectionStage: CollectionStage? = nil, labResultsPending: Bool? = nil
    var fieldCollectedAt: Date? = nil, labCompletedAt: Date? = nil
    var analysisDetails: [MeasurementKind: AnalysisProvenance]? = nil
    var waterClarity: String? = nil, precipitation: String? = nil, riparianBuffer: String? = nil
    var airTemperature: String? = nil, airTemperatureUnitID: String? = nil, organization: String? = nil
}

@MainActor protocol LocalMobileRepository: AnyObject {
    func save(_ draft: ObservationDraft) throws
    func loadDraft(ownerUID: String, sites: [Site]) throws -> ObservationDraft?
    func loadDraft(ownerUID: String, submissionID: UUID, sites: [Site]) throws -> ObservationDraft?
    /// Every unsubmitted visit on this phone for one account, newest first.
    func savedVisits(ownerUID: String) throws -> [SavedVisit]
    func deliveries(ownerUID: String) throws -> [UUID: DraftDelivery]
    func putDelivery(ownerUID: String, _ value: DraftDelivery) throws
    /// A send cut off by the app closing is waiting, not sending.
    func resetInterruptedSends(ownerUID: String) throws
    /// Visits meant for the server that it has not confirmed, for the reminder.
    func unsentCount(ownerUID: String) throws -> Int
    func cachedSites() throws -> [Site]
    func replaceSites(_ sites: [Site]) throws
    func persist(_ snapshot: CanonicalSnapshot, workflow: WorkflowState, sync: SyncState, note: String) throws
    func snapshot(ownerUID: String, submissionID: UUID) throws -> CanonicalSnapshot?
    func loadRecords(ownerUID: String) throws -> [ObservationRecord]
    func deleteDraft(ownerUID: String, submissionID: UUID) throws
    func updateRemoteState(ownerUID: String, submissionID: UUID, workflow: WorkflowState, sync: SyncState, correctionReason: String?, validation: ValidationSummary?, flags: [ValidationFlag]) throws
    func queue(ownerUID: String) throws -> [LocalSyncQueueEntity]
    func markQueue(_ item: LocalSyncQueueEntity, state: String, error: String?) throws
    func purge(ownerUID: String) throws
}

@MainActor final class LocalMobileStore: LocalMobileRepository {
    let context: ModelContext
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()
    init(context: ModelContext) { self.context = context }

    func save(_ draft: ObservationDraft) throws {
        let payload = DraftPayload(
            submissionID: draft.id, eventID: draft.eventID, revisionID: draft.revisionID, revisionNumber: draft.revisionNumber,
            ownerUID: draft.ownerUID, createdAt: draft.createdAt, siteID: draft.site?.id, collectedAt: draft.date, collector: draft.collector,
            latitude: draft.latitude, longitude: draft.longitude, accuracyMeters: draft.accuracyMeters, gpsState: draft.gpsState,
            testType: draft.testType, testTypeOther: draft.testTypeOther, method: draft.method, instrument: draft.instrument,
            values: draft.values, unitIDs: draft.selectedUnits.mapValues(\.id), notes: draft.notes, attachments: draft.attachments,
            currentStep: draft.currentStep, isCorrection: draft.isCorrection, baseRevision: draft.baseRevision,
            correctionReason: draft.correctionReason, revisionNote: draft.revisionNote, savedAt: draft.lastSaved,
            weatherCondition: draft.weatherCondition, waterColor: draft.waterColor, flowCondition: draft.flowCondition,
            collectionStage: draft.collectionStage, labResultsPending: draft.labResultsPending,
            fieldCollectedAt: draft.fieldCollectedAt, labCompletedAt: draft.labCompletedAt, analysisDetails: draft.analysisDetails,
            waterClarity: draft.waterClarity, precipitation: draft.precipitation, riparianBuffer: draft.riparianBuffer,
            airTemperature: draft.airTemperature, airTemperatureUnitID: draft.airTemperatureUnit.id, organization: draft.organization
        )
        // A late autosave must never bring back a visit that was already submitted.
        let revisionKey = draft.revisionID.uuidString.lowercased()
        if try context.fetch(FetchDescriptor<LocalRevisionEntity>()).contains(where: { $0.revisionID == revisionKey && $0.ownerUID == draft.ownerUID }) { return }
        // Other unsubmitted visits stay on the phone; only this visit's earlier save is replaced.
        let submissionKey = draft.id.uuidString.lowercased()
        for existing in try context.fetch(FetchDescriptor<LocalDraftEntity>()).filter({ $0.submissionID == submissionKey }) { context.delete(existing) }
        context.insert(LocalDraftEntity(
            submissionID: draft.id.uuidString.lowercased(), eventID: draft.eventID.uuidString.lowercased(),
            revisionID: draft.revisionID.uuidString.lowercased(), ownerUID: draft.ownerUID,
            payload: try encoder.encode(payload), savedAt: draft.lastSaved
        ))
        replaceAttachments(ownerUID: draft.ownerUID, revisionID: draft.revisionID.uuidString.lowercased(), values: draft.attachments)
        try context.save()
    }

    func loadDraft(ownerUID: String, sites: [Site]) throws -> ObservationDraft? {
        guard let stored = try context.fetch(FetchDescriptor<LocalDraftEntity>()).filter({ $0.ownerUID == ownerUID }).max(by: { $0.savedAt < $1.savedAt }) else { return nil }
        return try draft(from: stored, sites: sites)
    }

    func loadDraft(ownerUID: String, submissionID: UUID, sites: [Site]) throws -> ObservationDraft? {
        let key = submissionID.uuidString.lowercased()
        guard let stored = try context.fetch(FetchDescriptor<LocalDraftEntity>()).first(where: { $0.ownerUID == ownerUID && $0.submissionID == key }) else { return nil }
        return try draft(from: stored, sites: sites)
    }

    func savedVisits(ownerUID: String) throws -> [SavedVisit] {
        let names = Dictionary(try context.fetch(FetchDescriptor<LocalSiteEntity>()).map { ($0.siteID, $0.name) }, uniquingKeysWith: { first, _ in first })
        return try context.fetch(FetchDescriptor<LocalDraftEntity>())
            .filter { $0.ownerUID == ownerUID }
            .compactMap { stored -> SavedVisit? in
                guard let value = try? decoder.decode(DraftPayload.self, from: stored.payload) else { return nil }
                return SavedVisit(
                    id: value.submissionID, siteID: value.siteID, siteName: value.siteID.flatMap { names[$0] },
                    collectedAt: value.collectedAt, revisionNumber: value.revisionNumber, currentStep: value.currentStep, isCorrection: value.isCorrection,
                    hasPosition: value.latitude != nil && value.longitude != nil, fieldCollected: value.fieldCollectedAt != nil,
                    lastSaved: value.savedAt
                )
            }
            .sorted { $0.lastSaved > $1.lastSaved }
    }

    func deliveries(ownerUID: String) throws -> [UUID: DraftDelivery] {
        let values = try context.fetch(FetchDescriptor<LocalDraftDeliveryEntity>()).filter { $0.ownerUID == ownerUID }.compactMap(\.value)
        return Dictionary(values.map { ($0.submissionID, $0) }, uniquingKeysWith: { first, _ in first })
    }

    func putDelivery(ownerUID: String, _ value: DraftDelivery) throws {
        let key = "\(ownerUID)|\(value.submissionID.uuidString.lowercased())"
        if let existing = try context.fetch(FetchDescriptor<LocalDraftDeliveryEntity>()).first(where: { $0.storageID == key }) {
            existing.update(value)
        } else {
            context.insert(LocalDraftDeliveryEntity(ownerUID: ownerUID, value: value))
        }
        try context.save()
    }

    func resetInterruptedSends(ownerUID: String) throws {
        for item in try context.fetch(FetchDescriptor<LocalSyncQueueEntity>()) where item.ownerUID == ownerUID && item.state == QueueState.syncing {
            item.state = QueueState.waiting
        }
        for observation in try context.fetch(FetchDescriptor<LocalObservationEntity>()) where observation.ownerUID == ownerUID && observation.sync == SyncState.syncing.rawValue {
            observation.sync = SyncState.waiting.rawValue
        }
        for delivery in try context.fetch(FetchDescriptor<LocalDraftDeliveryEntity>()) where delivery.ownerUID == ownerUID && delivery.state == FieldHandoff.sending.rawValue {
            delivery.state = FieldHandoff.waiting.rawValue
        }
        try context.save()
    }

    func unsentCount(ownerUID: String) throws -> Int {
        let submitted = try queue(ownerUID: ownerUID).count { $0.state != QueueState.labEdited }
        let known = try deliveries(ownerUID: ownerUID)
        let saved = try context.fetch(FetchDescriptor<LocalDraftEntity>()).filter { $0.ownerUID == ownerUID }.count { stored in
            guard let value = try? decoder.decode(DraftPayload.self, from: stored.payload), value.fieldCollectedAt != nil else { return false }
            let delivery = UUID(uuidString: stored.submissionID).flatMap { known[$0] }
            return delivery?.state != .onWeb && !DeliveryRules.sameVersion(delivery?.receivedSavedAt, value.savedAt)
        }
        return submitted + saved
    }

    private func draft(from stored: LocalDraftEntity, sites: [Site]) throws -> ObservationDraft {
        let value = try decoder.decode(DraftPayload.self, from: stored.payload)
        let draft = ObservationDraft(id: value.submissionID, eventID: value.eventID, revisionID: value.revisionID, revisionNumber: value.revisionNumber, ownerUID: value.ownerUID, createdAt: value.createdAt)
        draft.site = sites.first { $0.id == value.siteID }; draft.date = value.collectedAt; draft.collector = value.collector
        draft.latitude = value.latitude; draft.longitude = value.longitude; draft.accuracyMeters = value.accuracyMeters; draft.gpsState = value.gpsState
        draft.testType = value.testType; draft.testTypeOther = value.testTypeOther; draft.method = value.method; draft.instrument = value.instrument
        draft.values = value.values; draft.selectedUnits = value.unitIDs.reduce(into: [:]) { result, entry in
            if let unit = MeasurementKind.allCases.flatMap(\.unitOptions).first(where: { $0.id == entry.value }) { result[entry.key] = unit }
        }
        draft.weatherCondition = value.weatherCondition ?? ""; draft.waterColor = value.waterColor ?? ""; draft.flowCondition = value.flowCondition ?? ""
        draft.waterClarity = value.waterClarity ?? ""; draft.precipitation = value.precipitation ?? ""; draft.riparianBuffer = value.riparianBuffer ?? ""
        draft.airTemperature = value.airTemperature ?? ""; draft.airTemperatureUnit = value.airTemperatureUnitID == MeasurementUnit.fahrenheit.id ? .fahrenheit : .celsius
        draft.organization = value.organization ?? ""
        draft.collectionStage = value.collectionStage ?? .draft; draft.labResultsPending = value.labResultsPending ?? false
        draft.analysisDetails = value.analysisDetails ?? [:]
        draft.fieldCollectedAt = value.fieldCollectedAt; draft.labCompletedAt = value.labCompletedAt
        draft.notes = value.notes; draft.attachments = value.attachments
        draft.currentStep = value.currentStep; draft.isCorrection = value.isCorrection; draft.baseRevision = value.baseRevision
        draft.correctionReason = value.correctionReason; draft.revisionNote = value.revisionNote; draft.lastSaved = value.savedAt
        return draft
    }

    /// Sites a collector may choose: active catalog entries only.
    func cachedSites() throws -> [Site] {
        try context.fetch(FetchDescriptor<LocalSiteEntity>()).filter(\.active).map(\.site).sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }

    /// Replaces the selectable catalog with the server's active list. A site that disappears is marked
    /// inactive rather than deleted, so records collected there keep their site name on this phone.
    func replaceSites(_ sites: [Site]) throws {
        let incoming = Dictionary(sites.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        var existing: [String: LocalSiteEntity] = [:]
        for entity in try context.fetch(FetchDescriptor<LocalSiteEntity>()) {
            guard let site = incoming[entity.siteID] else { entity.active = false; continue }
            entity.name = site.name; entity.county = site.county; entity.watershed = site.watershed
            entity.latitude = site.latitude; entity.longitude = site.longitude; entity.siteCode = site.code
            entity.toleranceMeters = site.toleranceMeters; entity.active = true; entity.updatedAt = .now
            existing[entity.siteID] = entity
        }
        for site in sites where existing[site.id] == nil {
            context.insert(LocalSiteEntity(siteID: site.id, name: site.name, county: site.county, watershed: site.watershed, latitude: site.latitude, longitude: site.longitude, active: true, siteCode: site.code, toleranceMeters: site.toleranceMeters))
        }
        try context.save()
    }

    func persist(_ snapshot: CanonicalSnapshot, workflow: WorkflowState, sync: SyncState, note: String) throws {
        let submission = snapshot.submissionID.uuidString.lowercased()
        let revision = snapshot.revisionID.uuidString.lowercased()
        let snapshotData = try encoder.encode(snapshot)
        let existing = try context.fetch(FetchDescriptor<LocalObservationEntity>()).first(where: { $0.submissionID == submission && $0.ownerUID == snapshot.ownerUID })
        let revisions = try context.fetch(FetchDescriptor<LocalRevisionEntity>()).filter { $0.submissionID == submission && $0.ownerUID == snapshot.ownerUID }
        if snapshot.correction {
            guard let existing, existing.eventID == snapshot.eventID.uuidString.lowercased(), existing.workflow == WorkflowState.needsCorrection.rawValue,
                  snapshot.revisionNumber == (revisions.map(\.revisionNumber).max() ?? 0) + 1,
                  workflow == .resubmitted, !note.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            else { throw CanonicalizationError.invalid("Correction must append the next immutable revision after a correction request") }
        } else {
            guard existing == nil, snapshot.revisionNumber == 1, workflow == .submitted else { throw CanonicalizationError.invalid("New submission identity is already in use") }
        }
        if try context.fetch(FetchDescriptor<LocalRevisionEntity>()).contains(where: { $0.revisionID == revision }) { throw CanonicalizationError.invalid("This immutable revision already exists") }
        context.insert(LocalRevisionEntity(snapshot, data: snapshotData, note: note))
        replaceAttachments(ownerUID: snapshot.ownerUID, revisionID: revision, values: snapshot.attachments)
        if let existing {
            existing.currentRevisionID = revision; existing.workflow = workflow.rawValue; existing.sync = sync.rawValue; existing.correctionReason = nil; existing.payload = snapshotData; existing.updatedAt = .now
        } else {
            context.insert(LocalObservationEntity(submissionID: submission, eventID: snapshot.eventID.uuidString.lowercased(), currentRevisionID: revision, ownerUID: snapshot.ownerUID, workflow: workflow.rawValue, sync: sync.rawValue, correctionReason: nil, payload: snapshotData, updatedAt: .now))
        }
        if let queued = try context.fetch(FetchDescriptor<LocalSyncQueueEntity>()).first(where: { $0.submissionID == submission && $0.ownerUID == snapshot.ownerUID }) {
            queued.revisionID = revision
            queued.state = "WAITING"
            queued.attempts = 0
            queued.nextAttemptAt = .distantPast
            queued.lastError = nil
        } else {
            context.insert(LocalSyncQueueEntity(submissionID: submission, revisionID: revision, ownerUID: snapshot.ownerUID))
        }
        try context.fetch(FetchDescriptor<LocalDraftEntity>()).filter { $0.submissionID == submission && $0.ownerUID == snapshot.ownerUID }.forEach(context.delete)
        // The submission queue takes over from the draft's web copy.
        try context.fetch(FetchDescriptor<LocalDraftDeliveryEntity>()).filter { $0.submissionID == submission && $0.ownerUID == snapshot.ownerUID }.forEach(context.delete)
        try context.save()
    }

    func snapshot(ownerUID: String, submissionID: UUID) throws -> CanonicalSnapshot? {
        let key = submissionID.uuidString.lowercased()
        guard let observation = try context.fetch(FetchDescriptor<LocalObservationEntity>()).first(where: { $0.submissionID == key && $0.ownerUID == ownerUID }),
              let revision = try context.fetch(FetchDescriptor<LocalRevisionEntity>()).first(where: { $0.revisionID == observation.currentRevisionID && $0.ownerUID == ownerUID })
        else { return nil }
        return try decoder.decode(CanonicalSnapshot.self, from: revision.snapshot)
    }

    func loadRecords(ownerUID: String) throws -> [ObservationRecord] {
        // Every cached site, including ones no longer selectable, so historical records keep their names.
        let sites = Dictionary(try context.fetch(FetchDescriptor<LocalSiteEntity>()).map { ($0.siteID, $0.site) }, uniquingKeysWith: { first, _ in first })
        // Why a submitted visit has not been received yet, in the words the sender recorded.
        let pending = Dictionary(try queue(ownerUID: ownerUID).compactMap { item in item.lastError.map { (item.submissionID, $0) } }, uniquingKeysWith: { first, _ in first })
        return try context.fetch(FetchDescriptor<LocalObservationEntity>())
            .filter { $0.ownerUID == ownerUID }
            .sorted { $0.updatedAt > $1.updatedAt }
            .compactMap { observation in
                let revisions = try context.fetch(FetchDescriptor<LocalRevisionEntity>())
                    .filter { $0.ownerUID == ownerUID && $0.submissionID == observation.submissionID }
                    .sorted { $0.revisionNumber < $1.revisionNumber }
                guard let current = revisions.first(where: { $0.revisionID == observation.currentRevisionID }) else { return nil }
                let snapshot = try decoder.decode(CanonicalSnapshot.self, from: current.snapshot)
                let site = sites[snapshot.siteID] ?? Site(id: snapshot.siteID, name: "Site details not on this phone", county: "", watershed: "", latitude: 0, longitude: 0)
                let temperatureUnit: MeasurementUnit = snapshot.temperatureEnteredUnit == "F" ? .fahrenheit : .celsius
                let temperature = snapshot.temperatureEnteredValue.map { entered in
                    MeasurementValue(id: CanonicalID.measurement(revisionID: snapshot.revisionID, parameterCode: "WATER_TEMP_C"), kind: .temperature, value: Self.entry(entered), unit: temperatureUnit)
                }
                let measurements = (temperature.map { [$0] } ?? []) + snapshot.measurements.map { measurement in
                    let unit = measurement.kind.unitOptions.first(where: { $0.id == measurement.enteredUnitID }) ?? measurement.kind.defaultUnit
                    // The laboratory analysis details the collector entered travel with the record so a
                    // correction keeps them. Other parameters' provenance follows from the test type.
                    let analysis = measurement.kind.needsAnalysisProvenance ? measurement.analysisStage.map { stage in
                        AnalysisProvenance(
                            stage: stage, method: measurement.analysisMethod ?? "", instrument: measurement.analysisInstrument ?? "",
                            analyzedAt: measurement.analyzedAt, fieldExceptionReason: measurement.fieldExceptionReason ?? ""
                        )
                    } : nil
                    return MeasurementValue(id: measurement.id, kind: measurement.kind, value: Self.entry(measurement.enteredValue), unit: unit, analysis: analysis)
                }
                let history = try revisions.map { revision -> RevisionSummary in
                    let value = try decoder.decode(CanonicalSnapshot.self, from: revision.snapshot)
                    return RevisionSummary(id: value.revisionID, number: value.revisionNumber, date: value.submittedAt, state: value.correction ? .resubmitted : .submitted, note: revision.revisionNote)
                }
                let attachmentStates = Dictionary(uniqueKeysWithValues: try context.fetch(FetchDescriptor<LocalAttachmentEntity>())
                    .filter { $0.ownerUID == ownerUID && $0.revisionID == observation.currentRevisionID }
                    .compactMap { $0.value.map { ($0.id, $0) } })
                let attachments = snapshot.attachments.map { attachmentStates[$0.id] ?? $0 }
                let validation = observation.validationErrorCount.map {
                    ValidationSummary(errorCount: $0, warningCount: observation.validationWarningCount ?? 0, infoCount: observation.validationInfoCount ?? 0, overallQualityScore: observation.overallQualityScore)
                }
                let flags = try context.fetch(FetchDescriptor<LocalValidationFlagEntity>())
                    .filter { $0.ownerUID == ownerUID && $0.revisionID == observation.currentRevisionID }
                    .map(\.value)
                return ObservationRecord(
                    id: snapshot.submissionID, eventID: snapshot.eventID, currentRevisionID: snapshot.revisionID, ownerUID: ownerUID,
                    site: site, date: snapshot.collectedAt, collector: snapshot.collector,
                    testType: TestType.contract(snapshot.testType) ?? .other, method: snapshot.method, instrument: snapshot.instrument,
                    measurements: measurements, notes: snapshot.notes ?? "", photoCount: attachments.count(where: \.isPhoto), attachments: attachments,
                    workflow: WorkflowState(rawValue: observation.workflow) ?? .submitted,
                    sync: SyncState(rawValue: observation.sync) ?? .waiting, revision: snapshot.revisionNumber,
                    correctionReason: observation.correctionReason, revisions: history,
                    latitude: snapshot.latitude, longitude: snapshot.longitude, accuracyMeters: snapshot.accuracyMeters,
                    validation: validation, validationFlags: flags,
                    weatherCondition: snapshot.weatherCondition ?? "", waterColor: snapshot.waterColor ?? "", flowCondition: snapshot.flowCondition ?? "",
                    waterClarity: snapshot.waterClarity ?? "", precipitation: snapshot.precipitation ?? "", riparianBuffer: snapshot.riparianBuffer ?? "",
                    airTemperature: snapshot.airTemperatureEnteredValue.map(Self.entry) ?? "",
                    organization: snapshot.collectorOrganization ?? "",
                    airTemperatureUnit: snapshot.airTemperatureEnteredUnit == "F" ? .fahrenheit : .celsius,
                    syncMessage: pending[observation.submissionID]
                )
            }
    }

    /// Removes everything this phone holds for one account, after that account is deleted.
    func purge(ownerUID: String) throws {
        try context.delete(model: LocalDraftEntity.self, where: #Predicate { $0.ownerUID == ownerUID })
        try context.delete(model: LocalObservationEntity.self, where: #Predicate { $0.ownerUID == ownerUID })
        try context.delete(model: LocalRevisionEntity.self, where: #Predicate { $0.ownerUID == ownerUID })
        try context.delete(model: LocalSyncQueueEntity.self, where: #Predicate { $0.ownerUID == ownerUID })
        try context.delete(model: LocalValidationFlagEntity.self, where: #Predicate { $0.ownerUID == ownerUID })
        try context.delete(model: LocalAttachmentEntity.self, where: #Predicate { $0.ownerUID == ownerUID })
        try context.delete(model: LocalDraftDeliveryEntity.self, where: #Predicate { $0.ownerUID == ownerUID })
        try context.save()
    }

    func deleteDraft(ownerUID: String, submissionID: UUID) throws {
        let key = submissionID.uuidString.lowercased()
        let drafts = try context.fetch(FetchDescriptor<LocalDraftEntity>()).filter { $0.ownerUID == ownerUID && $0.submissionID == key }
        let revisionIDs = Set(drafts.map(\.revisionID))
        let attachments = try context.fetch(FetchDescriptor<LocalAttachmentEntity>()).filter { $0.ownerUID == ownerUID && revisionIDs.contains($0.revisionID) }
        attachments.forEach { value in
            try? FileManager.default.removeItem(atPath: value.localPath)
            context.delete(value)
        }
        drafts.forEach(context.delete)
        try context.fetch(FetchDescriptor<LocalDraftDeliveryEntity>()).filter { $0.ownerUID == ownerUID && $0.submissionID == key }.forEach(context.delete)
        try context.save()
    }

    func updateRemoteState(ownerUID: String, submissionID: UUID, workflow: WorkflowState, sync: SyncState, correctionReason: String?, validation: ValidationSummary?, flags: [ValidationFlag]) throws {
        let key = submissionID.uuidString.lowercased()
        guard let observation = try context.fetch(FetchDescriptor<LocalObservationEntity>()).first(where: { $0.ownerUID == ownerUID && $0.submissionID == key }) else { return }
        observation.workflow = workflow.rawValue
        let pendingQueueState = try context.fetch(FetchDescriptor<LocalSyncQueueEntity>())
            .first(where: { $0.ownerUID == ownerUID && $0.submissionID == key && $0.state != "CONFIRMED" })?.state
        let existingSync = SyncState(rawValue: observation.sync) ?? .waiting
        observation.sync = Self.reconciledSyncState(incoming: sync, existing: existingSync, pendingQueueState: pendingQueueState).rawValue
        observation.correctionReason = correctionReason; observation.updatedAt = .now
        observation.validationErrorCount = validation?.errorCount; observation.validationWarningCount = validation?.warningCount
        observation.validationInfoCount = validation?.infoCount; observation.overallQualityScore = validation?.overallQualityScore
        try context.fetch(FetchDescriptor<LocalValidationFlagEntity>())
            .filter { $0.ownerUID == ownerUID && $0.revisionID == observation.currentRevisionID }
            .forEach(context.delete)
        flags.forEach { context.insert(LocalValidationFlagEntity(ownerUID: ownerUID, revisionID: observation.currentRevisionID, value: $0)) }
        try context.save()
    }

    func queue(ownerUID: String) throws -> [LocalSyncQueueEntity] { try context.fetch(FetchDescriptor<LocalSyncQueueEntity>()).filter { $0.ownerUID == ownerUID && $0.state != "CONFIRMED" } }
    func markQueue(_ item: LocalSyncQueueEntity, state: String, error: String? = nil) throws { item.state = state; item.lastError = error; item.attempts += 1; try context.save() }

    static func reconciledSyncState(incoming: SyncState, existing: SyncState, pendingQueueState: String?) -> SyncState {
        guard incoming == .synced, let pendingQueueState, pendingQueueState != "CONFIRMED" else { return incoming }
        switch pendingQueueState {
        case "SYNCING": return .syncing
        case QueueState.refused, QueueState.labEdited, QueueState.legacyFailure: return .failed
        default: return existing == .failed ? .failed : .waiting
        }
    }

    static func entry(_ value: Double) -> String {
        value.formatted(.number.locale(Locale(identifier: "en_US_POSIX")).grouping(.never).precision(.significantDigits(1...12)))
    }

    private func replaceAttachments(ownerUID: String, revisionID: String, values: [AttachmentRecord]) {
        let current = (try? context.fetch(FetchDescriptor<LocalAttachmentEntity>()))?.filter { $0.ownerUID == ownerUID && $0.revisionID == revisionID } ?? []
        current.forEach(context.delete)
        values.forEach { context.insert(LocalAttachmentEntity($0)) }
    }
}

/// Calls the `updateMyDisplayName` HTTPS callable with the signed-in user's ID token. Using the
/// documented callable wire protocol keeps the app off an extra SDK for one request.
enum ProfileCallable {
    static let region = "us-east4"

    static func updateDisplayName(_ name: String, user: User) async throws {
        try await call("updateMyDisplayName", data: ["displayName": name], user: user)
        // Collecting does not wait for a confirmed email. Shared lab access does, and the server decides that.
        try await call("initializeMyAccount", data: ["displayName": name], user: user)
    }

    /// Posts `{"data": ...}` with the caller's ID token. A rejected call throws `CallableFailure.server`
    /// carrying the server's own human-readable message, so screens can show exactly why it failed.
    /// Callers need only success or failure, so the (non-Sendable) result is validated here and not
    /// returned across actor boundaries.
    static func call(_ function: String, data: [String: Any], user: User, timeout: TimeInterval = 20) async throws {
        guard let projectID = FirebaseApp.app()?.options.projectID else { throw URLError(.badURL) }
        let url = FirebaseEnvironment.usesEmulators
            ? URL(string: "http://\(FirebaseEnvironment.emulatorHost):5001/\(projectID)/\(region)/\(function)")!
            : URL(string: "https://\(region)-\(projectID).cloudfunctions.net/\(function)")!
        var request = URLRequest(url: url, timeoutInterval: timeout)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(try await user.getIDToken())", forHTTPHeaderField: "Authorization")
        request.httpBody = try JSONSerialization.data(withJSONObject: ["data": data])
        let (body, response) = try await URLSession.shared.data(for: request)
        _ = try CallableResponse.result(statusCode: (response as? HTTPURLResponse)?.statusCode, body: body)
    }
}

/// A callable request the server refused, with the server's message when it sent one.
enum CallableFailure: LocalizedError, Equatable {
    case server(status: String?, message: String)
    case unexpectedResponse

    var errorDescription: String? {
        switch self {
        case .server(_, let message): message
        case .unexpectedResponse: "The server returned an unexpected response. Try again."
        }
    }
}

/// Reads the callable wire protocol: `{"result": ...}` on success, `{"error": {"status", "message"}}`
/// on failure. Kept separate from the network call so the parsing is unit-tested.
enum CallableResponse {
    static func result(statusCode: Int?, body: Data) throws -> Any? {
        let json = try? JSONSerialization.jsonObject(with: body) as? [String: Any]
        if let error = json?["error"] as? [String: Any] {
            let message = (error["message"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            throw CallableFailure.server(status: error["status"] as? String, message: message.isEmpty ? "The server could not complete this request." : message)
        }
        guard statusCode == 200 else { throw CallableFailure.unexpectedResponse }
        return json?["result"]
    }
}

/// Debug-only switch that points the app at the local Firebase emulators, so onboarding, account
/// creation and the correction round trip can be exercised without touching live accounts or data.
/// Launch with `-PWWUseFirebaseEmulators YES`. Release builds always use the configured project.
enum FirebaseEnvironment {
    static let emulatorHost = "127.0.0.1"

    static var usesEmulators: Bool {
        #if DEBUG
        UserDefaults.standard.bool(forKey: "PWWUseFirebaseEmulators")
        #else
        false
        #endif
    }

    static func configureEmulatorsIfRequested() {
        guard usesEmulators else { return }
        Auth.auth().useEmulator(withHost: emulatorHost, port: 9099)
        let settings = Firestore.firestore().settings
        settings.host = "\(emulatorHost):8080"
        settings.isSSLEnabled = false
        settings.cacheSettings = MemoryCacheSettings()
        Firestore.firestore().settings = settings
    }
}

/// Sign in with Apple nonce: the raw value goes to Firebase, its SHA-256 goes to Apple.
enum AppleSignInNonce {
    static func make(length: Int = 32) -> String {
        let charset = Array("0123456789ABCDEFGHIJKLMNOPQRSTUVXYZabcdefghijklmnopqrstuvwxyz-._")
        var bytes = [UInt8](repeating: 0, count: length)
        let status = SecRandomCopyBytes(kSecRandomDefault, length, &bytes)
        precondition(status == errSecSuccess, "Unable to generate a sign-in nonce")
        return String(bytes.map { charset[Int($0) % charset.count] })
    }

    static func sha256(_ value: String) -> String {
        SHA256.hash(data: Data(value.utf8)).map { String(format: "%02x", $0) }.joined()
    }
}

enum GoogleSignInFailure: LocalizedError {
    case missingClientID
    case missingIDToken

    var errorDescription: String? {
        switch self {
        case .missingClientID: "Google Sign-In is not configured for this Firebase app."
        case .missingIDToken: "Google Sign-In did not return a valid identity token."
        }
    }
}

/// A new email/password account. The account exists even when the first verification email did not
/// send, so that failure is reported here instead of failing the sign-up.
struct CreatedAccount {
    let user: User
    let verificationEmailSent: Bool
}

/// The collector's own correction draft N+1 as the server holds it. A phone that has no local copy of a
/// correction it began (after a reinstall, on a second phone, or after the local copy was removed) opens
/// this one and keeps its revision ID instead of starting another draft beside it.
nonisolated struct RemoteCorrectionDraft: Equatable, Sendable {
    nonisolated struct Reading: Equatable, Sendable {
        let parameterCode: String
        let enteredValue: Double
        let enteredUnitID: String
        var analysisStage: String? = nil
        var analysisMethod: String? = nil
        var analysisInstrument: String? = nil
        var analyzedAt: Date? = nil
        var fieldExceptionReason: String? = nil
    }

    let revisionID: UUID
    let revisionNumber: Int
    let createdAt: Date
    var collectedAt: Date
    var latitude: Double? = nil
    var longitude: Double? = nil
    var accuracyMeters: Double? = nil
    var collector = ""
    var testType = ""
    var testTypeOther: String? = nil
    var method = ""
    var instrument: String? = nil
    var notes: String? = nil
    var weatherCondition: String? = nil
    var flowCondition: String? = nil
    var waterClarity: String? = nil
    var precipitation: String? = nil
    var riparianBuffer: String? = nil
    var airTemperatureEnteredValue: Double? = nil
    var airTemperatureEnteredUnit: String? = nil
    var organization: String? = nil
    var collectionStage: String? = nil
    var temperatureEnteredValue: Double? = nil
    var temperatureEnteredUnit: String? = nil
    var readings: [Reading] = []
    /// When the server last stored a write to the visit (the parent's updated_at).
    var serverSavedAt: Date? = nil

    /// The newest of several N+1 drafts by created_at, as the lab picks it; equal times fall back to the
    /// revision ID so every reader picks the same one.
    static func newest(_ candidates: [(id: String, createdAt: Date?)]) -> String? {
        candidates.max { left, right in
            let a = left.createdAt ?? .distantPast, b = right.createdAt ?? .distantPast
            return a == b ? left.id < right.id : a < b
        }?.id
    }

    /// Reads a revision document and its measurements. Returns nil when the document is not a usable
    /// draft, so the phone starts a fresh one instead of opening something it cannot read.
    static func parse(id: String, revision data: [String: Any], measurements: [[String: Any]], serverSavedAt: Date?) -> RemoteCorrectionDraft? {
        guard let revisionID = UUID(uuidString: id), data["revision_status"] as? String == "DRAFT",
              let number = data["revision_no"] as? Int,
              let created = date(data["created_at"]), let collected = date(data["collected_at"])
        else { return nil }
        var value = RemoteCorrectionDraft(revisionID: revisionID, revisionNumber: number, createdAt: created, collectedAt: collected)
        value.latitude = double(data["latitude"]); value.longitude = double(data["longitude"]); value.accuracyMeters = double(data["gps_accuracy_m"])
        value.collector = data["data_collected_by"] as? String ?? ""
        value.testType = data["test_type"] as? String ?? ""
        value.testTypeOther = data["test_type_other"] as? String
        value.method = data["method_name"] as? String ?? ""
        value.instrument = data["instrument_name"] as? String
        value.notes = data["field_notes_original"] as? String
        value.weatherCondition = data["weather_condition"] as? String
        value.flowCondition = data["flow_condition"] as? String
        value.waterClarity = data["water_clarity"] as? String
        value.precipitation = data["precipitation"] as? String
        value.riparianBuffer = data["riparian_buffer"] as? String
        value.airTemperatureEnteredValue = double(data["air_temp_entered_value"])
        value.airTemperatureEnteredUnit = data["air_temp_entered_unit"] as? String
        value.organization = data["collector_organization"] as? String
        value.collectionStage = data["collection_stage"] as? String
        value.temperatureEnteredValue = double(data["temp_entered_value"])
        value.temperatureEnteredUnit = data["temp_entered_unit"] as? String
        value.readings = measurements.compactMap { row in
            guard let code = row["parameter_code"] as? String, let entered = double(row["entered_value"]) else { return nil }
            return Reading(
                parameterCode: code, enteredValue: entered, enteredUnitID: row["entered_unit_code"] as? String ?? "",
                analysisStage: row["analysis_stage"] as? String, analysisMethod: row["method_name"] as? String,
                analysisInstrument: row["instrument_name"] as? String, analyzedAt: date(row["analyzed_at"]),
                fieldExceptionReason: row["field_exception_reason"] as? String
            )
        }
        value.serverSavedAt = serverSavedAt
        return value
    }

    private static func date(_ value: Any?) -> Date? {
        if let timestamp = value as? Timestamp { return timestamp.dateValue() }
        return value as? Date
    }

    private static func double(_ value: Any?) -> Double? {
        if let number = value as? Double { return number }
        if let number = value as? Int { return Double(number) }
        return (value as? NSNumber)?.doubleValue
    }
}

@MainActor protocol RemoteMobileRepository: AnyObject {
    func signIn(email: String, password: String) async throws -> User
    func signInWithGoogle(presenting viewController: UIViewController) async throws -> User
    func signInWithApple(idToken: String, rawNonce: String, fullName: PersonNameComponents?) async throws -> User
    func createAccount(fullName: String, email: String, password: String) async throws -> CreatedAccount
    func sendPasswordReset(email: String) async throws
    func resendEmailVerification() async throws
    func refreshAccount() async throws -> User
    func updateDisplayName(_ name: String) async throws
    func signOut() throws
    func deleteAccount() async throws
    func fetchSites() async throws -> [Site]
    func saveFieldDraft(_ snapshot: CanonicalSnapshot) async throws
    func sync(_ snapshot: CanonicalSnapshot) async throws -> WorkflowState
    func listen(ownerUID: String, onWeb: @escaping @MainActor (UUID, Int, WorkflowState) -> Void, onChange: @escaping @MainActor (UUID, WorkflowState, String?, ValidationSummary?, [ValidationFlag]) -> Void) -> ListenerRegistration
    /// The collector's own newest DRAFT revision `revisionNumber` of a visit that waits for a correction,
    /// or nil when there is none (or the visit is no longer the phone's to write).
    func openCorrectionDraft(submissionID: UUID, ownerUID: String, revisionNumber: Int) async throws -> RemoteCorrectionDraft?
}

extension RemoteMobileRepository {
    func openCorrectionDraft(submissionID: UUID, ownerUID: String, revisionNumber: Int) async throws -> RemoteCorrectionDraft? { nil }
}

@MainActor final class FirebaseMobileService: RemoteMobileRepository {
    private let firestore = Firestore.firestore()

    func signIn(email: String, password: String) async throws -> User {
        try await Auth.auth().signIn(
            withEmail: email.trimmingCharacters(in: .whitespacesAndNewlines),
            password: password
        ).user
    }

    func signInWithGoogle(presenting viewController: UIViewController) async throws -> User {
        guard let clientID = FirebaseApp.app()?.options.clientID else {
            throw GoogleSignInFailure.missingClientID
        }
        GIDSignIn.sharedInstance.configuration = GIDConfiguration(clientID: clientID)
        let result = try await GIDSignIn.sharedInstance.signIn(withPresenting: viewController)
        guard let idToken = result.user.idToken?.tokenString else {
            throw GoogleSignInFailure.missingIDToken
        }
        let credential = GoogleAuthProvider.credential(
            withIDToken: idToken,
            accessToken: result.user.accessToken.tokenString
        )
        return try await Auth.auth().signIn(with: credential).user
    }

    /// Apple returns the person's name only on the first authorization, so it is saved to the
    /// Firebase profile when the account has no name yet. Roles stay server-owned.
    func signInWithApple(idToken: String, rawNonce: String, fullName: PersonNameComponents?) async throws -> User {
        let credential = OAuthProvider.appleCredential(withIDToken: idToken, rawNonce: rawNonce, fullName: fullName)
        let user = try await Auth.auth().signIn(with: credential).user
        if (user.displayName ?? "").isEmpty, let fullName {
            let name = PersonNameComponentsFormatter.localizedString(from: fullName, style: .default)
            if !name.isEmpty {
                let change = user.createProfileChangeRequest()
                change.displayName = name
                try? await change.commitChanges()
            }
        }
        return user
    }

    func createAccount(fullName: String, email: String, password: String) async throws -> CreatedAccount {
        let user = try await Auth.auth().createUser(withEmail: email, password: password).user
        let change = user.createProfileChangeRequest()
        change.displayName = fullName
        try await change.commitChanges()
        // Local collection remains available; verified membership is initialized by the server only
        // after the person opens the verification link and refreshes their account. A failed send is
        // returned, not thrown: the account already exists and the person can ask for another email.
        let sent = await Self.attemptVerificationEmail { try await user.sendEmailVerification() }
        try await ProfileCallable.updateDisplayName(fullName, user: user)
        return CreatedAccount(user: user, verificationEmailSent: sent)
    }

    /// True when the verification email was accepted for sending. Never throws, so a failed email can
    /// never be reported as a failed sign-up.
    static func attemptVerificationEmail(_ send: () async throws -> Void) async -> Bool {
        do {
            try await send()
            return true
        } catch {
            return false
        }
    }

    func sendPasswordReset(email: String) async throws {
        try await Auth.auth().sendPasswordReset(withEmail: email)
    }

    func resendEmailVerification() async throws {
        guard let user = Auth.auth().currentUser else { throw CanonicalizationError.invalid("Sign in to verify your email.") }
        try await user.sendEmailVerification()
    }

    func refreshAccount() async throws -> User {
        guard let user = Auth.auth().currentUser else { throw CanonicalizationError.invalid("Sign in to refresh your account.") }
        let uid = user.uid
        try await user.reload()
        _ = try await user.getIDToken(forcingRefresh: true)
        guard Auth.auth().currentUser?.uid == uid else { throw CancellationError() }
        let name = IdentityName.normalized(user.displayName ?? "")
        if user.isEmailVerified || user.phoneNumber != nil || IdentityName.problem(name) == nil {
            guard IdentityName.problem(name) == nil else { throw CanonicalizationError.invalid("Save your full name before refreshing your collector profile.") }
            // The server checks live verification and preserves existing roles/suspensions. No
            // claims, role or historical attribution are accepted from this client.
            try await ProfileCallable.call("initializeMyAccount", data: ["displayName": name], user: user)
            _ = try await user.getIDToken(forcingRefresh: true)
        }
        guard Auth.auth().currentUser?.uid == uid else { throw CancellationError() }
        return user
    }

    /// The server updates the research profile and mirrors the name to Firebase Auth. Report a
    /// failure if either step fails, so Account never claims a name was saved when it was not.
    func updateDisplayName(_ name: String) async throws {
        guard let user = Auth.auth().currentUser else { throw CanonicalizationError.invalid("Sign in to change your name.") }
        try await ProfileCallable.updateDisplayName(name, user: user)
        try await user.reload()
    }

    func signOut() throws {
        GIDSignIn.sharedInstance.signOut()
        try Auth.auth().signOut()
    }

    /// Server-side deletion keeps submitted science with personal attribution removed, deletes
    /// drafts, the profile and the sign-in account (profile/account_deletion.mjs).
    func deleteAccount() async throws {
        guard let user = Auth.auth().currentUser else { throw CanonicalizationError.invalid("Sign in to delete your account.") }
        try await ProfileCallable.call("deleteMyAccount", data: ["confirm": "DELETE"], user: user, timeout: 120)
        GIDSignIn.sharedInstance.signOut()
        try? Auth.auth().signOut()
    }

    func fetchSites() async throws -> [Site] {
        let result = try await firestore.collection("siteCatalog").whereField("active", isEqualTo: true).getDocuments(source: .server)
        return result.documents.compactMap { SiteCatalogDecoder.site(documentID: $0.documentID, data: $0.data()) }
    }

    /// Synchronizes a mutable field/lab draft using its original identities. It never advances the
    /// parent workflow or invokes validation; final submission is a separate explicit action.
    func saveFieldDraft(_ snapshot: CanonicalSnapshot) async throws {
        do { try await writeFieldDraft(snapshot) }
        catch { throw await explain(error, for: snapshot) }
    }

    private func writeFieldDraft(_ snapshot: CanonicalSnapshot) async throws {
        guard Auth.auth().currentUser?.uid == snapshot.ownerUID else { throw SyncFailure.signIn }
        let submission = firestore.collection("submissions").document(snapshot.submissionID.uuidString.lowercased())
        let revision = submission.collection("revisions").document(snapshot.revisionID.uuidString.lowercased())
        let existing = try await submission.getDocument(source: .server)
        let batch = firestore.batch()
        if existing.exists {
            guard existing.get("collector_user_id") as? String == snapshot.ownerUID,
                  existing.get("event_id") as? String == snapshot.eventID.uuidString.lowercased()
            else { throw SyncFailure(problem: .refused, message: "This visit belongs to another account or event.") }
            // The desktop lock: once the lab saves, imports or edits the visit on the web, the phone never
            // writes it again. The rules refuse it too (deskOwned in firestore.rules).
            if ServerOwnership.deskOwned(existing.data() ?? [:]) { throw SyncFailure.labEdited }
            if existing.get("status") as? String != (snapshot.correction ? "NEEDS_CORRECTION" : "DRAFT") { throw SyncFailure.labEdited }
            if existing.get("site_id") as? String != snapshot.siteID {
                throw SyncFailure(problem: .refused, message: SyncText.siteFixed(nil))
            }
            var changes: [String: Any] = ["updated_at": FieldValue.serverTimestamp()]
            if snapshot.correction {
                do {
                    try Self.validateCorrectionSequence(
                        remoteRevisionNumber: existing.get("current_revision_no") as? Int,
                        snapshotRevisionNumber: snapshot.revisionNumber
                    )
                } catch { throw SyncFailure(problem: .labEdited, message: SyncText.laterRevision) }
            } else {
                guard existing.get("current_revision_id") as? String == revision.documentID else {
                    throw CanonicalizationError.invalid("Another revision is current.")
                }
                changes["latest_collected_at"] = Timestamp(date: snapshot.collectedAt)
            }
            batch.updateData(changes, forDocument: submission)
            let previous = try await revision.getDocument(source: .server)
            guard !previous.exists || previous.get("revision_status") as? String == "DRAFT" else {
                throw CanonicalizationError.invalid("Submitted scientific revisions are immutable")
            }
            let current = try await revision.collection("measurements").getDocuments(source: .server)
            let desired = Set(snapshot.measurements.map { $0.id.uuidString.lowercased() })
            for old in current.documents where !desired.contains(old.documentID) {
                batch.deleteDocument(old.reference)
            }
        } else {
            guard !snapshot.correction else { throw CanonicalizationError.invalid("Correction parent is missing") }
            batch.setData(FirebaseMapper.submission(snapshot, status: "DRAFT"), forDocument: submission)
        }
        // Do not expose a revision before all its measurements have arrived.
        batch.setData(FirebaseMapper.revision(snapshot, status: "DRAFT"), forDocument: revision)
        for measurement in snapshot.measurements {
            let row = revision.collection("measurements").document(measurement.id.uuidString.lowercased())
            batch.setData(FirebaseMapper.measurement(measurement, in: snapshot), forDocument: row)
        }
        try await batch.commit()
    }

    func openCorrectionDraft(submissionID: UUID, ownerUID: String, revisionNumber: Int) async throws -> RemoteCorrectionDraft? {
        guard Auth.auth().currentUser?.uid == ownerUID else { throw SyncFailure.signIn }
        let submission = firestore.collection("submissions").document(submissionID.uuidString.lowercased())
        let parent = try await submission.getDocument(source: .server)
        guard parent.exists, parent.get("collector_user_id") as? String == ownerUID,
              parent.get("status") as? String == "NEEDS_CORRECTION",
              (parent.get("current_revision_no") as? Int).map({ $0 + 1 }) == revisionNumber,
              !ServerOwnership.deskOwned(parent.data() ?? [:])
        else { return nil }
        // Equality filters only, so no composite index is needed; the newest is chosen here.
        let drafts = try await submission.collection("revisions")
            .whereField("collector_user_id", isEqualTo: ownerUID)
            .whereField("revision_status", isEqualTo: "DRAFT")
            .whereField("revision_no", isEqualTo: revisionNumber)
            .getDocuments(source: .server)
        let candidates = drafts.documents.map { (id: $0.documentID, createdAt: ($0.get("created_at") as? Timestamp)?.dateValue()) }
        guard let newestID = RemoteCorrectionDraft.newest(candidates),
              let newest = drafts.documents.first(where: { $0.documentID == newestID })
        else { return nil }
        let measurements = try await newest.reference.collection("measurements").getDocuments(source: .server)
        return RemoteCorrectionDraft.parse(
            id: newest.documentID, revision: newest.data(), measurements: measurements.documents.map { $0.data() },
            serverSavedAt: (parent.get("updated_at") as? Timestamp)?.dateValue()
        )
    }

    /// Media capture is deferred for this release, so `snapshot.attachments` is always empty for a new
    /// submission and there is nothing here to upload to Storage — that dependency is intentionally not
    /// linked. A back-compat `attachments` subcollection may still exist from historical data, but this
    /// path never writes to it.
    func sync(_ snapshot: CanonicalSnapshot) async throws -> WorkflowState {
        do { return try await submit(snapshot) }
        catch {
            guard (error as NSError).domain == FirestoreErrorDomain, SyncClassifier.failure(for: error).problem == .refused else { throw error }
            // A write left over from a dropped connection can land between the read and this one. The second
            // pass reads the server again and either finds the visit received or is refused for good.
            do { return try await submit(snapshot) }
            catch { throw await explain(error, for: snapshot) }
        }
    }

    /// The rules give no reason for a refusal, so it is explained by reading what the server has now:
    /// a visit the lab owns on the web is final, a paused account stops sending until it is restored.
    private func explain(_ error: Error, for snapshot: CanonicalSnapshot) async -> Error {
        guard (error as NSError).domain == FirestoreErrorDomain, SyncClassifier.failure(for: error).problem == .refused else { return error }
        let parent = try? await firestore.collection("submissions").document(snapshot.submissionID.uuidString.lowercased()).getDocument(source: .server)
        if let parent, parent.exists, ServerOwnership.deskOwned(parent.data() ?? [:]) { return SyncFailure.labEdited }
        if let profile = try? await firestore.collection("users").document(snapshot.ownerUID).getDocument(source: .server),
           ServerOwnership.paused(profile.data()) {
            return SyncFailure.paused
        }
        if parent?.exists == false, !snapshot.correction,
           let site = try? await firestore.collection("siteCatalog").document(snapshot.siteID).getDocument(source: .server),
           site.exists, site.get("active") as? Bool != true {
            return SyncFailure(problem: .refused, message: SyncText.siteInactive)
        }
        return error
    }

    private func submit(_ snapshot: CanonicalSnapshot) async throws -> WorkflowState {
        guard Auth.auth().currentUser?.uid == snapshot.ownerUID else { throw SyncFailure.signIn }
        let submission = firestore.collection("submissions").document(snapshot.submissionID.uuidString.lowercased())
        let revision = submission.collection("revisions").document(snapshot.revisionID.uuidString.lowercased())
        let existing = try await submission.getDocument(source: .server)
        if existing.exists {
            guard existing.get("collector_user_id") as? String == snapshot.ownerUID, existing.get("event_id") as? String == snapshot.eventID.uuidString.lowercased() else { throw CanonicalizationError.invalid("Remote identity does not match") }
            if let workflow = try Self.acknowledgedWorkflow(
                status: existing.get("status") as? String,
                remoteRevisionID: existing.get("current_revision_id") as? String,
                snapshotRevisionID: snapshot.revisionID.uuidString.lowercased(),
                isCorrection: snapshot.correction
            ) {
                return workflow
            }
            if snapshot.correction {
                guard existing.get("status") as? String == "NEEDS_CORRECTION" else {
                    throw CanonicalizationError.invalid("Correction is not currently requested")
                }
                try Self.validateCorrectionSequence(
                    remoteRevisionNumber: existing.get("current_revision_no") as? Int,
                    snapshotRevisionNumber: snapshot.revisionNumber
                )
            }
        } else if snapshot.correction {
            throw CanonicalizationError.invalid("Correction parent is missing")
        }
        let existingRevision = existing.exists ? try await revision.getDocument(source: .server) : nil
        let final = firestore.batch()
        if existingRevision?.get("revision_status") as? String != "SUBMITTED" {
            try await writeFieldDraft(snapshot)
            final.updateData(["revision_status": "SUBMITTED", "submitted_at": FieldValue.serverTimestamp()], forDocument: revision)
        }
        let target = snapshot.correction ? "RESUBMITTED" : "SUBMITTED"
        final.updateData([
            "status": target, "current_revision_id": revision.documentID, "current_revision_no": snapshot.revisionNumber,
            "latest_collected_at": Timestamp(date: snapshot.collectedAt), "updated_at": FieldValue.serverTimestamp(),
            "submitted_at": FieldValue.serverTimestamp(), "mobile_app_version": snapshot.appVersion,
        ], forDocument: submission)
        try await final.commit()
        let acknowledgement = try await submission.getDocument(source: .server)
        guard !acknowledgement.metadata.hasPendingWrites,
              acknowledgement.get("current_revision_id") as? String == revision.documentID,
              let status = acknowledgement.get("status") as? String, Self.acknowledged.contains(status),
              let workflow = WorkflowState.backend(status) else {
            throw SyncFailure.connection
        }
        return workflow
    }

    func listen(ownerUID: String, onWeb: @escaping @MainActor (UUID, Int, WorkflowState) -> Void, onChange: @escaping @MainActor (UUID, WorkflowState, String?, ValidationSummary?, [ValidationFlag]) -> Void) -> ListenerRegistration {
        firestore.collection("submissions").whereField("collector_user_id", isEqualTo: ownerUID).addSnapshotListener(includeMetadataChanges: true) { snapshot, _ in
            guard let snapshot, !snapshot.metadata.isFromCache else { return }
            let returned = Set(snapshot.documents.filter { $0.get("status") as? String == "NEEDS_CORRECTION" }
                .map { ReturnedVisits.key(submission: $0.documentID, revision: $0.get("current_revision_id") as? String ?? "") })
            // Only while the collector can see it. A background check starts this listener too.
            Task { @MainActor in if UIApplication.shared.applicationState == .active { ReturnedVisits.markKnown(returned) } }
            for document in snapshot.documents {
                guard !document.metadata.hasPendingWrites, let id = UUID(uuidString: document.documentID),
                      let status = document.get("status") as? String else { continue }
                // Desk-owned visits (desktop lock, web edit or import) are read-only on the phone.
                let locked = ServerOwnership.deskOwned(document.data())
                let deskDraft = document.get("desktop_revision_id") as? String != nil
                let webSubmission = (document.get("mobile_app_version") as? String)?.hasPrefix("collector-web-") == true
                if locked || webSubmission {
                    let revision = document.get("current_revision_no") as? Int ?? 0
                    let lastWebRevision = revision + (locked && status != "DRAFT" ? 1 : 0)
                    let state: WorkflowState = deskDraft ? .draft : WorkflowState.backend(status) ?? .draft
                    Task { @MainActor in onWeb(id, lastWebRevision, state) }
                }
                guard Self.acknowledged.contains(status), let workflow = WorkflowState.backend(status) else { continue }
                let validation = (document.get("error_flag_count") as? Int).map {
                    ValidationSummary(
                        errorCount: $0, warningCount: document.get("warning_flag_count") as? Int ?? 0,
                        infoCount: document.get("info_flag_count") as? Int ?? 0,
                        overallQualityScore: document.get("overall_quality_score") as? Double
                    )
                }
                guard let revisionID = document.get("current_revision_id") as? String else {
                    Task { @MainActor in onChange(id, workflow, document.get("review_comment") as? String, validation, []) }
                    continue
                }
                document.reference.collection("revisions").document(revisionID).collection("validationFlags").getDocuments { flags, _ in
                    let values = flags?.documents.compactMap { flag -> ValidationFlag? in
                        guard let severity = flag.get("severity") as? String, let code = flag.get("rule_code") as? String, let message = flag.get("message") as? String else { return nil }
                        return ValidationFlag(id: flag.documentID, severity: severity, ruleCode: code, message: message)
                    } ?? []
                    Task { @MainActor in onChange(id, workflow, document.get("review_comment") as? String, validation, values) }
                }
            }
        }
    }

    static func validateCorrectionSequence(remoteRevisionNumber: Int?, snapshotRevisionNumber: Int) throws {
        guard let remoteRevisionNumber else { throw CanonicalizationError.invalid("Server correction revision number is unavailable") }
        let expected = remoteRevisionNumber + 1
        guard snapshotRevisionNumber == expected else {
            throw CanonicalizationError.invalid("The archive expects Revision \(expected), but this phone prepared Revision \(snapshotRevisionNumber). Retry the pending correction instead of creating another revision.")
        }
    }

    /// Returns a server workflow only when the server already points at the same immutable revision.
    /// A correction is the one intentional mismatch: while the parent is NEEDS_CORRECTION the server must
    /// still point at revision N until the collector appends revision N+1. That state must continue into the
    /// upload path instead of being mistaken for an acknowledgement of the new revision.
    static func acknowledgedWorkflow(
        status: String?,
        remoteRevisionID: String?,
        snapshotRevisionID: String,
        isCorrection: Bool
    ) throws -> WorkflowState? {
        guard let status, acknowledged.contains(status) else { return nil }
        if remoteRevisionID == snapshotRevisionID {
            guard let workflow = WorkflowState.backend(status) else {
                throw CanonicalizationError.invalid("Server workflow state is unsupported")
            }
            return workflow
        }
        if isCorrection && status == "NEEDS_CORRECTION" { return nil }
        throw CanonicalizationError.invalid("Server acknowledged a different revision")
    }

    private static let acknowledged: Set<String> = ["SUBMITTED", "VALIDATING", "PENDING_REVIEW", "NEEDS_CORRECTION", "RESUBMITTED", "APPROVED", "REJECTED", "PUBLISHING", "PUBLISH_FAILED", "PUBLISHED"]
}

extension WorkflowState {
    static func backend(_ value: String) -> WorkflowState? {
        switch value {
        case "DRAFT": .draft; case "SUBMITTED": .submitted; case "VALIDATING": .validating; case "PENDING_REVIEW": .pendingReview
        case "NEEDS_CORRECTION": .needsCorrection; case "RESUBMITTED": .resubmitted; case "APPROVED": .approved; case "REJECTED": .rejected
        case "PUBLISHING": .publishing; case "PUBLISH_FAILED": .publishFailed; case "PUBLISHED": .published; default: nil
        }
    }
}
